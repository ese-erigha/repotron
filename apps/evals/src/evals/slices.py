from evals.metrics import QuestionScore, score_retrieval


def slice_scores(
    questions: list[QuestionScore],
    records: list[dict[str, object]],
) -> dict[str, dict[str, float | None]]:
    kinds = sorted({question.kind for question in questions})
    return {kind: _one_slice(kind, questions, records) for kind in kinds}


def _one_slice(
    kind: str,
    questions: list[QuestionScore],
    records: list[dict[str, object]],
) -> dict[str, float | None]:
    subset = [question for question in questions if question.kind == kind]
    retrieval = score_retrieval(subset)
    return {
        "recall": retrieval.recall,
        "precision": retrieval.precision,
        "identifierHitAt1": retrieval.identifier_hit_at_1,
        "faithfulness": _faithfulness(kind, records),
        "refusalAccuracy": retrieval.refusal_accuracy,
    }


def _faithfulness(kind: str, records: list[dict[str, object]]) -> float | None:
    values: list[float] = []
    for record in records:
        if record.get("kind") != kind:
            continue
        value = record.get("faithfulness")
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise TypeError("A slice row has no faithfulness.")
        values.append(float(value))
    if not values:
        return None
    return sum(values) / len(values)
