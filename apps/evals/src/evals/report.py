import math
from decimal import Decimal

# Five A/A runs on the unchanged staging gateway moved these averages by
# 0.010, 0.040, and 0.033. The fail lines sit above those ranges.
# Retrieval averages did not move, so any drop fails.
DROP_LIMITS = {
    "recall": Decimal(0),
    "precision": Decimal(0),
    "faithfulness": Decimal("0.02"),
    "answerRelevance": Decimal("0.05"),
    "citationAccuracy": Decimal("0.04"),
    "refusalAccuracy": Decimal(0),
}
# The largest single-question swings in those same runs.
FAITHFULNESS_WARN_DROP = Decimal("0.17")
RELEVANCE_WARN_DROP = Decimal("0.50")
INPUT_DOLLARS_PER_MILLION = Decimal("0.10")
OUTPUT_DOLLARS_PER_MILLION = Decimal("0.50")


def failing_scores(report: dict[str, float], baseline: dict[str, float]) -> list[str]:
    failed: list[str] = []
    for name, base in baseline.items():
        score = report.get(name)
        limit = DROP_LIMITS.get(name)
        if limit is None or score is None or Decimal(str(base)) - Decimal(str(score)) > limit:
            failed.append(name)
    return failed


def percentile_95(values: list[int]) -> int | None:
    if not values:
        return None
    ordered = sorted(values)
    index = max(math.ceil(0.95 * len(ordered)) - 1, 0)
    return ordered[index]


def dollars(input_tokens: int, output_tokens: int) -> float:
    cost = input_tokens * INPUT_DOLLARS_PER_MILLION + output_tokens * OUTPUT_DOLLARS_PER_MILLION
    return float(cost / Decimal(1_000_000))
