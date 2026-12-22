import os

import httpx

GATEWAY_ORIGIN = "https://repotron-staging-gateway.ese-erigha.workers.dev"
EVAL_HEADER = "x-repotron-eval-token"


def main() -> None:
    token = os.environ.get("EVAL_TOKEN", "").strip()
    if token == "":
        raise SystemExit("EVAL_TOKEN is required.")
    origin = os.environ.get("EVAL_GATEWAY_ORIGIN", "").strip() or GATEWAY_ORIGIN
    response = httpx.get(
        f"{origin}/api/v1/answered-questions",
        headers={EVAL_HEADER: token},
        timeout=30.0,
    )
    if response.status_code != 200:
        raise SystemExit(f"The review list returned {response.status_code}.")
    payload: object = response.json()
    if not isinstance(payload, dict):
        raise SystemExit("The review list is not an object.")
    questions = payload.get("questions")
    if not isinstance(questions, list):
        raise SystemExit("The review list has no questions.")
    for item in questions:
        if not isinstance(item, dict):
            continue
        print(f"{item.get('id')}: {item.get('question')}")


if __name__ == "__main__":
    main()
