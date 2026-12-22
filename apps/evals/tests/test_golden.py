from pathlib import Path

from evals.golden import load_golden


def test_when_the_golden_files_load_then_the_run_asks_thirty_questions() -> None:
    root = Path(__file__).resolve().parents[1]
    questions = load_golden(root / "golden")

    assert len(questions) == 30


def test_when_the_golden_files_load_then_the_out_of_repo_questions_are_canaries() -> None:
    root = Path(__file__).resolve().parents[1]
    questions = load_golden(root / "golden")
    canaries = [question.id for question in questions if question.canary]

    assert canaries == ["flask-out-01", "hono-out-01", "zod-out-01"]
