import json
import os
import sys
from decimal import Decimal
from pathlib import Path

import httpx

from evals.ask import AnswerResult, ask_question
from evals.baseline import (
    average_scores,
    build_baseline,
    build_versions,
    format_flip,
    model_versions,
    pass_to_fail,
    question_rows,
    read_json,
    version_mismatch,
    write_json,
)
from evals.golden import GoldenQuestion, golden_hash, load_golden, load_golden_indexes
from evals.judge import AnswerJudge, Complete, GatewayModel, JudgeScores
from evals.metrics import (
    NOT_FOUND_ANSWER,
    OUT_OF_REPO,
    QuestionScore,
    question_hit_at_1,
    question_recall,
    refusal_passed,
    retrieval_passed,
    score_retrieval,
)
from evals.ranges import LineRange
from evals.report import (
    FAITHFULNESS_WARN_DROP,
    RELEVANCE_WARN_DROP,
    dollars,
    failing_scores,
    percentile_95,
)
from evals.slices import slice_scores

GATEWAY_ORIGIN = "https://repotron-staging-gateway.ese-erigha.workers.dev"
ROOT = Path(__file__).resolve().parents[2]
MODELS_PATH = ROOT.parent.parent / "packages" / "domain" / "src" / "models.ts"


def main() -> None:
    report = score_report()
    scores = _score_map(report)
    versions = report.get("versions")
    records = report.get("questions")
    if not isinstance(versions, dict) or not isinstance(records, list):
        raise SystemExit("The report has no versions or questions.")
    version_map = _object_map(versions)
    rows = [_object_map(item) for item in records]
    _finish(scores, version_map, rows)


def score_report(questions: list[GoldenQuestion] | None = None) -> dict[str, object]:
    token = _env("EVAL_TOKEN")
    account_id = _env("CLOUDFLARE_ACCOUNT_ID")
    openrouter_key = _env("OPENROUTER_API_KEY")
    gateway_token = _env("CF_AIG_TOKEN")
    configured = os.environ.get("EVAL_GATEWAY_ORIGIN", "").strip()
    origin = configured or GATEWAY_ORIGIN
    if questions is None:
        questions = load_golden(ROOT / "golden")
    records: list[dict[str, object]] = []
    scored: list[QuestionScore] = []
    faithfulness: list[float] = []
    relevance: list[float] = []
    retrieval_ms: list[int] = []
    first_token_ms: list[int] = []
    input_tokens = 0
    output_tokens = 0
    timeout = httpx.Timeout(180.0)
    with httpx.Client(timeout=timeout) as client:
        judge = AnswerJudge(
            GatewayModel(Complete(client, account_id, openrouter_key, gateway_token))
        )
        for question in questions:
            print(question.id, file=sys.stderr)
            answer = ask_question(client, origin, question.index_id, question.body, token)
            judgment = judge.score(question.question, answer.answer, list(answer.contexts))
            scored.append(
                QuestionScore(
                    question.kind, question.ranges, answer.retrieved, answer.cited, answer.answer
                )
            )
            faithfulness.append(judgment.faithfulness)
            relevance.append(judgment.answer_relevance)
            retrieval_ms.append(answer.retrieval_ms)
            if answer.first_token_ms is not None:
                first_token_ms.append(answer.first_token_ms)
            input_tokens += answer.input_tokens or 0
            output_tokens += answer.output_tokens or 0
            row = _record(
                question.id,
                question.kind,
                question.question,
                question.canary,
                answer,
                judgment,
                scored[-1],
            )
            records.append(row)
    retrieval = score_retrieval(scored)
    scores = {
        "recall": _required(retrieval.recall, "recall"),
        "precision": _required(retrieval.precision, "precision"),
        "faithfulness": _mean(faithfulness),
        "answerRelevance": _mean(relevance),
        "citationAccuracy": _required(retrieval.citation_accuracy, "citationAccuracy"),
        "refusalAccuracy": _required(retrieval.refusal_accuracy, "refusalAccuracy"),
    }
    report = {
        "scores": scores,
        "latency": {
            "retrievalP95Ms": percentile_95(retrieval_ms),
            "firstTokenP95Ms": percentile_95(first_token_ms),
        },
        "cost": {
            "inputTokens": input_tokens,
            "outputTokens": output_tokens,
            "dollars": dollars(input_tokens, output_tokens),
        },
        "identifierHitAt1": _required(retrieval.identifier_hit_at_1, "identifierHitAt1"),
        "byKind": slice_scores(scored, records),
        "questions": records,
    }
    answer_model_id, embedding_model_id = model_versions(MODELS_PATH)
    versions = build_versions(
        golden_hash(ROOT / "golden"),
        answer_model_id,
        embedding_model_id,
        load_golden_indexes(ROOT / "golden"),
    )
    report["versions"] = versions
    write_json(ROOT / "report.json", report)
    print(json.dumps({"identifierHitAt1": retrieval.identifier_hit_at_1}, indent=2))
    print(json.dumps({"byKind": report["byKind"]}, indent=2))
    return report


def _record(
    question_id: str,
    kind: str,
    question: str,
    canary: bool,
    answer: AnswerResult,
    judgment: JudgeScores,
    scored: QuestionScore,
) -> dict[str, object]:
    out_of_repo = kind == OUT_OF_REPO
    return {
        "id": question_id,
        "kind": kind,
        "canary": canary,
        "question": question,
        "retrieved": [_range(item) for item in answer.retrieved],
        "answer": answer.answer,
        "cited": [_range(item) for item in answer.cited],
        "faithfulness": judgment.faithfulness,
        "answerRelevance": judgment.answer_relevance,
        "recall": question_recall(scored),
        "hitAt1": question_hit_at_1(scored),
        "retrievalPass": None if out_of_repo else retrieval_passed(scored),
        "refusalPass": refusal_passed(scored) if out_of_repo else None,
        "judgeReason": _judge_reason(judgment),
    }


def _judge_reason(judgment: JudgeScores) -> str:
    return (
        f"Faithfulness: {judgment.faithfulness_reason} "
        f"Answer relevance: {judgment.answer_relevance_reason}"
    )


def _range(item: LineRange) -> dict[str, object]:
    return {"path": item.path, "startLine": item.start_line, "endLine": item.end_line}


def _finish(
    scores: dict[str, float],
    versions: dict[str, object],
    records: list[dict[str, object]],
) -> None:
    baseline_path = ROOT / "baseline.json"
    print(json.dumps(scores, indent=2))
    baseline = build_baseline(scores, versions, records)
    if os.environ.get("WRITE_BASELINE", "").strip() == "true":
        write_json(baseline_path, baseline)
        return
    if not baseline_path.exists():
        raise SystemExit("baseline.json is missing. Run the Eval workflow with write baseline.")
    parsed = read_json(baseline_path)
    failed = failing_scores(scores, average_scores(parsed))
    flipped = _blocking_flips(parsed, versions, records)
    refused = _answerable_refusals(records)
    if failed:
        print("Dropped scores: " + ", ".join(failed), file=sys.stderr)
    if flipped:
        print("Pass-to-fail rows: " + ", ".join(flipped), file=sys.stderr)
    if refused:
        print("Answerable refusals: " + ", ".join(refused), file=sys.stderr)
    if failed or flipped or refused:
        raise SystemExit(1)


def _answerable_refusals(records: list[dict[str, object]]) -> list[str]:
    refused: list[str] = []
    for row in records:
        if row.get("kind") == OUT_OF_REPO:
            continue
        answer = row.get("answer")
        if isinstance(answer, str) and NOT_FOUND_ANSWER in answer:
            refused.append(_row_id(row))
    return refused


def _blocking_flips(
    parsed: object,
    versions: dict[str, object],
    records: list[dict[str, object]],
) -> list[str]:
    rows = question_rows(parsed)
    if rows is None:
        print("The baseline has no question rows. The flip gate waits for a rewritten baseline.")
        return []
    mismatch = version_mismatch(parsed, versions)
    if mismatch is not None:
        raise SystemExit(mismatch)
    _print_generation_warnings(rows, records)
    flipped = pass_to_fail(rows, records)
    if not flipped:
        print("No pass-to-fail rows.")
        return []
    for row in flipped:
        print(format_flip(row), file=sys.stderr)
    return [_row_id(row) for row in flipped]


def _print_generation_warnings(
    baseline_rows: list[dict[str, object]],
    current_rows: list[dict[str, object]],
) -> None:
    baseline_by_id = {str(row["id"]): row for row in baseline_rows}
    for current in current_rows:
        baseline = baseline_by_id.get(str(current["id"]))
        if baseline is None:
            continue
        if _score_drop(baseline, current, "faithfulness") > FAITHFULNESS_WARN_DROP:
            print(f"Generation warning: {current['id']} faithfulness dropped.", file=sys.stderr)
        if _score_drop(baseline, current, "answerRelevance") > RELEVANCE_WARN_DROP:
            print(f"Generation warning: {current['id']} answer relevance dropped.", file=sys.stderr)


def _score_drop(baseline: dict[str, object], current: dict[str, object], name: str) -> Decimal:
    before = baseline.get(name)
    after = current.get(name)
    if isinstance(before, bool) or isinstance(after, bool):
        return Decimal(0)
    if not isinstance(before, int | float) or not isinstance(after, int | float):
        return Decimal(0)
    return Decimal(str(before)) - Decimal(str(after))


def _row_id(row: dict[str, object]) -> str:
    value = row.get("id")
    if not isinstance(value, str):
        raise SystemExit("A question row has no id.")
    return value


def _mean(values: list[float]) -> float:
    if not values:
        raise SystemExit("The judge returned no scores.")
    return sum(values) / len(values)


def _required(score: float | None, name: str) -> float:
    if score is None:
        raise SystemExit(f"The report has no {name}.")
    return score


def _score_map(report: dict[str, object]) -> dict[str, float]:
    raw = report.get("scores")
    if not isinstance(raw, dict):
        raise SystemExit("The report has no scores.")
    scores: dict[str, float] = {}
    for key, value in raw.items():
        if isinstance(key, str) and isinstance(value, float | int) and not isinstance(value, bool):
            scores[key] = float(value)
    return scores


def _object_map(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise SystemExit("The report has a row that is not an object.")
    row: dict[str, object] = {}
    for key, item in value.items():
        if not isinstance(key, str):
            raise SystemExit("The report has a key that is not text.")
        row[key] = item
    return row


def _env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if value == "":
        raise SystemExit(f"{name} is required.")
    return value


if __name__ == "__main__":
    main()
