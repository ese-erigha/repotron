from evals.run import _answerable_refusals


def test_when_an_answerable_question_returns_not_found_then_the_gate_names_it() -> None:
    refused = _answerable_refusals(
        [
            {
                "id": "zod-start-01",
                "kind": "start_here",
                "answer": "I did not find this in the repository.",
            }
        ]
    )

    assert refused == ["zod-start-01"]


def test_when_an_out_of_repo_question_returns_not_found_then_the_gate_ignores_it() -> None:
    refused = _answerable_refusals(
        [
            {
                "id": "zod-out-01",
                "kind": "out_of_repo",
                "answer": "I did not find this in the repository.",
            }
        ]
    )

    assert refused == []
