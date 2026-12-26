from pathlib import Path

from evals.golden import load_golden_indexes


def test_when_the_fixture_index_loads_then_the_commit_matches_the_index_id() -> None:
    root = Path(__file__).resolve().parents[1]
    indexes = load_golden_indexes(root / "golden" / "fixture")

    assert len(indexes) == 1
    assert indexes[0].repository == "developit/mitt"
    assert indexes[0].index_id.endswith(indexes[0].commit_sha)
