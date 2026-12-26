from pathlib import Path

from evals.review import format_review_row, needs_label, out_of_repo_questions


def test_when_an_answerable_question_refuses_then_the_review_marks_it_for_a_label() -> None:
    known = {"What is the refund policy?"}
    row = format_review_row(
        {
            "id": "abc",
            "repositoryFullName": "colinhacks/zod",
            "commitSha": "e32e08836e451e26f53f5ff6efe4fb92b07a47ad",
            "question": "Where do I start?",
            "answer": "I did not find this in the repository.",
        },
        known,
    )

    assert "label: this answer refused" in row


def test_when_an_out_of_repo_question_refuses_then_the_review_does_not_ask_for_a_label() -> None:
    marked = needs_label(
        "What is the refund policy?",
        "I did not find this in the repository.",
        {"What is the refund policy?"},
    )

    assert marked is False


def test_when_the_golden_files_load_then_the_known_refusals_are_the_out_of_repo_questions() -> None:
    root = Path(__file__).resolve().parents[1]
    known = out_of_repo_questions(root / "golden")

    assert "What is the refund policy?" in known
    assert "Where do I start?" not in known
