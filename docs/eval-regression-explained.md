# Why we score each question

This note explains the eval gate in plain language. You can read it aloud to someone else.

## The class of 30 students

Think of our 30 fixed questions as a class of 30 students. The class average is 90. One student who passed last time now fails. A second student who failed last time now passes. The average stays 90.

A teacher who reads only the average thinks the class did not change. A teacher who reads each name sees one new failure. Our gate is the first teacher. We need the second teacher.

## What we do today

A golden set is the fixed list of 30 questions. Each question has the correct lines marked. On a pull request we ask those questions. We turn the results into six averages. A baseline is the saved averages from the last accepted run.

The job fails when any average drops by more than 0.02 from that baseline. One question is about one thirtieth of an average. A question can go from a good answer to a bad answer. The average can still look fine. A gain on a second question can cancel the loss.

We already store a row for each question in the run report. The gate never reads those rows. The saved baseline keeps only the six averages.

## Two checks

The product does two jobs. You check them apart.

Retrieval finds the lines that hold the answer. This check is stable. The same question on the same index returns the same lines. A missed line is a real break. That break must fail the pull request.

Generation writes the answer from those lines. A judge is a second model that scores the answer. Noise is a score change when the code did not change. The judge has noise. One small score change is not a break. We must measure that noise before a wording change fails the pull request.

We already compute both checks. We then mix them into the six averages. We use one rule for both. That mix is the gap.

## How a question moves

We run the same questions on the last good version and on the pull request. Then we label each question.

- Pass, then pass. The question stayed good. Do nothing.
- Fail, then pass. The pull request fixed that question. Show the question in the job log.
- Pass, then fail. This move is a regression. Show the question, the lines we found, the answer, and the judge reason. A retrieval regression fails the job.
- Fail, then fail. This bug already existed. Do not fail the job for it.

A flip is a pass that becomes a fail, or a fail that becomes a pass. The job log must list every flip.

A canary is a question that must not break. An outside question is a canary. An outside question has no answer in the repository. The correct answer says that the lines are not there. A canary that goes from pass to fail always fails the job. A case that we added from a real bug is also a canary.

## Measure the noise first

Do not pick the fail limit from a guess. Run the same accepted commit 5 to 10 times. Count how often a question flips when nothing changed. Record the spread of each average.

Set the generation limit just above that spread. Keep the retrieval limit tight. Retrieval must not flip when nothing changed. The judge already uses a fixed low temperature. Repeat the runs anyway. A low temperature cuts noise. It does not remove noise.

## Two speeds

The pull request run asks the 30 questions. That run stays fast enough for a normal review.

A second run asks the extra 30 questions in `golden/hold/`. Run it on a schedule, or after a merge. Drift is a small loss that the 30-question average hides. A set of a few hundred questions is what shows drift of 2 or 3 percent. Add that set only after the per-question gate works.

On the larger run, compare the questions in pairs. Fail the run only when the loss is larger than the measured noise.

## Learn from a real failure

The golden set misses new bugs when we never add a real failure. We already store each live question, the answer, the lines, and the times.

A person reviews a confirmed failure. We then add one cleaned question with the correct lines. We mark that question as a canary. Do not add a live question by itself. A live question has no correct lines marked.

## What stays the same

A limit of 0.20 is the bad case. That limit waits until many questions break. Keep the current attention on a single lost question. Do not switch the rule to 0.20.

This job scores the gateway. The questions read an index that is already built. A change in the parser or the embedding stays invisible until we build that index again.

## The sentence you can say

We stop grading the class average. We grade each question against the last good run. A question that used to find the right lines now misses them. That question blocks the merge. A small change in the wording score blocks the merge only when the change is larger than the measured noise.
