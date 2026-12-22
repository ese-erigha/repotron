from evals.bootstrap import paired_interval, regression_below_zero


def test_when_every_question_keeps_the_same_score_then_the_interval_includes_zero() -> None:
    observed, low, high = paired_interval([0.0, 0.0, 0.0, 0.0])

    assert observed == 0
    assert low <= 0 <= high
    assert not regression_below_zero([0.0, 0.0, 0.0, 0.0], 0)


def test_when_every_question_loses_a_pass_then_the_bootstrap_reports_a_regression() -> None:
    deltas = [-1.0, -1.0, -1.0, -1.0, -1.0, -1.0]

    assert regression_below_zero(deltas, 0)
