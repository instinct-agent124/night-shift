# night-shift

An Omega agent crew that takes the overnight maintenance shift on a repository.

Two specialists work the backlog while nobody is watching:

- **Scout** reads the open issues and decides the type, priority, labels and a plan for each one.
- **Fixer** hands every code change to **Tirion**, Sonar's coding agent, then runs the test suite and records what happened.

Every superstep is checkpointed to disk before the next one starts, so a kill at any point resumes the
issue where it stopped instead of starting over. Every tool call is idempotent for the same reason: a
resumed run never re-applies a patch it already made. The night ends with a morning report written from
the log, not from memory.

```
input -> backlog -> scout -> fixer (Tirion) -> tests -> output
```

## What it is honest about

The crew runs in a sandbox that ends any process left running after a command returns. A single
uninterrupted six-hour process is not possible here, so the night shift runs as a supervised sequence of
chunks: each chunk picks up the last checkpoint, does real work, and appends to `runs/night-shift.log`
with real timestamps. The log, not a claim, is the evidence: it shows the triage verdicts, the Tirion
hand-offs, the test runs, the checkpoints and the resume points.

## Run it

```sh
npm install
cp .env.example .env      # optional: set OMEGA_MODEL to use your own provider
node src/night-shift.mjs --hours 6 --cycle-minutes 20
node src/report.mjs       # writes report/morning.md from the log
```

Without a provider key the crew starts a small local OpenAI-compatible gateway (`src/local-gateway.mjs`)
in front of a keyless endpoint, so the night shift runs with nothing to leak and nothing to pay for.
Set `OMEGA_MODEL` (any `vendor:model` spec) and the vendor's key to run on your own provider instead.

## Layout

- `src/agents.mjs` the scout, the fixer and the reporter
- `src/workflow.mjs` one issue, one pass, one superstep per step
- `src/runner.mjs` the runtime, the tool registry and the checkpoint saver
- `src/tools.mjs` backlog, triage, file reads, the Tirion hand-off, tests, notes
- `src/night-shift.mjs` the shift itself: queue, checkpoints, resume, log
- `src/report.mjs` the morning report
- `target/` the maintained project, with a backlog of real issues in `target/issues.json`

## Licence

MIT.

## The model

The crew runs on a local llama.cpp server (`src/local-model.mjs` starts it, Qwen2.5-1.5B-Instruct Q4,
OpenAI-compatible on 127.0.0.1:9931): no key, no quota, no network. Tirion uses the same endpoint
through its `llamacpp` provider profile with `authentication = { primary = { source = "none" } }`.
Set `OMEGA_MODEL` to a `vendor:model` spec to run on a hosted provider instead.
