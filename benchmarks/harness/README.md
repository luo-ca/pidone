# PiDone Harness Benchmark

Run a model through the same PiDone tasks with a single TaskLead and with a TaskLead delegating to Workers. Compare delivery time and recorded Tokens after checking the actual result.

[Model leaderboard and Harness history](LEADERBOARD.md) · [Task definitions](tasks.ts) · [Independent verification](check.mjs)

## Run locally

Use the repository's Node, pnpm and Git versions. Install the locked dependencies and Playwright Chromium. Save each model connection in PiDone's global model settings. The benchmark reads the local catalog and uses only the connection you select. The candidate Harness and Runtime come from your current Git `HEAD`. Commit Harness edits locally before measuring them.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm benchmark models
pnpm benchmark run --model gpt-6.2-sol
pnpm benchmark run --model gpt-6.1-terra
pnpm benchmark run --model deepseek-v4.1-flash --label 1214
```

If a model ID appears more than once, pass the connection ID shown in the model list. `--label` records a version label supplied by you, such as `1214`. The run uses your connection's real model calls and consumes its quota.

| Option | Effect |
| --- | --- |
| Default, or `--suite mvp` | T01 tooltip, T04 independent parallel work, T05 DAG handoffs, T06 shared-file contention. Eight Tasks per model and repeat |
| `--suite full` | Adds T02 multi-file change, T03 debugging, T07 recovery and T08 queueing. Sixteen Tasks per model and repeat |
| `--baseline OLD_REF` | Adds one old-Harness team run per question and repeat on the same Runtime. Use a compatible Git ref |
| `--repeats 3` | Collects three samples of each planned combination. The order alternates between repeats |
| `--timeout-seconds 900` | Limits time waiting for each formal Task. Interrupt with Ctrl+C to stop a batch |

A Task starts from the fixed fixture in an isolated project. Single Agent uses a benchmark-specific TaskLead package and must have zero Workers. Both modes go through formal PiDone delivery. A second verifier checks the integrated commit from a separate checkout. The team run also checks actual coordination where the question calls for it.

## Read scores

The terminal prints the current task and mode and updates the elapsed time about every five seconds while the task runs. It reports the final measured time, pass count and path to `.pidone/harness-benchmark/RUN_ID/report.md`. The report shows per-task outcome, seconds, Tokens, Worker counts, peak concurrency, handoffs, thinking levels and effective context windows. Inspect the local sample directory and database when diagnosing a failure. A nonzero exit can still leave a report and completed sample records.

- **Time saved** is the primary score. PiDone counts Task time from its running state until the formal Task ends. Parallel work counts once. The independent verification after delivery determines eligibility for a score.
- **Tokens saved** is separate. Total Tokens add uncached input, cache reads, cache writes and output, across TaskLead and every Worker, including usage reported by failed attempts. These are model-reported counts. When a model response has missing or uncertain usage, the report displays the recorded subtotal as partial. Time remains comparable when the delivery checks and timing are valid.
- Both percentages use `(1 - measured / reference) × 100%`. A drop from 100 to 80 seconds scores +20%. A rise from 100,000 to 130,000 Tokens scores -30%.
- Each suite score weights its questions equally. Same-batch comparisons take the median of paired percentage changes for each question. Cross-model comparisons compare the per-question median measurements. A suite score requires every planned sample on both sides to pass and have valid data for that metric. Pass counts and individual outcomes remain visible. A single sample is marked `n=1`.
- The leaderboard groups like-for-like runs under each suite and mode, using the same Runtime, role package, environment and benchmark settings. For a fully measured suite, the leaderboard also shows the sum of each question's median seconds and Tokens. The report records the actual model ID, protocol, settings, versions and sample date. For an important decision, repeat the comparison since provider routing, latency and caches can vary.

## Publish results on GitHub

Choose a batch after reviewing its local report. On the first comparable batch, pin the reference to that batch. For example, after running Sol, replace `SOL_RUN_ID` with the ID printed in your terminal.

```sh
pnpm benchmark export --run SOL_RUN_ID --reference-run SOL_RUN_ID
pnpm benchmark export --run TERRA_RUN_ID
```

The second command uses the fixed reference when the Terra run is in the same comparison group. The reference is pinned to the run, even if your default model changes. After a Harness update, pin the reference for the new comparison group. Previously pinned groups keep their original reference. If no reference has been pinned, readers can still open the exported results.

Review `benchmarks/harness/results/` and `benchmarks/harness/LEADERBOARD.md` before committing them to GitHub. An export contains public metadata, per-run JSON and CSV and the Markdown report. Raw task data stays in the local run directory. Export does not call models, commit, or push.
