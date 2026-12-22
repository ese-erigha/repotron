import httpx

from evals.baseline import build_baseline, question_rows, read_json, write_json
from evals.bootstrap import paired_interval, regression_below_zero
from evals.golden import GoldenQuestion, load_golden_with_hold
from evals.metrics import OUT_OF_REPO
from evals.run import GATEWAY_ORIGIN, ROOT, score_report

_FAITHFULNESS_FAIL_LINE = 0.02


def main() -> None:
    questions = load_golden_with_hold(ROOT)
    _require_indexes(questions)
    report = score_report(questions)
    write_json(ROOT / "tier2-report.json", report)
    baseline_path = ROOT / "tier2-baseline.json"
    if not baseline_path.exists():
        scores = report.get("scores")
        versions = report.get("versions")
        rows = report.get("questions")
        if (
            not isinstance(scores, dict)
            or not isinstance(versions, dict)
            or not isinstance(rows, list)
        ):
            raise SystemExit("The Tier 2 report is incomplete.")
        write_json(baseline_path, build_baseline(_float_scores(scores), versions, _rows(rows)))
        print("The Tier 2 baseline was missing. This run saved it. The next run will compare.")
        return
    baseline = read_json(baseline_path)
    rows = question_rows(baseline)
    current = question_rows(report)
    if rows is None or current is None:
        raise SystemExit("The Tier 2 baseline has no question rows.")
    retrieval = _deltas(rows, current, "retrieval")
    faithfulness = _deltas(rows, current, "faithfulness")
    _print_interval("retrieval", retrieval)
    _print_interval("faithfulness", faithfulness)
    if regression_below_zero(retrieval, 0) or regression_below_zero(
        faithfulness, _FAITHFULNESS_FAIL_LINE
    ):
        raise SystemExit("The Tier 2 paired bootstrap found a regression.")


def _require_indexes(questions: list[GoldenQuestion]) -> None:
    ids = sorted({question.index_id for question in questions})
    missing: list[str] = []
    with httpx.Client(timeout=30.0) as client:
        for index_id in ids:
            response = client.get(f"{GATEWAY_ORIGIN}/api/v1/indexes/{index_id}")
            if response.status_code != 200:
                missing.append(index_id)
    if missing:
        raise SystemExit("The Tier 2 index is missing: " + ", ".join(missing))


def _deltas(
    baseline_rows: list[dict[str, object]],
    current_rows: list[dict[str, object]],
    metric: str,
) -> list[float]:
    current_by_id = {str(row["id"]): row for row in current_rows}
    deltas: list[float] = []
    for baseline in baseline_rows:
        current = current_by_id.get(str(baseline["id"]))
        if current is None:
            raise SystemExit("The Tier 2 run is missing a baseline question.")
        deltas.append(_value(current, metric) - _value(baseline, metric))
    return deltas


def _value(row: dict[str, object], metric: str) -> float:
    if metric == "faithfulness":
        value = row.get("faithfulness")
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise SystemExit("A Tier 2 row has no faithfulness.")
        return float(value)
    kind = row.get("kind")
    name = "refusalPass" if kind == OUT_OF_REPO else "retrievalPass"
    flag = row.get(name)
    if not isinstance(flag, bool):
        raise SystemExit(f"A Tier 2 row has no {name}.")
    return 1.0 if flag else 0.0


def _print_interval(name: str, deltas: list[float]) -> None:
    observed, low, high = paired_interval(deltas)
    print(f"{name} delta {observed:.4f}, interval {low:.4f} to {high:.4f}")


def _float_scores(scores: dict[object, object]) -> dict[str, float]:
    values: dict[str, float] = {}
    for key, value in scores.items():
        if isinstance(key, str) and isinstance(value, int | float) and not isinstance(value, bool):
            values[key] = float(value)
    return values


def _rows(rows: list[object]) -> list[dict[str, object]]:
    parsed: list[dict[str, object]] = []
    for item in rows:
        if not isinstance(item, dict):
            raise SystemExit("A Tier 2 question is not an object.")
        row: dict[str, object] = {}
        for key, value in item.items():
            if isinstance(key, str):
                row[key] = value
        parsed.append(row)
    return parsed


if __name__ == "__main__":
    main()
