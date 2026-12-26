import os
import sys
import time
from pathlib import Path

import httpx

from evals.golden import GoldenIndex, load_golden_indexes

GATEWAY_ORIGIN = "https://repotron-staging-gateway.ese-erigha.workers.dev"
ROOT = Path(__file__).resolve().parents[2]
EVAL_HEADER = "x-repotron-eval-token"
POLL_SECONDS = 5
POLL_LIMIT = 180


def main() -> None:
    if len(sys.argv) != 2 or sys.argv[1] not in {"build", "delete"}:
        raise SystemExit("Use rebuild.py build or rebuild.py delete.")
    token = _env("EVAL_TOKEN")
    origin = os.environ.get("EVAL_GATEWAY_ORIGIN", "").strip() or GATEWAY_ORIGIN
    indexes = load_golden_indexes(ROOT / "golden" / "fixture")
    if len(indexes) != 1:
        raise SystemExit("The fixture golden set must name one index.")
    timeout = httpx.Timeout(60.0)
    with httpx.Client(timeout=timeout) as client:
        if sys.argv[1] == "delete":
            delete_index(client, origin, indexes[0], token)
            return
        build_index(client, origin, indexes[0], token)


def build_index(client: httpx.Client, origin: str, index: GoldenIndex, token: str) -> None:
    delete_index(client, origin, index, token)
    _create_until_ready(client, origin, index, token)


def delete_index(client: httpx.Client, origin: str, index: GoldenIndex, token: str) -> None:
    response = client.post(
        f"{origin}/api/v1/eval-indexes/{index.index_id}/deletions",
        headers={EVAL_HEADER: token},
    )
    if response.status_code == 404:
        return
    if response.status_code != 200:
        raise SystemExit(f"The fixture deletion returned {response.status_code}.")
    _wait_until_missing(client, origin, index.index_id)


def _create_until_ready(client: httpx.Client, origin: str, index: GoldenIndex, token: str) -> None:
    status, body = _request_index(client, origin, index, token)
    if status == 200:
        _wait_until_missing(client, origin, index.index_id)
        status, body = _request_index(client, origin, index, token)
    if status != 201:
        raise SystemExit(f"The fixture index request returned {status}.")
    if body.get("id") != index.index_id:
        raise SystemExit("The fixture index id does not match the golden file.")
    _wait_until_ready(client, origin, index)


def _request_index(
    client: httpx.Client, origin: str, index: GoldenIndex, token: str
) -> tuple[int, dict[str, object]]:
    owner, name = index.repository.split("/", 1)
    payload = {"url": f"https://github.com/{owner}/{name}", "commitSha": index.commit_sha}
    response = client.post(
        f"{origin}/api/v1/eval-indexes", headers={EVAL_HEADER: token}, json=payload
    )
    if response.status_code not in {200, 201}:
        raise SystemExit(f"The fixture index request returned {response.status_code}.")
    body = response.json()
    if not isinstance(body, dict):
        raise SystemExit("The fixture index response is not an object.")
    parsed: dict[str, object] = {}
    for key, value in body.items():
        if isinstance(key, str):
            parsed[key] = value
    return response.status_code, parsed


def _wait_until_ready(client: httpx.Client, origin: str, index: GoldenIndex) -> None:
    for _ in range(POLL_LIMIT):
        response = client.get(f"{origin}/api/v1/indexes/{index.index_id}")
        if response.status_code == 200:
            body = response.json()
            if isinstance(body, dict) and body.get("status") == "ready":
                if body.get("commitSha") != index.commit_sha:
                    raise SystemExit("The fixture index commit does not match the golden file.")
                return
            if isinstance(body, dict) and body.get("status") == "failed":
                raise SystemExit("The fixture index failed.")
        time.sleep(POLL_SECONDS)
    raise SystemExit("The fixture index did not become ready.")


def _wait_until_missing(client: httpx.Client, origin: str, index_id: str) -> None:
    for _ in range(POLL_LIMIT):
        response = client.get(f"{origin}/api/v1/indexes/{index_id}")
        if response.status_code == 404:
            return
        time.sleep(POLL_SECONDS)
    raise SystemExit("The fixture index was not deleted.")


def _env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if value == "":
        raise SystemExit(f"{name} is required.")
    return value


if __name__ == "__main__":
    main()
