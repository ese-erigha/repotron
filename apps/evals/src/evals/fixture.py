import json
import os
import sys
from pathlib import Path

import httpx

from evals.ask import ask_question
from evals.golden import load_golden_fixture
from evals.judge import AnswerJudge, Complete, GatewayModel
from evals.metrics import (
    OUT_OF_REPO,
    QuestionScore,
    refusal_passed,
    retrieval_passed,
    score_retrieval,
)
from evals.rebuild import GATEWAY_ORIGIN

ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    token = _env("EVAL_TOKEN")
    account_id = _env("CLOUDFLARE_ACCOUNT_ID")
    openrouter_key = _env("OPENROUTER_API_KEY")
    gateway_token = _env("CF_AIG_TOKEN")
    origin = os.environ.get("EVAL_GATEWAY_ORIGIN", "").strip() or GATEWAY_ORIGIN
    questions = load_golden_fixture(ROOT)
    records: list[dict[str, object]] = []
    scored: list[QuestionScore] = []
    failed: list[str] = []
    timeout = httpx.Timeout(180.0)
    with httpx.Client(timeout=timeout) as client:
        judge = AnswerJudge(
            GatewayModel(Complete(client, account_id, openrouter_key, gateway_token))
        )
        for question in questions:
            print(question.id, file=sys.stderr)
            answer = ask_question(client, origin, question.index_id, question.body, token)
            judgment = judge.score(question.question, answer.answer, list(answer.contexts))
            row_score = QuestionScore(
                question.kind, question.ranges, answer.retrieved, answer.cited, answer.answer
            )
            scored.append(row_score)
            retrieval_pass = None if question.kind == OUT_OF_REPO else retrieval_passed(row_score)
            refusal_pass = refusal_passed(row_score) if question.kind == OUT_OF_REPO else None
            if retrieval_pass is False or refusal_pass is False:
                failed.append(question.id)
            records.append(
                {
                    "id": question.id,
                    "kind": question.kind,
                    "retrievalPass": retrieval_pass,
                    "refusalPass": refusal_pass,
                    "faithfulness": judgment.faithfulness,
                    "answerRelevance": judgment.answer_relevance,
                }
            )
    retrieval = score_retrieval(scored)
    report = {
        "scores": {
            "recall": retrieval.recall,
            "precision": retrieval.precision,
            "refusalAccuracy": retrieval.refusal_accuracy,
        },
        "questions": records,
    }
    path = ROOT / "fixture-report.json"
    path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["scores"], indent=2))
    if failed:
        print("Failed fixture questions: " + ", ".join(failed), file=sys.stderr)
        raise SystemExit(1)


def _env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if value == "":
        raise SystemExit(f"{name} is required.")
    return value


if __name__ == "__main__":
    main()
