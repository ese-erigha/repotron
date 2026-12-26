from pathlib import Path

from evals.golden import load_golden, load_golden_fixture, load_golden_with_hold


def test_when_the_golden_files_load_then_the_run_asks_thirty_questions() -> None:
    root = Path(__file__).resolve().parents[1]
    questions = load_golden(root / "golden")

    assert len(questions) == 30


def test_when_the_golden_files_load_then_the_out_of_repo_questions_are_canaries() -> None:
    root = Path(__file__).resolve().parents[1]
    questions = load_golden(root / "golden")
    canaries = [question.id for question in questions if question.canary]

    assert canaries == ["flask-out-01", "hono-out-01", "zod-out-01"]


def test_when_the_hold_set_loads_then_the_tier_two_run_has_sixty_questions() -> None:
    root = Path(__file__).resolve().parents[1]
    questions = load_golden_with_hold(root)

    assert len(questions) == 60


def test_when_the_fixture_set_loads_then_the_index_run_asks_eight_questions() -> None:
    root = Path(__file__).resolve().parents[1]
    questions = load_golden_fixture(root)

    assert len(questions) == 8
    assert questions[0].index_id == "78983309-6b41670516ed8e8b738612f60491995470aa63b3"
