import os
from pathlib import Path

import httpx

from evals.golden import load_golden
from evals.metrics import NOT_FOUND_ANSWER, OUT_OF_REPO

GATEWAY_ORIGIN = "https://repotron-staging-gateway.ese-erigha.workers.dev"
EVAL_HEADER = "x-repotron-eval-token"
ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    token = os.environ.get("EVAL_TOKEN", "").strip()
    if token == "":
        raise SystemExit("EVAL_TOKEN is required.")
    origin = os.environ.get("EVAL_GATEWAY_ORIGIN", "").strip() or GATEWAY_ORIGIN
    questions = fetch_review_list(origin, token)
    known_refusals = out_of_repo_questions(ROOT / "golden")
    for item in questions:
        print(format_review_row(item, known_refusals))
        print()


def fetch_review_list(origin: str, token: str) -> list[dict[str, object]]:
    response = httpx.get(
        f"{origin}/api/v1/answered-questions",
        headers={EVAL_HEADER: token},
        timeout=30.0,
    )
    if response.status_code != 200:
        raise SystemExit(f"The review list returned {response.status_code}.")
    payload: object = response.json()
    if not isinstance(payload, dict):
        raise SystemExit("The review list is not an object.")
    questions = payload.get("questions")
    if not isinstance(questions, list):
        raise SystemExit("The review list has no questions.")
    rows: list[dict[str, object]] = []
    for item in questions:
        if isinstance(item, dict):
            rows.append(_object_map(item))
    return rows


def out_of_repo_questions(golden_dir: Path) -> set[str]:
    return {
        question.question for question in load_golden(golden_dir) if question.kind == OUT_OF_REPO
    }


def format_review_row(item: dict[str, object], known_refusals: set[str]) -> str:
    question = str(item.get("question", ""))
    answer = str(item.get("answer", ""))
    lines = [
        f"id: {item.get('id')}",
        f"repository: {item.get('repositoryFullName')}",
        f"commit: {item.get('commitSha')}",
        f"question: {question}",
        f"answer: {answer}",
    ]
    if needs_label(question, answer, known_refusals):
        lines.append("label: this answer refused, and the question is not an out_of_repo canary.")
    return "\n".join(lines)


def needs_label(question: str, answer: str, known_refusals: set[str]) -> bool:
    return NOT_FOUND_ANSWER in answer and question not in known_refusals


def _object_map(value: dict[object, object]) -> dict[str, object]:
    row: dict[str, object] = {}
    for key, item in value.items():
        if isinstance(key, str):
            row[key] = item
    return row


if __name__ == "__main__":
    main()
