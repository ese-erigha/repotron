from pathlib import Path

import pytest

from evals.label import build_candidate, golden_file_for


def test_when_the_question_is_new_then_the_candidate_names_the_golden_file() -> None:
    root = Path(__file__).resolve().parents[1]
    candidate = build_candidate(
        {
            "id": "fb2902d122cb4fefa01f39cbaba5776d",
            "repositoryFullName": "honojs/hono",
            "question": "How does Hono mount an app?",
        },
        root / "golden",
    )

    assert candidate["goldenFile"] == "hono.yaml"
    assert candidate["question"] == "How does Hono mount an app?"
    assert candidate["ranges"] == []


def test_when_the_golden_set_already_holds_the_question_then_the_label_refuses_it() -> None:
    root = Path(__file__).resolve().parents[1]

    with pytest.raises(SystemExit, match="already holds this question"):
        build_candidate(
            {
                "id": "abc",
                "repositoryFullName": "honojs/hono",
                "question": "Where do I start?",
            },
            root / "golden",
        )


def test_when_the_repository_is_not_in_the_golden_set_then_the_label_refuses_it() -> None:
    root = Path(__file__).resolve().parents[1]

    with pytest.raises(SystemExit, match="not from a golden repository"):
        golden_file_for("developit/mitt", root / "golden")
