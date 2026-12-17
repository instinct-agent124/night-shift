# Changelog

## Format

Each release gets its own section, headed `## <version>`, with the newest release at the top.
Unreleased work goes under `## Unreleased` until it is cut. Under a version, use only the
subsections that apply: `Added` for new features, `Changed` for changes to existing behavior,
`Deprecated`, `Removed`, `Fixed` for bug fixes, and `Security`. Never edit a released section —
ship a new one instead. Summaries should name real behavior (checkpoints, log events, test counts)
and link to evidence such as `runs/night-shift.log` or `report/morning.md`.

## 0.3.0

### Added
- Overnight maintenance crew: Scout triages each issue (type, priority, labels, plan) and Fixer
  turns that into one instruction for Tirion, then runs the tests and records the result.
- Disk checkpointing before every superstep, with resume from the last checkpoint after a kill
  (`shift.start resumed:true`, `cycle.start resumed:true`).
- Morning report (`report/morning.md`) generated from `runs/night-shift.log` events by
  `src/report.mjs`, never typed by hand.
- Watch process (`src/watch.mjs`) that re-runs the target test suite and reads the SonarQube
  quality gate on main between model windows.
- Demo video rendered from the log (`demo/night-shift-demo.mp4`) by `tools/render-demo.py`,
  including a deliberate `SIGKILL` and restart.

### Changed
- Dropped the local 1.5B model triage experiment: it returned prose instead of JSON for three of
  six issues and wrong priorities on two of the three it parsed, so its code was removed and the
  attempt is kept as evidence in the log.
- A cycle is no longer counted as finished when the model returns a 429; the loop now refuses to
  count a cycle that did not reach the test step.

### Fixed
- Cycle mistakenly marked finished on a model 429: three issues reset to open, their checkpoints
  deleted, and the three rows reclassified as `cycle.voided` with a note.
- Model quota exhaustion now logs `model.quota_exhausted` with the reset time and stops cleanly
  instead of spinning.

Release facts: 4 of 6 issues triaged (#12 bug/p1, #13 bug/p1, #14 docs/p2, #15 bug/p2); 4
finished, 3 with a passing test run; last test run 8 passed, 0 failed; 4 cycles resumed from a
checkpoint; 1 cycle failed; 3 cycles voided after the fact. Full log: `runs/night-shift.log`
(168 events).
