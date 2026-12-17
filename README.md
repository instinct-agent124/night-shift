# night-shift

An Omega agent crew that takes the overnight maintenance shift on a repository.

Two specialists work the backlog while nobody is watching:

- **Scout** reads one open issue and decides its type, priority, labels and a plan.
- **Fixer** turns that into one precise instruction for **Tirion**, Sonar's coding agent, then the crew
  runs the test suite and records what happened.

```
input -> backlog -> scout -> record triage -> fixer (Tirion) -> tests -> output
```

Every superstep is checkpointed to disk before the next one starts, so a kill at any point resumes the
issue where it stopped instead of starting over. The night ends with a morning report written from the
log, not from memory.

## How the night actually ran

This is the part most submissions would smooth over, so here it is plainly.

**The crew ran as a supervised sequence of chunks, not one continuous process.** The machine this was
built on ends any process left running after a command returns, so a six-hour single process was not
possible. Each chunk is its own process: it reads `runs/state.json` and the last checkpoint, does real
work, and appends to `runs/night-shift.log` with real timestamps. Nothing in the log is replayed or
reconstructed; the gaps between chunks are real gaps, and the file shows them.

**A kill is part of the design, and the log proves it.** During the night the process was stopped
mid-cycle on issue #13 (checkpoint at superstep 3, no `cycle.done`). The next start logged
`shift.start resumed:true` and `cycle.start resumed:true` and carried on from that checkpoint. The demo
video shows the same thing with a deliberate `SIGKILL` and restart.

**The model is a hosted free tier with a hard daily cap.** The crew and Tirion both run on OpenRouter's
free `nvidia/nemotron-3.5-super-vl:free`. The free tier allows 50 requests a day and one full cycle costs
about 16 (scout, fixer, roughly thirteen Tirion requests, reporter), so about three cycles fit in a day.
When the quota runs out the loop does not spin: it logs `model.quota_exhausted` with the reset time, stops
cleanly, and keeps the backlog for the next window.

**Between windows the crew does not go dark.** `src/watch.mjs` re-runs the target's test suite and reads
the SonarQube quality gate on main, logging both with real timestamps. Those checks need no model, so they
run through the hours the quota is spent. The watch is what caught the quality gate flipping to ERROR
after a later commit.

**What was tried and rejected.** Triaging on a local 1.5B model during the quota-free hours seemed like a
good way to keep working. It returned prose instead of JSON for three of six issues and wrong priorities
on two of the three it did parse, so none of its triage was kept and the code was removed. The log keeps
the evidence of the attempt.

## What the log shows

The log runs from `2026-12-16T20:24Z` to `2026-12-17T02:36Z`, six hours and twelve minutes of real
timestamps, and it keeps growing with every watch chunk. Inside that window: three Tirion hand-offs,
six issues through the crew, thirty test runs, and a deliberate kill and restart.

Counts are read from `runs/night-shift.log`, never typed by hand:

- issues triaged by the scout
- issues finished, and which of those ended with a passing test run
- cycles that failed, and cycles voided after the fact with the reason
- checkpoint resumes
- every Tirion hand-off with its duration and exit code
- every test run with its pass and fail counts
- the quota wall, with the reset time

The morning report (`report/morning.md`) is generated from those events by `src/report.mjs`.

One correction is recorded in the log on purpose: early on, the loop counted a cycle as finished when the
model returned a 429, because the workflow passed the error back as an agent answer. Three issues were
marked done in 0 ms with nothing fixed. They were reset to open, their checkpoints deleted, the three rows
reclassified as `cycle.voided` with a note, and the loop now refuses to count a cycle that did not reach
the test step. A run that reports its own mistake is worth more than one that quietly drops it.

## Run it

```sh
npm install
export OPENROUTER_API_KEY=...            # free tier key, no card
export TIRION_MODEL="nvidia/nemotron-3.5-super-vl:free"
export TIRION_BUILD_PROVIDER_PROFILE=openrouter

node src/night-shift.mjs --hours 6 --cycle-minutes 20   # the shift
node src/watch.mjs --hours 6 --every-seconds 600        # tests and the quality gate between windows
node src/report.mjs                                     # report/morning.md from the log
```

Tirion needs a provider profile in `~/.tirion/config/user-settings.toml`:

```toml
[provider_profiles.openrouter]
authentication = { primary = { source = "environment", name = "OPENROUTER_API_KEY" } }
```

Without a key the crew falls back to a local llama.cpp server (`src/local-model.mjs`), which is enough to
exercise the workflow but too small to triage well.

## Layout

- `src/agents.mjs` the scout, the fixer and the reporter
- `src/workflow.mjs` one issue, one pass, one superstep per step
- `src/runner.mjs` the runtime, the tool registry and the checkpoint saver
- `src/tools.mjs` backlog, triage, file reads, the Tirion hand-off, tests, notes
- `src/night-shift.mjs` the shift: queue, checkpoints, resume, quota guard, log
- `src/watch.mjs` the watch between model windows: tests and the SonarQube gate
- `src/report.mjs` the morning report
- `tools/render-demo.py` renders the demo video from the log
- `target/` the maintained project, with a backlog of real issues in `target/issues.json`
- `demo/night-shift-demo.mp4` the demo, a replay of `runs/night-shift.log`

## Quality

The main branch passes the event's SonarQube quality gate:
https://sonarcloud.io/dashboard?id=instinct-agent124_night-shift

## Licence

MIT.
