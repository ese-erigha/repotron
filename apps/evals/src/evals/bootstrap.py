import random


def paired_interval(
    deltas: list[float],
    samples: int = 1000,
    seed: int = 0,
) -> tuple[float, float, float]:
    if not deltas:
        raise ValueError("A paired bootstrap needs at least one difference.")
    observed = sum(deltas) / len(deltas)
    rng = random.Random(seed)
    means: list[float] = []
    for _ in range(samples):
        draw = [deltas[rng.randrange(len(deltas))] for _ in deltas]
        means.append(sum(draw) / len(draw))
    means.sort()
    low = means[int(0.025 * samples)]
    high = means[min(int(0.975 * samples), samples - 1)]
    return observed, low, high


def regression_below_zero(deltas: list[float], fail_line: float) -> bool:
    observed, _low, high = paired_interval(deltas)
    return high < 0 and -observed > fail_line
