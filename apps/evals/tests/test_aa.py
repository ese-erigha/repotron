from evals.aa import summarize
from evals.metrics import OUT_OF_REPO


def test_when_two_runs_keep_the_same_passes_then_the_retrieval_flip_list_is_empty() -> None:
    summary = summarize([_report(True, 1.0), _report(True, 0.9)])

    assert summary["retrievalFlips"] == []
    scores = summary["scores"]
    assert isinstance(scores, dict)
    recall = scores["recall"]
    assert isinstance(recall, dict)
    assert recall["min"] == 0.6
    assert recall["max"] == 0.6


def test_when_a_retrieval_pass_changes_between_runs_then_that_question_is_a_flip() -> None:
    summary = summarize([_report(True, 1.0), _report(False, 1.0)])

    assert summary["retrievalFlips"] == ["hono-concept-01"]


def test_when_faithfulness_moves_and_retrieval_holds_then_the_spread_records_the_move() -> None:
    summary = summarize([_report(True, 1.0), _report(True, 0.8)])

    questions = summary["questions"]
    assert isinstance(questions, list)
    first = questions[0]
    assert isinstance(first, dict)
    faithfulness = first["faithfulness"]
    assert isinstance(faithfulness, dict)
    assert faithfulness["min"] == 0.8
    assert faithfulness["max"] == 1.0
    assert summary["retrievalFlips"] == []


def _report(passed: bool, faithfulness: float) -> dict[str, object]:
    return {
        "scores": {
            "recall": 0.6,
            "precision": 0.1,
            "faithfulness": faithfulness,
            "answerRelevance": 0.8,
            "citationAccuracy": 0.2,
            "refusalAccuracy": 1.0,
        },
        "questions": [
            {
                "id": "hono-concept-01",
                "kind": "concept",
                "retrievalPass": passed,
                "refusalPass": None,
                "faithfulness": faithfulness,
            },
            {
                "id": "hono-out-01",
                "kind": OUT_OF_REPO,
                "retrievalPass": None,
                "refusalPass": True,
                "faithfulness": 1.0,
            },
        ],
    }
