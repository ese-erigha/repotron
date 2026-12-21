# Convert the Repotron eval to the production playbook

This document maps the current Repotron eval to [rag-evaluation-playbook.md](rag-evaluation-playbook.md). It starts from the code that already runs. It does not change that code.

The current gate asks 30 golden questions against a pull request gateway. It compares six averages with `apps/evals/baseline.json`. The job fails when any average drops by more than 0.02. The playbook needs a per-question baseline, separate retrieval and generation gates, and a pass-to-fail check.

## 1. What already runs

The golden set is the fixed question list. `apps/evals/golden` holds 30 questions. The files cover Hono, Zod, and Flask. Each repository is pinned to one commit and one index id.

`apps/evals/golden/hold` holds 30 more questions. `load_golden` reads only `golden/*.yaml`. The hold set is not scored.

Each question stores a `kind` and the ground-truth line ranges. The kinds are `identifier`, `concept`, `architecture`, `start_here`, `feature`, and `out_of_repo`. An `out_of_repo` question is unanswerable. Its ground-truth range list is empty. No question stores a reference answer. No question is marked as a canary.

`eval.yml` deploys `repotron-pr-<number>-gateway` when the pull request changes `apps/gateway`, `packages/domain`, or `packages/db`. The preview reads the staging D1 database and the staging Vectorize index. The harness asks each question with `debug=true`. The `retrieval` event returns the chunk line ranges and the chunk text.

Retrieval scoring is a program in `metrics.py`. A hit is a line-range overlap on the same path. Recall is the share of ground-truth ranges that overlap a retrieved range. Precision is the share of retrieved ranges that overlap a ground-truth range. Citation accuracy is the share of cited ranges that overlap a ground-truth range.

Refusal accuracy is the share of `out_of_repo` questions that return the fixed not-found sentence and no citations. Identifier Hit@1 is 1 when the first retrieved range overlaps the ground truth. `CONTEXT_CHUNKS` is 8, so top K is 8.

The judge is Claude Haiku 5.5, with temperature 0. DeepEval scores faithfulness and answer relevance. The judge does not store a reason, because `include_reason` is false. The golden set has no reference answer, so the harness does not score answer correctness.

`run.py` writes `report.json`. Each question row holds the id, the retrieved ranges, the answer, the cited ranges, faithfulness, and answer relevance. The gate never reads those rows. `baseline.json` holds only the six averages: recall, precision, faithfulness, answer relevance, citation accuracy, and refusal accuracy. Identifier Hit@1 is printed and stored in the R2 summary. It is not one of the six gated scores.

A manual Eval run on `develop` writes the R2 summary. The summary holds the averages, the latency, and the cost. The dashboard reads the newest summary. The pull request job does not write a per-question diff to the job comment.

`ablation.py` scores dense, BM25, hybrid, and rerank. It also groups retrieval scores by `kind`. The pull request gate does not use that slice report.

`answered_questions` stores the live question, the answer, the citations, the retrieved citations, the model ids, the token counts, and the times. The product has no user-feedback field and no review step that adds a confirmed failure to the golden set.

A pull request that changes only `apps/pipeline` or `apps/indexer` does not rebuild the staging index. The job log says that change is invisible. The eval does not re-index the three golden repositories.

## 2. Gap against the playbook

The playbook and the current gate differ in these places.

- Retrieval and generation are both scored. The gate treats all six averages with the same 0.02 drop. A faithfulness drop on one question can stay under that average drop.
- Each question is scored in `report.json`. The baseline saves averages only. An average cannot be paired with a later question row.
- The gate does not compute pass-to-fail flips. A gain on one question can cancel a loss on another question.
- No A/A test has measured judge variance. The 0.02 line was not set from that measurement.
- The pull request run is Tier 1 in size. It does not print a per-question diff. It does not fail on a canary, because no canary flag exists.
- Tier 2 does not run. The hold set is unused. No nightly job scores it. No paired bootstrap runs.
- Slice scores exist in the ablation report. The pull request gate does not fail a slice drop.
- MRR and NDCG are not computed. Identifier Hit@1 covers rank 1 for identifier questions only.
- The baseline does not store the golden-set version, the model ids, or the index commit. A model change can be compared with an old average.
- Production traces are stored. No person reviews them, and no confirmed failure is added to the golden set.

## 3. Keep these parts

Keep the preview gateway, the eval token, and the staging index for a gateway pull request. Keep the 30 questions in `golden` as the Tier 1 set. Keep line-range ground truth. Repotron cites a file and a line range, so overlap is the right hit test.

Keep refusal accuracy. It is the abstention check for `out_of_repo` questions. Keep citation accuracy. It checks that a cited range overlaps the ground truth. Keep the latency and cost fields. The playbook does not replace those measurements.

Keep the judge model id and temperature 0. Add the judge reason for a flipped question. Do not add answer correctness until each generation question has a reference answer.

## 4. Conversion order

Do the work in this order. Each step uses the current harness.

1. Save a per-question baseline.
   Write one row per question id. Store the kind, the retrieved ranges, the answer, faithfulness, answer relevance, recall, and Hit@1 where it applies. Store the golden-set hash, the answer model id, the judge model id, the embedding model id, and the three index commit shas. Refuse the comparison when any of those values differs from the baseline. Keep the six averages for the dashboard.

2. Define a pass for each question.
   A retrieval pass means every ground-truth range overlaps a retrieved range. An `out_of_repo` pass means the not-found sentence and no citations. A generation pass means faithfulness and answer relevance each stay at or above a cut. Set that cut only after the A/A test in step 4.

3. Compare the pull request with the saved rows.
   Match rows by question id. Record pass to pass, fail to pass, pass to fail, and fail to fail. Print each pass-to-fail row in the job log. Include the question, the retrieved ranges, the answer, and the judge reason. A fail-to-fail row does not fail the job.

4. Run the A/A test before the new fail line.
   Run the same `develop` commit 5 to 10 times against staging. Record the spread of each average and how often each question flips. A retrieval flip on an unchanged index means retrieval is not stable. Fix that before a tight retrieval gate. Set the generation fail line above the measured judge variance.

5. Change the gate.
   A retrieval pass-to-fail fails the job. Mark every `out_of_repo` question as a canary. Mark a question added from a confirmed bug as a canary. A canary pass-to-fail fails the job. A single generation flip is a warning. Fail generation when the net pass-to-fail count is larger than the A/A flip count. Keep the six averages in the report. Do not use the average as the only gate.

6. Score each slice on the pull request.
   Use the existing kinds as slices. Report recall, precision, Hit@1, faithfulness, and refusal accuracy for each kind. A slice drop is visible even when the golden-set average holds. The ablation report already groups retrieval by kind. Reuse that grouping in the pull request report.

7. Add Tier 2 after the flip gate works.
   Score `golden/hold` after a merge to `develop`, or on a nightly schedule. That run uses 60 questions. On that run, compute a paired bootstrap on the per-question differences. Fail the nightly check only when the confidence interval sits fully below zero and the drop is larger than the measured noise. Add more labeled questions only after this 60-question run is in use.

8. Close the production loop.
   Read `answered_questions` for review. A person confirms a bad answer. Add one sanitized question to the golden set, with the ground-truth line ranges. Mark that question as a canary. Do not add a live question by itself. It has no ground-truth ranges.

9. Score an index change on a separate path.
   A pipeline or indexer pull request must rebuild a fixture index before the questions run. Until that path exists, those pull requests stay unscored. The current job already prints that limit. Do not treat a green gateway eval as a score for chunking or embedding.

## 5. What a finished conversion contains

The pull request job still asks the Tier 1 questions against the preview gateway. The baseline is one row per question, plus the version fields. The job fails on a retrieval flip and on a canary flip. The log shows each flipped question and the judge reason. The dashboard can keep the averages.

The nightly job scores the hold set and writes the paired comparison. A confirmed production failure becomes a new golden question. An indexer change is scored only after the fixture index is rebuilt.

A passing check means the new code did not break a known golden question. It does not prove that every live question is answered well.

## 6. Stages and who does the work

Each stage names the owner. The agent writes the code and the tests. A person runs staging work, accepts a fail line, and labels a real failure. Do not start the next stage until the current stage is done.

A code or golden-set change needs a pull request into `develop`. A staging run, a fail-line decision, and a GitHub setting do not.

### Stage 1. Per-question baseline and flip report

Owner: the agent.

- Save one baseline row per question id, with the version fields.
- Define a retrieval pass and an `out_of_repo` pass.
- Compare the pull request rows with the baseline rows.
- Print each pass-to-fail row, with the question, the retrieved ranges, the answer, and the judge reason.
- Keep the current 0.02 average gate until Stage 3. The new report can run beside it.

A person reviews the pull request. A harness change runs the 30 questions against staging. A docs-only change does not.

Pull request: yes. The baseline format, the pass rules, and the flip report are code changes.

### Stage 2. A/A measurement

Owner: a person, then the agent.

- The agent adds a command that scores the same `develop` commit more than once and records the spread.
- A person runs that command on staging 5 to 10 times, or approves the run. The run calls the gateway and the judge. The run writes answer rows.
- The agent computes the minimum, the maximum, the standard deviation, and the flip count for each question.
- A retrieval flip on an unchanged index stops the stage. Fix retrieval before Stage 3.

Pull request: yes, for the A/A command. The 5 to 10 staging runs are not a pull request.

### Stage 3. Accept the fail line and switch the gate

Owner: a person, then the agent.

- A person reads the A/A result and accepts the generation cut and the flip fail line.
- The agent changes the gate. A retrieval pass-to-fail fails the job. A canary pass-to-fail fails the job. A single generation flip is a warning. A net generation loss above the accepted line fails the job.
- Mark every `out_of_repo` question as a canary.
- A person turns on the required Eval check after the new gate is green once.

Pull request: yes, for the new gate and the canary marks. Accepting the fail line is not a pull request. Turning on the required check is a GitHub setting, not a pull request.

### Stage 4. Slice scores

Owner: the agent.

- Report recall, precision, Hit@1, faithfulness, and refusal accuracy for each `kind`.
- Reuse the `byKind` grouping from the ablation report.
- A person reads the slice report on the next pull request.

Pull request: yes. The slice report is a code change.

### Stage 5. Tier 2 nightly run

Owner: the agent, then a person.

- Load `golden/hold` and score all 60 questions after a merge, or on a nightly schedule.
- Compute the paired bootstrap on the per-question differences.
- A person enables the nightly workflow and reads the first nightly report.
- Add more labeled questions only after this 60-question run is in use. Labeling those questions is human work.

Pull request: yes, for the hold-set loader, the nightly workflow, and the paired bootstrap. Enabling the workflow after the merge is not a pull request. Each later batch of labeled questions needs its own pull request.

### Stage 6. Production feedback loop

Owner: a person, then the agent.

- The agent can list rows from `answered_questions` for review.
- A person confirms that an answer is wrong.
- A person writes the ground-truth line ranges for that question.
- The agent adds the sanitized question to the golden set and marks it as a canary.
- Do not add a live question until the person has labeled it.

Pull request: yes, for each confirmed failure that joins the golden set. The review itself is not a pull request.

### Stage 7. Indexer and pipeline scoring

Owner: a person, then the agent.

- A person decides whether an indexer pull request must rebuild a fixture index in CI.
- If the answer is yes, the agent adds that re-index path and scores the golden questions after it.
- If the answer is no, those pull requests stay unscored. The job log keeps the current limit.

Pull request: yes, only if the decision is to rebuild a fixture index in CI. The decision itself is not a pull request.
