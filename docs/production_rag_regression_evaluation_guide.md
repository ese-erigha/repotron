# Production RAG Regression Evaluation Guide

## Context & Problem Statement
When evaluating a Retrieval-Augmented Generation (RAG) system on Pull Requests (PRs) with a small test set (such as **30 questions**), each question represents roughly **3.33%** (`1 / 30 = 0.0333`) of the aggregate score.

Using a large arbitrary drop threshold (such as `0.20`) means **6 or more out of 30 questions** must degrade simultaneously before a PR is blocked. By that point, a severe regression has already occurred, while smaller regressions (1–4 questions breaking) can pass unnoticed—or mask out when offset by improvements on other questions (`0 -> 1` canceling out `1 -> 0`).

This guide defines how to evaluate RAG regressions reliably in production CI/CD.

---

## 1. Split Retrieval Evaluation from Generation Evaluation
Evaluate retrieval and generation independently on every PR so failures are attributable and deterministic signals are not obscured by generation variance:

- **Retrieval Layer (Deterministic / Low-Variance):**
  - Check whether expected `document_id` or `chunk_id` items appear in `top_k`.
  - Track metrics such as **Recall@K**, **MRR** (Mean Reciprocal Rank), or **NDCG**.
  - Because retrieval is largely deterministic when embeddings/index are fixed, regressions here point directly to retriever, chunking, query-rewriting, filtering, or `top_k` changes.
- **Generation Layer (Model / Judge Evaluated):**
  - Measure **Faithfulness / Groundedness** (claims supported by retrieved context without hallucination) and **Answer Correctness** against reference answers.
  - Pin the judge model snapshot/version and set judge temperature to `0` (and fixed seed if supported).

---

## 2. Use Paired Question-by-Question Diffs (Not Just Aggregate Averages)
Evaluate both the baseline (`main` or cached `main` baseline) and the `PR` branch on the **exact same questions**, then compute per-question transitions (`Pass` / `Fail` or score deltas `PR_i - main_i`):

| Transition (`main -> PR`) | Meaning | Recommended CI Behavior |
| :--- | :--- | :--- |
| `Pass -> Pass` | Stable pass | No action required |
| `Fail -> Pass` | Improvement | Highlight in PR summary |
| `Pass -> Fail` | **Regression (Flip)** | Surface query, retrieved chunks, answer, and judge reason; evaluate against failure gate |
| `Fail -> Fail` | Existing known issue | Do not block PR solely for pre-existing failures; track in backlog |

### Gate Logic on a 30-Question Set
- Track `Pass -> Fail` regression counts directly rather than relying solely on aggregate delta.
- Mark high-priority queries (core paths or past production incidents) as **canary/must-pass** cases if zero regression is desired on those items.
- Print a readable per-question diff table in CI logs/PR comments showing every flipped question and why it failed.

---

## 3. Measure Baseline Noise (A/A Calibration) Before Setting Thresholds
Never guess a threshold without measuring baseline run-to-run jitter:

1. Run the eval suite **5 to 10 times** against the **same unchanged `main` commit**.
2. Measure score spread (minimum, maximum, standard deviation, and how often individual questions flip).
3. Set PR thresholds just above normal baseline noise:
   - **Retrieval metrics:** Keep thresholds tight (e.g., fail on `> 0.03` drop, i.e., 1+ question losing expected retrieval, assuming deterministic retrieval).
   - **Generation metrics:** Set thresholds above observed judge variance (e.g., fail on `> 0.06–0.07` drop, i.e., 2+ net regressions on a 30-question set, while posting warnings on single-question flips).

---

## 4. Adopt a Two-Tier Evaluation Strategy
Pair fast PR checks with deeper post-merge or scheduled evaluations:

- **Tier 1 — Fast PR Gate (e.g., 30–50 high-signal queries on every PR):**
  - Focused on core workflows, critical edge cases, and past regressions.
  - Fast enough for routine PR feedback without bottlenecking engineering velocity.
- **Tier 2 — Broad Regression Suite (e.g., 200–500+ queries on `main` merge or nightly):**
  - Provides higher statistical resolution for subtle drifts (`0.02–0.03`) across diverse phrasings, multi-hop queries, and rare cases.
  - For larger test sets, use **paired bootstrap resampling** (e.g., 1,000+ resamples of paired per-question deltas `PR_i - main_i`) to check confidence intervals before flagging statistical regression.

---

## 5. Include Negative / Unanswerable Queries & Slice Metrics
- **Unanswerable / Out-of-Scope Queries:** Include queries whose answers are **not** present in the knowledge base to verify the system abstains or states uncertainty rather than hallucinating to boost answer scores.
- **Category / Slice Tagging:** Tag every question by task type (e.g., `exact_lookup`, `synthesis`, `filtering`, `unanswerable`) so improvements in one slice do not hide regressions in another.

---

## 6. Maintain a Continuous Production Feedback Loop
Prevent the evaluation set from becoming static or overfit:

1. Log production traces (`query`, `retrieved_chunk_ids`, `reranker_scores`, `answer`, `latency`, `tokens`).
2. Triage user negative feedback, support escalations, and offline quality alerts.
3. Sanitize and convert confirmed real-world failures into permanent regression test cases in the eval suite.
4. Periodically audit false-positive PR blocks and missed regressions to refine thresholds, rubrics, and test coverage.

---

## Implementation Checklist for an Agent
- [ ] Separate retrieval metrics (`Recall@K` / `MRR` / `NDCG`) from generation metrics (`Faithfulness` / `Answer Correctness`).
- [ ] Run paired baseline (`main`) vs. candidate (`PR`) evaluations on identical questions.
- [ ] Output per-question `Pass -> Fail` diffs with query, retrieved context IDs, generated output, and evaluator rationale.
- [ ] Run A/A baseline passes (5–10x on `main`) to measure noise before locking numeric thresholds.
- [ ] Add negative/unanswerable questions and category tags to the test suite.
- [ ] Set up a fast PR tier and a larger `main`/nightly tier fed by production incidents.