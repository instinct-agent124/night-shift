/**
 * The night shift. One crew, one backlog, six hours.
 *
 * Each cycle picks the next open issue, runs the triage -> fix -> test workflow, and appends every
 * step to runs/night-shift.log. A kill at any point leaves a checkpoint on disk; the next start
 * resumes that issue at the step it was on instead of starting over.
 *
 *   node src/night-shift.mjs --hours 6 --cycle-minutes 20
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createModel } from "./model.mjs";
import { ensureLocalModel } from "./local-model.mjs";
import { RUNS, logEvent } from "./tools.mjs";
import { createRunner, readCheckpoint } from "./runner.mjs";
import { issueWorkflow } from "./workflow.mjs";
import { scoutSpec, fixerSpec } from "./agents.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const hours = Number(arg("hours", process.env.NIGHT_HOURS || 6));
const cycleMinutes = Number(arg("cycle-minutes", process.env.CYCLE_MINUTES || 20));
const backlogPath = arg("backlog", "target/issues.json");
const statePath = join(RUNS, "state.json");
const deadline = Date.now() + hours * 3600_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const writeState = (state) => {
  if (!existsSync(RUNS)) mkdirSync(RUNS, { recursive: true });
  writeFileSync(`${statePath}.tmp`, JSON.stringify(state, null, 2));
  writeFileSync(statePath, JSON.stringify(state, null, 2));
};
const readState = () => (existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : null);

async function main() {
  if (!process.env.OMEGA_MODEL && !process.env.OPENROUTER_API_KEY) {
    const local = await ensureLocalModel({ log: logEvent });
    if (local.started) logEvent("model.ready", { baseUrl: local.baseUrl });
  }
  const model = createModel();
  const backlog = JSON.parse(readFileSync(join(process.cwd(), backlogPath), "utf8"));
  const previous = readState();
  const done = new Set(previous?.completed || []);

  logEvent("shift.start", { hours, cycleMinutes, model: model.id, issues: backlog.length, resumed: Boolean(previous) });
  console.log(`night shift: ${backlog.length} issues, ${hours}h, model ${model.id}`);

  const queue = backlog.filter((i) => !done.has(i.number));
  let quotaHit = false;
  let index = 0;

  while (Date.now() < deadline && index < queue.length) {
    const issue = queue[index];
    const checkpoint = readCheckpoint(issue.number);
    const workflow = issueWorkflow(model, { scout: scoutSpec(model), fixer: fixerSpec(model) });
    const runner = createRunner(model, issue.number);
    const input = {
      issueNumber: issue.number,
      issueTitle: issue.title,
      issueBody: issue.body,
      backlog: backlogPath
    };

    writeState({ issue: issue.number, index, startedAt: new Date().toISOString(), completed: [...done] });
    logEvent("cycle.start", { issue: issue.number, title: issue.title, resumed: Boolean(checkpoint) });
    const started = Date.now();
    try {
      const result = checkpoint?.checkpoint
        ? await runner.resume(workflow, { input }, { checkpoint: checkpoint.checkpoint })
        : await runner.run(workflow, { input });
      const raw = typeof result?.output === "string" ? result.output : JSON.stringify(result?.output ?? "");
      // A cycle only counts when the workflow reached the test step. An agent failure surfaces here as
      // the node's content, so an issue is never marked finished on the strength of an error message.
      let final = null;
      try { final = JSON.parse(raw); } catch { final = null; }
      if (!final || typeof final.ok !== "boolean") {
        throw new Error(final?.error ? String(final.error) : `the workflow ended without a test result: ${raw.slice(0, 300)}`);
      }
      done.add(issue.number);
      logEvent("cycle.done", { issue: issue.number, ms: Date.now() - started, tests: { ok: final.ok, passed: final.passed, failed: final.failed }, answer: raw.slice(0, 400) });
      writeState({ issue: issue.number, index, completed: [...done], lastFinishedAt: new Date().toISOString() });
      console.log(`#${issue.number} done in ${Math.round((Date.now() - started) / 1000)}s`);
    } catch (error) {
      const message = String(error?.message || error);
      logEvent("cycle.error", { issue: issue.number, error: message.slice(0, 500) });
      console.error(`#${issue.number} failed: ${message}`);
      if (/429|rate limit|free-models-per-day/i.test(message)) {
        const reset = /X-RateLimit-Reset":"(\d+)/.exec(message);
        logEvent("model.quota_exhausted", {
          model: model.id,
          resetAt: reset ? new Date(Number(reset[1])).toISOString() : null,
          issueLeftOpen: issue.number
        });
        quotaHit = true;
        break;
      }
    }
    index += 1;
    if (index < queue.length && Date.now() < deadline) await sleep(Math.min(cycleMinutes * 60_000, Math.max(0, deadline - Date.now())));
  }

  logEvent("shift.end", { completed: [...done], issues: queue.length, reason: quotaHit ? "model-quota" : "deadline-or-backlog" });
  appendFileSync(join(RUNS, "night-shift.log"), "");
  const { writeMorningReport } = await import("./report.mjs");
  await writeMorningReport({ model });
  console.log("shift over; morning report written");
}

main().catch((error) => {
  logEvent("shift.fatal", { error: String(error?.message || error).slice(0, 500) });
  console.error(error);
  process.exitCode = 1;
});
