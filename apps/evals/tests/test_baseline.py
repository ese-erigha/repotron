from pathlib import Path

from evals.baseline import (
    average_scores,
    format_flip,
    model_versions,
    pass_to_fail,
    question_rows,
    version_mismatch,
)
from evals.golden import golden_hash, load_golden_indexes
from evals.metrics import OUT_OF_REPO

ROOT = Path(__file__).resolve().parents[1]
MODELS_PATH = ROOT.parent.parent / "packages" / "domain" / "src" / "models.ts"


def test_when_the_baseline_holds_only_averages_then_the_scores_still_load() -> None:
    scores = average_scores({"recall": 0.66, "faithfulness": 0.99})

    assert scores == {"recall": 0.66, "faithfulness": 0.99}
    assert question_rows({"recall": 0.66}) is None


def test_when_a_saved_pass_fails_on_the_new_run_then_that_question_is_a_flip() -> None:
    baseline = [_row("hono-concept-01", "concept", True)]
    current = [_row("hono-concept-01", "concept", False)]

    flipped = pass_to_fail(baseline, current)

    assert [row["id"] for row in flipped] == ["hono-concept-01"]


def test_when_an_out_of_repo_refusal_stays_passed_then_the_question_is_not_a_flip() -> None:
    baseline = [_row("hono-out-01", OUT_OF_REPO, True)]
    current = [_row("hono-out-01", OUT_OF_REPO, True)]

    flipped = pass_to_fail(baseline, current)

    assert flipped == []


def test_when_the_golden_hash_differs_then_the_version_check_names_the_field() -> None:
    saved = {"versions": _versions("aaa")}
    current = _versions("bbb")

    mismatch = version_mismatch(saved, current)

    assert mismatch == "The baseline goldenHash does not match this run."


def test_when_a_question_flips_then_the_report_names_the_question_and_the_judge_reason() -> None:
    text = format_flip(_row("hono-concept-01", "concept", False))

    assert "Pass to fail: hono-concept-01" in text
    assert "Question: How does Hono mount another app?" in text
    assert "Retrieved: src/hono-base.ts:352-403" in text
    assert "Judge reason: Faithfulness: the answer adds a claim." in text


def test_when_the_golden_files_are_hashed_then_the_digest_has_64_characters() -> None:
    digest = golden_hash(ROOT / "golden")

    assert len(digest) == 64


def test_when_the_golden_indexes_load_then_the_set_has_three_repositories() -> None:
    indexes = load_golden_indexes(ROOT / "golden")

    assert len(indexes) == 3


def test_when_the_domain_model_file_is_read_then_the_answer_model_is_the_judge_model() -> None:
    answer_model_id, embedding_model_id = model_versions(MODELS_PATH)

    assert answer_model_id == "anthropic/claude-haiku-5.5"
    assert embedding_model_id == "mongodb/voyage-code-4"


def _versions(golden_hash_value: str) -> dict[str, object]:
    return {
        "goldenHash": golden_hash_value,
        "answerModelId": "anthropic/claude-haiku-5.5",
        "judgeModelId": "anthropic/claude-haiku-5.5",
        "embeddingModelId": "mongodb/voyage-code-4",
        "indexCommits": {"honojs/hono": "abc"},
    }


def _row(question_id: str, kind: str, passed: bool) -> dict[str, object]:
    return {
        "id": question_id,
        "kind": kind,
        "question": "How does Hono mount another app?",
        "answer": "Call route.",
        "retrieved": [{"path": "src/hono-base.ts", "startLine": 352, "endLine": 403}],
        "retrievalPass": passed if kind != OUT_OF_REPO else None,
        "refusalPass": passed if kind == OUT_OF_REPO else None,
        "judgeReason": "Faithfulness: the answer adds a claim.",
    }
