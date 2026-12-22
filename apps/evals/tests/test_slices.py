from evals.metrics import NOT_FOUND_ANSWER, OUT_OF_REPO, QuestionScore
from evals.ranges import LineRange
from evals.slices import slice_scores


def test_when_two_kinds_are_scored_then_each_kind_keeps_its_own_recall() -> None:
    hit = LineRange("src/app.py", 10, 20)
    miss = LineRange("src/other.py", 1, 2)
    questions = [
        QuestionScore("concept", (hit,), (hit,), (), "See [1]."),
        QuestionScore("architecture", (hit,), (miss,), (), "See [1]."),
    ]
    records = [
        {"kind": "concept", "faithfulness": 1.0},
        {"kind": "architecture", "faithfulness": 0.5},
    ]

    slices = slice_scores(questions, records)

    assert slices["concept"]["recall"] == 1
    assert slices["architecture"]["recall"] == 0
    assert slices["concept"]["faithfulness"] == 1
    assert slices["architecture"]["faithfulness"] == 0.5


def test_when_a_slice_is_out_of_repo_then_only_refusal_accuracy_is_set() -> None:
    questions = [QuestionScore(OUT_OF_REPO, (), (), (), NOT_FOUND_ANSWER)]
    records = [{"kind": OUT_OF_REPO, "faithfulness": 1.0}]

    slices = slice_scores(questions, records)

    assert slices[OUT_OF_REPO]["recall"] is None
    assert slices[OUT_OF_REPO]["refusalAccuracy"] == 1
    assert slices[OUT_OF_REPO]["faithfulness"] == 1
