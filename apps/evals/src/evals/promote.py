import json
import sys
from pathlib import Path

import yaml

from evals.golden import load_golden
from evals.metrics import OUT_OF_REPO

ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("The promote command needs one labeled candidate file.")
    candidate = _read_candidate(Path(sys.argv[1]))
    promote(candidate, ROOT / "golden")
    print(f"Added {candidate['id']} to the golden set.")


def promote(candidate: dict[str, object], golden_dir: Path) -> None:
    question_id = _text(candidate, "id")
    existing = {question.id for question in load_golden(golden_dir)}
    if question_id in existing:
        raise SystemExit(f"The golden set already holds {question_id}.")
    kind = _text(candidate, "kind")
    ranges = candidate.get("ranges")
    if kind != OUT_OF_REPO and (not isinstance(ranges, list) or len(ranges) == 0):
        raise SystemExit("A labeled candidate needs ground-truth line ranges.")
    golden_file = golden_dir / _text(candidate, "goldenFile")
    if not golden_file.exists():
        raise SystemExit("The golden file does not exist.")
    parsed: object = yaml.safe_load(golden_file.read_text(encoding="utf-8"))
    if not isinstance(parsed, dict):
        raise SystemExit("The golden file is not an object.")
    questions = parsed.get("questions")
    if not isinstance(questions, list):
        raise SystemExit("The golden file has no questions.")
    questions.append(_golden_question(candidate))
    golden_file.write_text(yaml.safe_dump(parsed, sort_keys=False), encoding="utf-8")


def _golden_question(candidate: dict[str, object]) -> dict[str, object]:
    question: dict[str, object] = {
        "id": _text(candidate, "id"),
        "kind": _text(candidate, "kind"),
        "question": _text(candidate, "question"),
        "canary": True,
        "ranges": candidate.get("ranges", []),
    }
    return question


def _read_candidate(path: Path) -> dict[str, object]:
    parsed: object = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(parsed, dict):
        raise SystemExit("The candidate file is not an object.")
    candidate: dict[str, object] = {}
    for key, value in parsed.items():
        if isinstance(key, str):
            candidate[key] = value
    return candidate


def _text(candidate: dict[str, object], name: str) -> str:
    value = candidate.get(name)
    if not isinstance(value, str) or value == "":
        raise SystemExit(f"The candidate needs {name}.")
    return value


if __name__ == "__main__":
    main()
