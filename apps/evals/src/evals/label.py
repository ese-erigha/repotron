import json
import os
import sys
from pathlib import Path

from evals.golden import load_golden, load_golden_indexes
from evals.review import fetch_review_list

GATEWAY_ORIGIN = "https://repotron-staging-gateway.ese-erigha.workers.dev"
ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("The label command needs one answered question id.")
    token = os.environ.get("EVAL_TOKEN", "").strip()
    if token == "":
        raise SystemExit("EVAL_TOKEN is required.")
    origin = os.environ.get("EVAL_GATEWAY_ORIGIN", "").strip() or GATEWAY_ORIGIN
    answered_id = sys.argv[1]
    rows = fetch_review_list(origin, token)
    row = find_answered(rows, answered_id)
    candidate = build_candidate(row, ROOT / "golden")
    path = Path("candidate.json")
    path.write_text(json.dumps(candidate, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {path}. Add the ground-truth line ranges, then run evals.promote.")


def find_answered(rows: list[dict[str, object]], answered_id: str) -> dict[str, object]:
    for row in rows:
        if row.get("id") == answered_id:
            return row
    raise SystemExit("The answered question id is not in the review list.")


def build_candidate(row: dict[str, object], golden_dir: Path) -> dict[str, object]:
    question = _text(row, "question")
    repository = _text(row, "repositoryFullName")
    existing = {item.question for item in load_golden(golden_dir)}
    if question in existing:
        raise SystemExit("The golden set already holds this question.")
    golden_file = golden_file_for(repository, golden_dir)
    answered_id = _text(row, "id")
    return {
        "goldenFile": golden_file,
        "id": f"{golden_file.removesuffix('.yaml')}-review-{answered_id[:8]}",
        "kind": "concept",
        "question": question,
        "ranges": [],
    }


def golden_file_for(repository: str, golden_dir: Path) -> str:
    for index in load_golden_indexes(golden_dir):
        if index.repository == repository:
            return f"{repository.split('/', 1)[1]}.yaml"
    raise SystemExit("The answered question is not from a golden repository.")


def _text(row: dict[str, object], name: str) -> str:
    value = row.get(name)
    if not isinstance(value, str) or value == "":
        raise SystemExit(f"The answered question needs {name}.")
    return value


if __name__ == "__main__":
    main()
