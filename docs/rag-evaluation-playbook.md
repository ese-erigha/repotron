# RAG evaluation playbook

This playbook describes how a production RAG system is evaluated when new code is pushed. RAG means retrieval-augmented generation. The system retrieves text, then a model generates an answer from that text.

The goal of evaluation is regression detection. A regression is a drop in quality after a code, prompt, model, or index change. The check compares the new system with a saved baseline. A baseline is the per-question result of the last accepted version.

## 1. The two layers

A RAG pipeline has two layers. Evaluate them separately. A single end-to-end score does not show which layer broke.

Retrieval is the search layer. It embeds the question and returns the top K chunks. A chunk is one stored piece of a document. An embedding is a vector of numbers that stands for meaning. Vector search returns the chunk ids whose vectors are closest to the question vector. The application then loads the chunk text and metadata, such as the file path and the line range, from the document store.

Generation is the answer layer. The model reads the question and the retrieved chunks, then writes the answer.

Retrieval is mostly deterministic when the index and the embedding model are fixed. The same question returns the same chunk ids. A retrieval drop points at chunking, the embedding model, query rewriting, filters, or the value of K.

Generation varies more. The answer model and the judge can change a score even when the code is unchanged. Judge variance is that run-to-run movement.

## 2. The golden set

A golden set is a fixed list of evaluation questions. Each question stores the ground truth for retrieval. Ground truth is the set of document ids, chunk ids, or line ranges that a correct retrieval must return.

A generation question also stores a reference answer when the team scores answer correctness. Faithfulness does not need a reference answer. It compares the generated answer with the retrieved chunk text.

Tag every question with a slice. A slice is a task type, such as exact lookup, synthesis, filtering, or unanswerable. An unanswerable question has no answer in the knowledge base. The correct behavior is abstention. Abstention means the system says it does not know.

Mark a small set of questions as canaries. A canary is a must-pass question. Canaries cover core paths and past production incidents. A canary that passes on the baseline and fails on the new code blocks the merge.

## 3. Score each question, then the golden set

Score each question on its own. Each question gets a retrieval score and a generation score. The retrieval score records whether the ground-truth chunks are in the top K, and at what rank. The generation score records faithfulness, answer relevance, and answer correctness for that answer.

The golden-set score is the aggregate of the per-question scores. Recall@K for the set is the share of ground-truth chunks found across the set. Faithfulness for the set is the mean of the per-question faithfulness scores.

The regression check uses both. The aggregate shows the overall movement. The per-question rows show which question flipped from pass to fail. An aggregate alone can hide that flip when another question improves.

## 4. Retrieval metrics

A program computes retrieval metrics. No judge is required. The metrics use the ranked list of returned chunk ids and the ground-truth ids.

- Recall@K is the share of ground-truth chunks that appear in the top K. If a question has two correct chunks and the top K holds one of them, Recall@K is 0.5. Recall matters because generation cannot use a fact that retrieval missed.
- Precision@K is the share of the top K chunks that are in the ground truth. Precision matters after a reranker, because the model then reads a shorter list.
- MRR means mean reciprocal rank. For one question, the reciprocal rank is 1 divided by the rank of the first correct chunk. Rank 1 scores 1. Rank 2 scores 0.5. A miss scores 0. MRR is the average of those scores across questions.
- NDCG means normalized discounted cumulative gain. A correct chunk near the top earns more than the same chunk near the bottom. The discount is usually 1 / log2(rank + 1). NDCG divides that score by the score of the perfect order. A perfect order scores 1.
- Hit@1 is 1 when the first returned chunk is correct, and 0 otherwise. Hit@1 is a simpler rank check than MRR.

Report these metrics for the whole golden set and for each slice. A gain on one slice can hide a loss on another slice.

## 5. Generation metrics and the judge

A judge is a second model that grades the generated answer. Pin the judge model version. Set judge temperature to 0. Temperature 0 asks the judge to pick the most likely next token. The score can still move between runs, so the team measures that movement before it sets a fail line.

- Faithfulness, also called groundedness, checks whether each claim in the answer is supported by the retrieved chunks. The judge splits the answer into claims. For each claim, the judge returns a yes or a no against the chunk text. Faithfulness is the share of claims that receive a yes. This check does not compare embeddings, and it does not need a stored reference answer.
- Answer relevance checks whether the answer addresses the question. One common method asks the judge to write questions that the answer can reply to. The score is the embedding similarity between those questions and the real question. A high score means the answer stays on the question.
- Answer correctness checks whether the answer matches the reference answer. The judge compares claims in the generated answer with claims in the reference answer. A claim in both is a hit. A claim only in the generated answer is an extra fact. A claim only in the reference answer is a missing fact. Some systems also add embedding similarity between the two answers.
- Abstention accuracy is the share of unanswerable questions where the system refuses. A system that invents an answer can raise other scores and still fail this check.

Faithfulness and answer relevance are reference-free. They do not need a stored answer. Answer correctness is reference-based. It needs a stored reference answer.

## 6. Save the baseline

Run the golden set on the accepted version. Save one row per question. Each row holds the question id, the slice, the retrieved chunk ids, the generated answer, the retrieval metrics, the judge scores, and the judge reason.

Also save the golden-set version, the answer model id, the judge model id, the embedding model id, and the index version. Refuse the comparison when any of those versions differs from the baseline. An average alone cannot be paired with a later run.

Refresh the baseline after a merge, on the accepted version. Do not save a pull request run as the baseline. Two open pull requests both compare with the same accepted baseline.

A saved baseline is enough when the model ids and the index version still match. Re-run the accepted version in the same job only when the saved baseline is stale. A baseline is stale when the model, the judge, or the index changed after the save.

## 7. Measure noise before the fail line

An A/A test runs the same unchanged accepted version 5 to 10 times. Record the minimum, the maximum, the standard deviation, and how often each question flips between pass and fail.

Set the pull request fail line just above that measured noise. A line inside the noise blocks good changes. A line far above the noise lets a real regression pass.

Retrieval fail lines stay tight, because retrieval is mostly deterministic. Generation fail lines sit above the measured judge variance. A single generation flip is a warning. A net loss larger than the measured noise is a failure.

## 8. Evaluate a pull request

Deploy the pull request code, or run it in the evaluation job. Ask the same golden-set questions. Score retrieval and generation separately. Compare each question with the saved baseline row for that question id.

The comparison has four transitions.

- Pass to pass. The question stayed good. Take no action.
- Fail to pass. The pull request improved that question. Show it in the report.
- Pass to fail. This transition is a regression flip. Show the question, the retrieved chunk ids, the answer, and the judge reason. Apply the failure gate.
- Fail to fail. The bug already existed. Do not block the pull request for this transition alone. Track it in the backlog.

Gate on the pass-to-fail count, not only on the average. An average can stay flat when one question improves and another question breaks. A canary pass-to-fail blocks the merge.

Print a per-question diff in the job log and in the pull request comment. The diff lists every flipped question and the reason it failed.

## 9. Two tiers

Tier 1 is the pull request gate. It runs a short golden set of high-signal questions. Those questions cover core paths, edge cases, and past regressions. The run must finish fast enough for review.

Tier 2 is the broad regression suite. It runs after a merge, or on a nightly schedule. The larger set has higher statistical resolution. It can show a small drift that the short set misses. Drift is a small quality drop across many questions.

On the larger set, use a paired bootstrap. A paired bootstrap resamples the per-question differences many times and builds a confidence interval. Flag a statistical regression only when that interval sits fully below zero and the drop is larger than the measured noise.

## 10. Production feedback loop

Log production traces. A trace holds the query, the retrieved chunk ids, the reranker scores, the answer, the latency, and the token counts.

Review negative user feedback, support reports, and quality alerts. When a person confirms a failure, sanitize the question and add it to the golden set with its ground truth. Mark that question as a canary when the same failure must not return.

Do not add a raw production question by itself. A production question has no ground truth until a person labels it.

On a schedule, review false-positive blocks and missed regressions. Adjust the fail lines, the judge rubric, and the slice coverage from that review. A rubric is the written rule the judge uses to grade an answer.

## 11. What a passing check means

A passing check means the new code did not reintroduce a known failure on the golden set. It does not prove that every production question is answered well. Production monitoring finds new failure modes. The feedback loop turns a confirmed failure into the next golden-set question.

## 12. Worked example with 5 questions

This example scores each question first. The golden-set score is the aggregate of those 5 scores. Top K is 3. Retrieval uses Recall@3 and MRR.

Recall@K is the number of ground-truth chunks found in the top K, divided by the number of ground-truth chunks for that question. A ground-truth chunk is a chunk the question must retrieve.

Reciprocal rank is 1 divided by the rank of the first correct chunk. Rank 1 scores 1. Rank 2 scores 0.5. Rank 3 scores about 0.33. A miss scores 0. MRR is the average of those reciprocal ranks across the questions.

Faithfulness is the number of answer claims the judge supports with the retrieved chunks, divided by the number of claims in the answer. The judge splits the answer into claims and votes yes or no on each claim.

Abstention accuracy is the number of unanswerable questions where the system refused, divided by the number of unanswerable questions. An unanswerable question has no answer in the knowledge base.

- Question 1 asks where the cancel policy is. The ground truth is 1 chunk. Retrieval returns that chunk at rank 1. Recall@3 is 1 / 1 = 1. The reciprocal rank is 1 / 1 = 1. The answer has 2 claims, and the judge supports both. Faithfulness is 2 / 2 = 1.
- Question 2 asks how refunds and shipping work. The ground truth is 2 chunks. Retrieval returns 1 of them, at rank 2. Recall@3 is 1 / 2 = 0.5. The reciprocal rank is 1 / 2 = 0.5. The answer has 4 claims, and the judge supports 3. Faithfulness is 3 / 4 = 0.75.
- Question 3 asks the warranty length. The ground truth is 1 chunk. Retrieval misses it in the top 3. Recall@3 is 0. The reciprocal rank is 0. The answer has 2 claims, and the judge supports none. Faithfulness is 0.
- Question 4 asks for the employee vacation policy. That answer is not in the knowledge base, so the question is unanswerable. Retrieval Recall@3 does not apply. The system says it does not know. Abstention is 1.
- Question 5 asks where to start. The ground truth is 1 chunk. Retrieval returns that chunk at rank 3. Recall@3 is 1 / 1 = 1. The reciprocal rank is 1 / 3, about 0.33. Faithfulness is 1.

The golden-set retrieval score uses the 4 answerable questions. Those questions have 5 ground-truth chunks, and retrieval found 3 of them. Recall@3 for the set is 3 / 5 = 0.6. MRR is the average of the 4 reciprocal ranks. The sum is 1 + 0.5 + 0 + 0.33. Divided by 4, MRR is about 0.46.

The golden-set generation score is the mean of the per-question scores. Faithfulness is (1 + 0.75 + 0 + 1) / 4, about 0.69. Abstention accuracy is 1 / 1 = 1, from the one unanswerable question.

A pass rule can sit on top of those numbers. Retrieval passes when Recall@3 is 1. Questions 1 and 5 pass. Questions 2 and 3 fail. Generation passes when faithfulness is at least 0.8. Questions 1 and 5 pass. Questions 2 and 3 fail. The regression check then compares each of these 5 rows with the same question on the baseline.
