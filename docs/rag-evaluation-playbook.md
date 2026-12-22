# RAG evaluation playbook

This playbook describes how a production RAG system is evaluated when new code is pushed. RAG means retrieval-augmented generation. The system retrieves text, then a model generates an answer from that text.

The goal is regression detection. A regression is a quality drop after a code, prompt, model, or index change. A pull request is scored once. The job compares that new score with a saved baseline. The baseline is a file. The job does not run the accepted system again during the pull request.

## 1. The two layers

Score retrieval and generation separately. One combined score does not show which layer broke.

Retrieval is the search layer. It embeds the question and returns the top K chunks. A chunk is one stored piece of a document. An embedding is a vector of numbers that stands for meaning. Vector search returns the chunk ids whose vectors are closest to the question vector. The application then loads the chunk text and the metadata from the document store.

Generation is the answer layer. The model reads the question and the retrieved chunks, then writes the answer.

Retrieval is mostly deterministic when the index and the embedding model stay fixed. The same question returns the same chunk ids. Generation varies more. The answer model and the judge can change a score when the code is unchanged.

## 2. The golden set

A golden set is a fixed list of evaluation questions. Each question stores the retrieval ground truth. Ground truth is the document id, chunk id, line range, or text span that a correct retrieval must return.

Tag every question with a slice. A slice is a task type, such as exact lookup, synthesis, or unanswerable. An unanswerable question has no answer in the knowledge base. The correct behavior is abstention. Abstention means the system says it does not know.

Mark a small set of questions as canaries. A canary is a must-pass question. Canaries cover core paths and past production incidents.

## 3. Score one question, then the totals

Score each question on its own. Then compute the golden-set totals from those question scores.

Question recall is the share of the ground-truth ranges of that question that retrieval found. Golden-set recall is the share of all ground-truth ranges that retrieval found. The total can stay high when one question misses, because the other questions still hit.

A retrieval result is a pass or a fail. Retrieval passes when every ground-truth range for that question is found. A judge score is a number. The faithfulness of one question can move from 0.83 to 1.0 when the code is unchanged.

## 4. Retrieval metrics

A program computes retrieval metrics. No judge is required.

- Recall@K is the share of ground-truth chunks that appear in the top K. If a question has two correct chunks and the top K holds one of them, Recall@K is 0.5.
- Precision@K is the share of the top K chunks that are in the ground truth.
- MRR means mean reciprocal rank. For one question, the reciprocal rank is 1 divided by the rank of the first correct chunk. Rank 1 scores 1. Rank 2 scores 0.5. A miss scores 0. MRR is the average of those scores.
- NDCG means normalized discounted cumulative gain. A correct chunk near the top earns more than the same chunk near the bottom. A perfect order scores 1.
- Hit@1 is 1 when the first returned chunk is correct, and 0 otherwise.

Report these metrics for the whole golden set and for each slice. A gain on one slice can hide a loss on another slice.

## 5. Generation metrics and the judge

A judge is a second model that grades the generated answer. Pin the judge model version. Set judge temperature to 0. Temperature 0 asks the judge to pick the most likely next token.

- Faithfulness checks whether each claim in the answer is supported by the retrieved chunks. The judge splits the answer into claims and votes yes or no. Faithfulness is the share of yes votes.
- Answer relevance checks whether the answer addresses the question. The score is a number from the judge.
- Answer correctness checks the answer against a stored reference answer. This check needs that reference answer.
- Abstention accuracy is the share of unanswerable questions where the system refuses.

Faithfulness and answer relevance need no stored answer. Answer correctness needs a stored reference answer.

## 6. Run the A/A report

A/A means the same system is compared with itself. An A/B test compares two different versions. An A/A test scores one unchanged version more than once.

Write the golden set first. Then run that golden set 5 to 10 times. Do not change the code, the model, or the index between those runs. Each run scores every question and each golden-set total.

The A/A report stores both views. For each question, it stores whether retrieval passed, and the judge scores. For each total, it stores the minimum, the maximum, and the standard deviation.

The range is the maximum minus the minimum. The standard deviation shows how tightly the runs cluster. The fail line uses the range. The standard deviation does not set the fail line.

## 7. Save the baseline from the A/A runs

A baseline is the saved score of the accepted version. Build `baseline.json` from the A/A runs. Do not write the baseline from one separate run before the A/A report.

The golden-set totals in the baseline are the median of the A/A runs. The median is the middle value. Do not use the minimum. The minimum is the low end of the noise.

Save one row per question from one middle A/A run. Each row holds the question id, the retrieval pass, the retrieved chunks, the answer, and the judge scores.

Also save the golden-set version, the answer model id, the judge model id, the embedding model id, and the index version. Refuse the comparison when any of those versions differs from the baseline.

Refresh the baseline after a merge. Run the A/A report again when the model, the judge, or the index changes. Do not save a pull request run as the baseline.

## 8. Set the fail line

The fail line is the largest drop the job accepts. It is not a score. Set each fail line above the A/A range for that metric.

If faithfulness moves by 0.010 when the code is unchanged, a fail line of 0.02 sits above that range. A drop of 0.010 passes. A drop larger than 0.02 fails.

When the A/A runs show no retrieval movement, any drop in golden-set recall fails. A line inside the range blocks a good change. A line far above the range lets a real regression pass.

## 9. Score a pull request

The pull request job scores only the pull request. It asks the same golden-set questions. It then reads the saved baseline. It does not run the accepted system again.

Compare each pull request question with the saved baseline row for that question id. The baseline row is the earlier A/A result. The pull request row is the new result.

- The saved row shows a retrieval pass, and the pull request row shows a retrieval fail. This is a regression. The job fails.
- The saved row shows a retrieval fail, and the pull request row shows a retrieval pass. This is an improvement. Show it in the report.
- Both rows show a retrieval fail. The miss already existed. Do not fail the job for that question alone.
- Both rows show a retrieval pass. Take no action.

The job also compares the golden-set totals with the baseline totals. It fails when a total drops by more than the fail line of that metric.

A canary fail blocks the merge. A large judge-score drop on one question prints a warning. That warning does not fail the job by itself.

Print each flipped question in the job log. Include the question, the retrieved chunks, the answer, and the judge reason.

## 10. Two tiers

Tier 1 is the pull request gate. It runs a short golden set of high-signal questions. The run must finish fast enough for review.

Tier 2 is the broad regression suite. It runs after a merge, or on a nightly schedule. The larger set can show a small drift that the short set misses. Drift is a small quality drop across many questions.

On the larger set, use a paired bootstrap. A paired bootstrap resamples the per-question differences many times and builds a confidence interval. Flag a regression only when that interval sits fully below zero and the drop is larger than the fail line.

## 11. Production feedback loop

Log production traces. A trace holds the query, the retrieved chunk ids, the answer, the latency, and the token counts.

When a person confirms a failure, add that question to the golden set with its ground truth. Mark it as a canary when the same failure must not return. Do not add a raw production question by itself. It has no ground truth until a person labels it.

## 12. What a passing check means

A passing check means the new code did not reintroduce a known failure on the golden set. It does not prove that every production question is answered well.

## 13. Worked example with 5 questions

This example scores each question first. The golden-set score is the aggregate of those 5 scores. Top K is 3.

- Question 1 finds its 1 ground-truth chunk at rank 1. Question recall is 1. Faithfulness is 1.
- Question 2 has 2 ground-truth chunks and finds 1, at rank 2. Question recall is 0.5. Faithfulness is 0.75.
- Question 3 misses its 1 ground-truth chunk. Question recall is 0. Faithfulness is 0.
- Question 4 is unanswerable. The system says it does not know. Abstention is 1.
- Question 5 finds its 1 ground-truth chunk at rank 3. Question recall is 1. Faithfulness is 1.

The 4 answerable questions have 5 ground-truth chunks. Retrieval found 3 of them. Golden-set recall is 3 / 5 = 0.6. Golden-set faithfulness is (1 + 0.75 + 0 + 1) / 4, about 0.69.

Retrieval passes for questions 1 and 5. Retrieval fails for questions 2 and 3. A later pull request compares each of these rows with the saved baseline row for the same question id.
