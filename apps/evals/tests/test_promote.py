from pathlib import Path

import pytest
import yaml

from evals.promote import promote


def test_when_a_candidate_has_no_line_ranges_then_promote_refuses_it(tmp_path: Path) -> None:
    golden = tmp_path / "golden"
    golden.mkdir()
    (golden / "hono.yaml").write_text(
        "repository: honojs/hono\nindexId: index\nquestions: []\n",
        encoding="utf-8",
    )
    candidate = {
        "goldenFile": "hono.yaml",
        "id": "hono-prod-01",
        "kind": "concept",
        "question": "How does Hono mount an app?",
        "ranges": [],
    }

    with pytest.raises(SystemExit, match="ground-truth line ranges"):
        promote(candidate, golden)


def test_when_a_candidate_has_line_ranges_then_promote_adds_a_canary(tmp_path: Path) -> None:
    golden = tmp_path / "golden"
    golden.mkdir()
    path = golden / "hono.yaml"
    path.write_text(
        "repository: honojs/hono\nindexId: index\nquestions: []\n",
        encoding="utf-8",
    )
    candidate = {
        "goldenFile": "hono.yaml",
        "id": "hono-prod-01",
        "kind": "concept",
        "question": "How does Hono mount an app?",
        "ranges": [{"path": "src/hono-base.ts", "startLine": 352, "endLine": 403}],
    }

    promote(candidate, golden)

    parsed = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert isinstance(parsed, dict)
    questions = parsed["questions"]
    assert isinstance(questions, list)
    assert questions[0]["id"] == "hono-prod-01"
    assert questions[0]["canary"] is True
