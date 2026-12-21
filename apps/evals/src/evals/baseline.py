import json
import re
from pathlib import Path

from evals.golden import GoldenIndex
from evals.judge import ANSWER_MODEL_ID
from evals.metrics import OUT_OF_REPO

_MODEL_LINE = re.compile(r"export const (ANSWER_MODEL_ID|EMBEDDING_MODEL_ID) = '([^']+)'")


def model_versions(models_path: Path) -> tuple[str, str]:
    source = models_path.read_text(encoding="utf-8")
    found = {name: value for name, value in _MODEL_LINE.findall(source)}
    answer = found.get("ANSWER_MODEL_ID")
    embedding = found.get("EMBEDDING_MODEL_ID")
    if answer is None or embedding is None:
        raise ValueError("The domain model file has no answer model or embedding model.")
    if answer != ANSWER_MODEL_ID:
        raise ValueError("The judge model id does not match the domain answer model id.")
    return answer, embedding


def build_versions(
    golden_hash: str,
    answer_model_id: str,
    embedding_model_id: str,
    indexes: tuple[GoldenIndex, ...],
) -> dict[str, object]:
    commits = {item.repository: item.commit_sha for item in indexes}
    return {
        "goldenHash": golden_hash,
        "answerModelId": answer_model_id,
        "judgeModelId": ANSWER_MODEL_ID,
        "embeddingModelId": embedding_model_id,
        "indexCommits": commits,
    }


def build_baseline(
    scores: dict[str, float],
    versions: dict[str, object],
    questions: list[dict[str, object]],
) -> dict[str, object]:
    return {"scores": scores, "versions": versions, "questions": questions}


def average_scores(parsed: object) -> dict[str, float]:
    if not isinstance(parsed, dict):
        raise SystemExit("baseline.json is not an object.")
    source: object = parsed.get("scores", parsed)
    if not isinstance(source, dict):
        raise SystemExit("baseline.json has no scores.")
    scores: dict[str, float] = {}
    for key, value in source.items():
        if isinstance(key, str) and isinstance(value, float | int) and not isinstance(value, bool):
            scores[key] = float(value)
    if not scores:
        raise SystemExit("baseline.json has no scores.")
    return scores


def question_rows(parsed: object) -> list[dict[str, object]] | None:
    if not isinstance(parsed, dict) or "questions" not in parsed:
        return None
    raw = parsed.get("questions")
    if not isinstance(raw, list):
        raise SystemExit("baseline.json questions are not a list.")
    rows: list[dict[str, object]] = []
    for item in raw:
        if not isinstance(item, dict):
            raise SystemExit("A baseline question is not an object.")
        row: dict[str, object] = {}
        for key, value in item.items():
            if not isinstance(key, str):
                raise SystemExit("A baseline question has a key that is not text.")
            row[key] = value
        rows.append(row)
    return rows


def version_mismatch(parsed: object, versions: dict[str, object]) -> str | None:
    if not isinstance(parsed, dict):
        return "baseline.json is not an object."
    saved = parsed.get("versions")
    if not isinstance(saved, dict):
        return "The baseline has no version fields."
    for name in ("goldenHash", "answerModelId", "judgeModelId", "embeddingModelId"):
        if saved.get(name) != versions.get(name):
            return f"The baseline {name} does not match this run."
    if saved.get("indexCommits") != versions.get("indexCommits"):
        return "The baseline index commits do not match this run."
    return None


def pass_to_fail(
    baseline_rows: list[dict[str, object]],
    current_rows: list[dict[str, object]],
) -> list[dict[str, object]]:
    baseline_by_id = _rows_by_id(baseline_rows)
    current_by_id = _rows_by_id(current_rows)
    if baseline_by_id.keys() != current_by_id.keys():
        raise SystemExit("The baseline question ids do not match this run.")
    flipped: list[dict[str, object]] = []
    for question_id, current in current_by_id.items():
        baseline = baseline_by_id[question_id]
        if _passed(baseline) and not _passed(current):
            flipped.append(current)
    return flipped


def format_flip(row: dict[str, object]) -> str:
    question_id = _text(row, "id")
    question = _text(row, "question")
    answer = _text(row, "answer")
    reason = _text(row, "judgeReason")
    retrieved = _ranges(row.get("retrieved"))
    return "\n".join(
        [
            f"Pass to fail: {question_id}",
            f"Question: {question}",
            f"Retrieved: {retrieved}",
            f"Answer: {answer}",
            f"Judge reason: {reason}",
        ]
    )


def write_json(path: Path, body: dict[str, object]) -> None:
    path.write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8")


def read_json(path: Path) -> object:
    return json.loads(path.read_text(encoding="utf-8"))


def _rows_by_id(rows: list[dict[str, object]]) -> dict[str, dict[str, object]]:
    found: dict[str, dict[str, object]] = {}
    for row in rows:
        question_id = _text(row, "id")
        if question_id in found:
            raise SystemExit(f"The question id {question_id} is repeated.")
        found[question_id] = row
    return found


def _passed(row: dict[str, object]) -> bool:
    kind = _text(row, "kind")
    if kind == OUT_OF_REPO:
        return _flag(row, "refusalPass")
    return _flag(row, "retrievalPass")


def _flag(row: dict[str, object], name: str) -> bool:
    value = row.get(name)
    if not isinstance(value, bool):
        raise SystemExit(f"A question row has no {name}.")
    return value


def _text(row: dict[str, object], name: str) -> str:
    value = row.get(name)
    if not isinstance(value, str):
        raise SystemExit(f"A question row has no {name}.")
    return value


def _ranges(value: object) -> str:
    if not isinstance(value, list) or not value:
        return "none"
    parts: list[str] = []
    for item in value:
        if not isinstance(item, dict):
            raise SystemExit("A retrieved range is not an object.")
        path = item.get("path")
        start = item.get("startLine")
        end = item.get("endLine")
        if not isinstance(path, str) or not isinstance(start, int) or not isinstance(end, int):
            raise SystemExit("A retrieved range is incomplete.")
        parts.append(f"{path}:{start}-{end}")
    return ", ".join(parts)
