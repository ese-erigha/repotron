import os
import statistics
import sys

from evals.baseline import write_json
from evals.metrics import OUT_OF_REPO
from evals.run import ROOT, score_report

_SCORE_NAMES = (
    "recall",
    "precision",
    "faithfulness",
    "answerRelevance",
    "citationAccuracy",
    "refusalAccuracy",
)
_MIN_RUNS = 5
_MAX_RUNS = 10


def main() -> None:
    runs = _run_count()
    reports: list[dict[str, object]] = []
    for index in range(runs):
        print(f"A/A run {index + 1} of {runs}", file=sys.stderr)
        report = score_report()
        write_json(ROOT / f"aa-run-{index + 1}.json", report)
        reports.append(report)
    summary = summarize(reports)
    write_json(ROOT / "aa-report.json", summary)
    print_summary(summary)
    flips = summary.get("retrievalFlips")
    if isinstance(flips, list) and flips:
        raise SystemExit("A retrieval pass flipped on an unchanged index.")


def summarize(reports: list[dict[str, object]]) -> dict[str, object]:
    if len(reports) < 2:
        raise ValueError("An A/A summary needs at least two runs.")
    return {
        "runs": len(reports),
        "scores": _score_spread(reports),
        "questions": _question_spread(reports),
        "retrievalFlips": _retrieval_flips(reports),
    }


def print_summary(summary: dict[str, object]) -> None:
    print(summary)


def _run_count() -> int:
    raw = os.environ.get("AA_RUNS", "").strip()
    if raw == "":
        return _MIN_RUNS
    if not raw.isdigit():
        raise SystemExit("AA_RUNS must be a whole number from 5 to 10.")
    runs = int(raw)
    if runs < _MIN_RUNS or runs > _MAX_RUNS:
        raise SystemExit("AA_RUNS must be a whole number from 5 to 10.")
    return runs


def _score_spread(reports: list[dict[str, object]]) -> dict[str, dict[str, float]]:
    spread: dict[str, dict[str, float]] = {}
    for name in _SCORE_NAMES:
        values = [_score(report, name) for report in reports]
        spread[name] = _spread(values)
    return spread


def _question_spread(reports: list[dict[str, object]]) -> list[dict[str, object]]:
    first_rows = _rows(reports[0])
    questions: list[dict[str, object]] = []
    for row in first_rows:
        question_id = _text(row, "id")
        passes = [_passed(_row_by_id(report, question_id)) for report in reports]
        faithfulness = [
            _number(_row_by_id(report, question_id), "faithfulness") for report in reports
        ]
        questions.append(
            {
                "id": question_id,
                "kind": _text(row, "kind"),
                "passes": sum(1 for item in passes if item),
                "flipped": len(set(passes)) > 1,
                "faithfulness": _spread(faithfulness),
            }
        )
    return questions


def _retrieval_flips(reports: list[dict[str, object]]) -> list[str]:
    flipped: list[str] = []
    for row in _rows(reports[0]):
        question_id = _text(row, "id")
        passes = [_passed(_row_by_id(report, question_id)) for report in reports]
        if len(set(passes)) > 1:
            flipped.append(question_id)
    return flipped


def _spread(values: list[float]) -> dict[str, float]:
    return {
        "min": min(values),
        "max": max(values),
        "stdev": statistics.stdev(values),
    }


def _score(report: dict[str, object], name: str) -> float:
    scores = report.get("scores")
    if not isinstance(scores, dict):
        raise TypeError("An A/A run has no scores.")
    value = scores.get(name)
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise TypeError(f"An A/A run has no {name}.")
    return float(value)


def _rows(report: dict[str, object]) -> list[dict[str, object]]:
    raw = report.get("questions")
    if not isinstance(raw, list):
        raise TypeError("An A/A run has no questions.")
    rows: list[dict[str, object]] = []
    for item in raw:
        if not isinstance(item, dict):
            raise TypeError("An A/A question is not an object.")
        row: dict[str, object] = {}
        for key, value in item.items():
            if not isinstance(key, str):
                raise TypeError("An A/A question has a key that is not text.")
            row[key] = value
        rows.append(row)
    return rows


def _row_by_id(report: dict[str, object], question_id: str) -> dict[str, object]:
    for row in _rows(report):
        if row.get("id") == question_id:
            return row
    raise ValueError(f"An A/A run has no question {question_id}.")


def _passed(row: dict[str, object]) -> bool:
    kind = _text(row, "kind")
    name = "refusalPass" if kind == OUT_OF_REPO else "retrievalPass"
    value = row.get(name)
    if not isinstance(value, bool):
        raise TypeError(f"An A/A question has no {name}.")
    return value


def _text(row: dict[str, object], name: str) -> str:
    value = row.get(name)
    if not isinstance(value, str):
        raise TypeError(f"An A/A question has no {name}.")
    return value


def _number(row: dict[str, object], name: str) -> float:
    value = row.get(name)
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise TypeError(f"An A/A question has no {name}.")
    return float(value)


if __name__ == "__main__":
    main()
