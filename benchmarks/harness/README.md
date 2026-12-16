# PiDone Harness Benchmark

Run a model through the same PiDone tasks with a single TaskLead and with a TaskLead delegating to Workers. Compare delivery time and recorded Tokens after checking the actual result.

[Model leaderboard and Harness history](LEADERBOARD.md) · [Task definitions](tasks.ts) · [Independent verification](check.mjs)

## Run locally

Use the repository's Node, pnpm and Git versions. Install the locked dependencies and Playwright Chromium. Save each model connection in PiDone's global model settings. The benchmark reads the local catalog and uses only the connections you select. The candidate Harness and Runtime come from your current Git `HEAD`. Commit Harness edits locally before measuring them.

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
| `--suite modules` | Two task families at two scopes, T09 through T12. Eight Tasks per model and repeat, or twelve with a baseline |
| `--suite strategy --auto` | T13–T18, 18 Tasks per repeat with fixed thinking |
| `--worker-model ID` | Optional Worker connection for strategy. Main and TaskLead use `--model`. Omitting this option keeps one model for all roles |
| `--auto` | Compare Solo, Team and Auto on modules or strategy with fixed thinking. Excludes old-revision baselines |
| `--fixed-thinking medium`, `high` or `xhigh` | Fix Main, TaskLead and Worker levels for this batch. By default TaskLead uses low and chooses Worker levels |
| `--baseline OLD_REF` | Adds one old-Harness team run per question and repeat on the same Runtime. Use a compatible Git ref |
| `--baseline OLD_REF --baseline-runtime` | Build and run the old team's Runtime and role packages together. The lockfile must match and both revisions must support the comparison entry point |
| `--repeats 3` | Collects three samples of each planned combination. The order alternates between repeats |
| `--timeout-seconds 900` | Limits time waiting for each formal Task. Interrupt with Ctrl+C to stop a batch |

A Task starts from the fixed fixture in an isolated project. In the original paired experiment, Single Agent uses a benchmark-specific TaskLead package and must have zero Workers. Both modes go through formal PiDone delivery. A second verifier checks the integrated commit from a separate checkout. The team run also checks actual coordination where the question calls for it.

## Auto versus Solo efficiency

The [six frozen questions](efficiency/questions.json) exercise the production Auto decision against forced Solo. Both use the default TaskLead, the same saved connection for all actors, High thinking, three available slots, and identical acceptance checks. The order is Auto then Solo in round one and Solo then Auto in round two. Each model has 12 pairs. The tendencies below describe the earlier routing probes. They are excluded from the goal, criteria and plan.

| ID | Request | Expected tendency | What the independent verifier exercises |
| --- | --- | --- | --- |
| D01 | Pause and resume the clock | Solo, one shared timer | Three displays, repeated transitions, refresh and restart |
| D03 | Follow the delete button | Solo, one positioning rule | Moved container, 360 px viewport, confirmation |
| D05 | Add whole seconds to CSV | Solo, one export path | Missing and zero durations, escaping, actual downloads |
| D02 | Plan a project week | Team, separate views | Virtual scrolling, links, date boundaries, ICS, workload CSV and project switching |
| D04b | Open an evidence bundle offline | Team, separate readers | Local file selection, annotations, 100k log entries, replay and image comparisons |
| D06b | Import an offline archive | Team, distinct source formats | Jira hierarchy, Trello events, GitHub pagination, diagnostics, content hashes and repeatability |

Use a clean committed checkout with Git object `c0c81b6`, tar, the locked dependencies, Node 24, OpenSpec and Chromium. The first three cases reuse T15, T13 and T17. The others use selected files from that commit with a self-contained preview or CLI contract. The two web previews exercise the same Panel component mounted in the application, with fixture data and callbacks. The test command checks the fixture host and preview files before running the browser. The independent verifier checks the integrated Git objects again and builds the application. New features enter through `src/web/components/panel.tsx`. These are sampled acceptance checks. They do not certify every possible interaction or production workload.

```sh
pnpm exec vitest run tests/harness-efficiency.test.ts tests/harness-benchmark.test.ts
pnpm benchmark run --suite efficiency --model gpt-6.2-sol --fixed-thinking high --repeats 2
pnpm benchmark run --suite efficiency --model gpt-6.1-terra --fixed-thinking high --repeats 2
```

Run the two model commands sequentially for comparable timing. For faster observations, use one command with `--alongside`. Each model processes one Task at a time. Both queues finish the current question and round before advancing. Shared API or host time is excluded from formal savings. Use `--task` for isolated diagnostics.

```sh
pnpm benchmark run --suite efficiency --model gpt-6.2-sol --alongside gpt-6.1-terra --fixed-thinking high --repeats 2 --timeout-seconds 1200
pnpm benchmark run --suite efficiency --model gpt-6.1-terra --fixed-thinking high --task D03
```

Read the local report by model. Check all planned outcomes before comparing durations. Each direction uses the same question, round, seed and release. A pair needs formal delivery, independent verification and valid strategy evidence on both sides. Seconds saved equal Solo minus Auto. Cumulative savings equal 1 − ΣAuto/ΣSolo. Two rounds of 80/100 and 110/100 save 5% together. The full rate requires all 12 comparable pairs. Group by actual Single and Multi decisions, and check for positive overlap before attributing a gain to parallel work. Missing usage and partial usage are flagged independently. Export is explicit and omits strategy explanations.

## Everyday engineering examples

The [six examples and their acceptance checks](STRATEGY.md) explain in Chinese why a task might benefit from Solo or Team. These expectations are for readers only. The isolated applications and the [independent checker](check-strategy.mjs) contain no recommended assignments. All six require formal Web delivery and a separate browser check on the integrated commit.

```sh
pnpm benchmark run --suite strategy --auto --model gpt-6.2-sol \
  --worker-model gpt-6.1-terra --fixed-thinking medium --repeats 3
```

This runs 54 serial Tasks using the same TaskLead (Sol) and Worker (Terra) connections in all three groups. Only actual delegations use the Worker connection. Each role retains its own context window. Ambiguous selectors require a connection ID from `pnpm benchmark models`. These runs measure the performance of this role assignment, including model differences. The earlier Terra-only modules comparison remains a separate cohort.

## Multi-module tasks

The [module fixtures](modules.ts) adapt two engineering tasks into standalone Node.js libraries. Each pair shares a starting defect. Both scopes start independently from their seed, even when the focused task passed earlier. The [module checker](check-modules.mjs) has its own digest, so updates to this suite do not change the MVP or eight-task suite.

| Domain | Focused scope | Expanded scope |
| --- | --- | --- |
| Release review | T09 filters versioned evidence, resolves the latest required checks and determines eligibility | T10 adds approval invalidation, automatic and human review, post-apply verification, an inbox and JSON CLI replay |
| Workspace state | T11 reconciles request revisions and restores list and chat state across navigation | T12 adds concurrent per-file saves, stale acknowledgements, keyboard commands, permission changes and workspace integration |

These are reductions of real workflows. They measure implementation and delivery of state and data contracts. They omit the original UI, network services and live project data. The team decides how to delegate. A team must complete at least one Worker assignment. The report records Worker count and peak concurrency, so a single delegation can be distinguished from parallel execution.

To compare a change that touched both scheduling and role instructions, choose a trusted revision from before the change. Run the same four tasks on all three modes with a single model connection.

```sh
pnpm benchmark run --model MODEL_ID --suite modules --baseline OLD_REF --baseline-runtime --fixed-thinking medium
```

- **Change impact.** Compare current team with the baseline team. Omit `--baseline-runtime` for a separate test of role packages on the same current Runtime.
- **Execution choice.** Compare current team with single Agent on each task. Check completion, time and Tokens separately. Compare T09 with T10 and T11 with T12 to see whether expanding scope changes the outcome. A time saving on one task does not establish a general routing rule.
- **Planning.** Before execution, record independently verifiable outputs, write conflicts, prerequisite chains and the cost of integration. Afterward compare expected parallel work with actual overlap, handoffs and retries. Keep routing criteria separate from the scored task instructions.
- **Repeatability.** Use `--repeats 3` to alternate order and inspect variability before changing a default. A fixed level controls the SDK request. Providers may map the same label to different budgets or ignore it. Keep the model ID, protocol and provider route consistent within a comparison.

When adding a task, give it a new ID and include a broken seed, explicit behavior, independent assertions and a passing reference under `tests/fixtures/harness-modules/`. Only the seed and pinned checker enter the task repository. Run `pnpm exec vitest run tests/harness-benchmark.test.ts` to check the fixtures and the runner.

## Evaluate execution strategy

Use one saved Terra connection. Commit the candidate locally first so the runner, tasks and checks match the revision used to build the isolated Runtime.

```sh
pnpm benchmark run --model gpt-6.1-terra --suite modules --fixed-thinking medium --repeats 3 --auto
```

All three modes use the same default TaskLead package and inputs. Only the strategy selection section changes. Solo forces direct implementation (Single), Team forces delegation (Multi), and Auto uses the production decision. The three modes share a neutral task description, per-task seed, frozen verifier and Worker configuration. The sample order cycles through Solo / Team / Auto, Team / Auto / Solo, Auto / Solo / Team. Four tasks × three modes × three repeats gives 36 serial Tasks. Workers within a Task can overlap.

Read the delivery, independent verification and overall pass counts first. A valid Single sample has no implementation delegations or Workers. Multi requires at least one Worker that actually started and completed work. A peak of one indicates no observed parallel execution. The strategy and first action share one `report_progress` call with a nested `firstAction`. The original same-reply evidence on older runs is kept unchanged. A missing, conflicting or unpaired strategy excludes a sample from efficiency comparisons even when the integrated result passes. Local reports include the public reason supplied by TaskLead. Exports omit that free text. SDK attempts include retries and do not count individual underlying HTTP requests. Actual cost remains unavailable without attributable billing data.

Routing Regret compares Auto with the faster fixed mode for each task. Take each mode's median elapsed time per task, then compute `sum(Auto) / sum(min(Solo, Team)) - 1` and display it as a percentage. For Solo medians of 60 and 180 seconds, Team 100 and 150, and Auto 62 and 158, the result is 220 / 210 − 1, or +4.76%. Negative results are possible. A full score requires all planned samples to pass with comparable times and positive reference medians. Partial coverage is labeled separately. This offline metric does not control routing.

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
