from evals.report import failing_scores


def test_when_recall_drops_at_all_then_the_gate_fails() -> None:
    failed = failing_scores({"recall": 0.99}, {"recall": 1.0})

    assert failed == ["recall"]


def test_when_faithfulness_drops_by_the_noise_line_then_the_gate_passes() -> None:
    failed = failing_scores({"faithfulness": 0.98}, {"faithfulness": 1.0})

    assert failed == []


def test_when_answer_relevance_drops_past_the_noise_line_then_the_gate_fails() -> None:
    failed = failing_scores({"answerRelevance": 0.94}, {"answerRelevance": 1.0})

    assert failed == ["answerRelevance"]


def test_when_citation_accuracy_drops_by_the_noise_line_then_the_gate_passes() -> None:
    failed = failing_scores({"citationAccuracy": 0.96}, {"citationAccuracy": 1.0})

    assert failed == []
