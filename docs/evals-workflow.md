# Eval workflow

This file describes the eval job. The golden set, the six scores, and `baseline.json` live under `apps/evals`.

## Step 2: Score the pull request's gateway

`eval.yml` scores a pull request when the answer path or the eval harness changed. The live staging URL stays on the last merge.

On each pull request to `develop`, and on each new push to that pull request, `eval.yml` does this when the score paths changed:

1. Fail the job when the pull request adds a file under `infra/migrations`. The message says a schema change is scored after the merge.
2. When the pull request changes `apps/gateway`, `packages/domain`, or `packages/db`, deploy a preview. In the GitHub checkout only, set the Worker name to `repotron-pr-<number>-gateway`. The committed config stays `repotron-staging-gateway`. The rate-limiter binding stays pointed at `repotron-staging-gateway`.
3. Deploy that Worker with `cf deploy` and the gateway secrets. Set `EVAL_GATEWAY_ORIGIN` to `https://repotron-pr-<number>-gateway.ese-erigha.workers.dev`. Delete that Worker when the pull request closes. When only the eval harness or `eval.yml` changed, skip the preview. The questions then call the staging gateway.
4. Ask the 30 questions, one at a time, with the eval token.
5. Compare the six scores with `baseline.json`. Exit 1 when recall, precision, or refusal accuracy drops at all. Exit 1 when faithfulness drops by more than 0.02, answer relevance drops by more than 0.05, or citation accuracy drops by more than 0.04. Exit 1 when a question passes on the baseline and fails on this run. Exit 1 when an answerable question returns the not-found sentence. A generation score drop larger than the A/A swing prints a warning and does not fail the job by itself.
6. Keep `report.json` as a workflow artifact. On a pull request, comment the six scores. The report also lists recall, precision, Hit@1, faithfulness, and refusal accuracy for each question kind.

The preview uses the staging database, the staging vector index, and the staging rate limiter. A new Worker does not inherit secrets, so the deploy sends them. A manual run does not deploy a preview. It calls the public staging URL.

Do not do these things in this job:

- Do not deploy the web Worker.
- Do not apply a SQL file.
- Do not create a second database or a second vector index.
- Do not index Zod, Hono, or Flask again.

A pull request that changes `apps/pipeline` or `apps/indexer` rebuilds one fixture index. The fixture repository is `developit/mitt` at the commit in `apps/evals/golden/fixture/mitt.yaml`. The job deploys `repotron-pr-<number>-pipeline` and `repotron-pr-<number>-gateway`. The preview gateway binds the preview pipeline. The job deletes any old fixture index, builds the fixture index, and asks the fixture questions. A retrieval miss or a failed refusal fails the job. The job then deletes the fixture index. Closing the pull request deletes both preview Workers.

The fixture path uses the staging database and the staging vector index. It does not replace the live Hono, Zod, or Flask indexes. The recent index list omits the fixture repository.

The 30-question job timeout stays 60 minutes. One run is 30 answers plus the judge. The fixture job timeout is 30 minutes.

The 30-question score runs when the pull request changes `apps/gateway`, `packages/domain`, `packages/db`, `apps/evals`, or `.github/workflows/eval.yml`. The fixture score runs when the pull request changes `apps/pipeline`, `apps/indexer`, the fixture golden file, the fixture harness, the eval-index routes, or `eval.yml`. A docs-only change lints and skips the preview and the questions. A manual run always asks the 30 questions against staging. A manual run does not rebuild the fixture index.

## Tier 2 nightly run

`eval-nightly.yml` scores the 30 golden questions and the 30 hold questions every night, and on a manual run. The run calls the staging gateway. It stores the first Tier 2 baseline at `tier2/baseline.json` in R2. Later runs compare each question with that baseline and run a paired bootstrap. The job fails only when the confidence interval sits fully below zero and the drop is larger than the fail line.

The hold files use the same index ids as the live golden set. The Tier 2 run exits before it asks questions when an index id is missing.

## Production review

`uv run python -m evals.review` lists recent answered questions from staging. The call needs `EVAL_TOKEN`. The list shows the question and the answer. It marks a refusal when the question is not an `out_of_repo` canary. `uv run python -m evals.label <id>` writes `candidate.json` for a new question. A person adds the ground-truth line ranges. `uv run python -m evals.promote candidate.json` adds that labeled question to the golden set as a canary. The promote command refuses a candidate with no line ranges. The label command refuses a question that the golden set already holds.

## A/A measurement

`uv run python -m evals.aa` scores the same staging gateway more than once. `AA_RUNS` sets the count. The count must be from 5 to 10. The default is 5. The command writes `aa-report.json` with the minimum, the maximum, and the standard deviation. It exits 1 when a retrieval pass flips between runs. This command calls the gateway and the judge. It writes answer rows.

## Step 3: Block the merge

The `develop` ruleset requires these Eval checks: `Lint`, `Detect score paths`, `Reject a schema change`, `Upload the pipeline preview`, `Upload the gateway preview`, `Rebuild and score the fixture index`, and `eval`. A skipped check counts as a pass. A failed check blocks the merge.

A merge to `develop` still deploys staging through `deploy-staging.yml`. The preview Workers exist only for the eval. Closing the pull request deletes `repotron-pr-<number>-gateway` and `repotron-pr-<number>-pipeline`.
