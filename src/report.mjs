/**
 * The morning report: what the crew did overnight, read straight from runs/night-shift.log.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { RUNS } from "./tools.mjs";
import { reporterSpec } from "./agents.mjs";
import { runAgent } from "@future-agi/omega-core";

const readLog = () => {
  const file = join(RUNS, "night-shift.log");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return { kind: "unparsed", raw: line }; }
  });
};

export async function writeMorningReport({ model } = {}) {
  const events = readLog();
  // Triage comes from runs/triage.jsonl, the file the crew actually reads back, not from log events:
  // an attempt that was later dropped must not be counted as a triage.
  const triageFile = join(RUNS, "triage.jsonl");
  const triaged = existsSync(triageFile)
    ? readFileSync(triageFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    : [];
  const fixed = events.filter((e) => e.kind === "cycle.done" && e.tests && typeof e.tests.ok === "boolean");
  const failed = events.filter((e) => e.kind === "cycle.error");
  const tests = events.filter((e) => e.kind === "tool.run_tests");
  const resumes = events.filter((e) => e.kind === "cycle.start" && e.resumed);
  const quota = events.filter((e) => e.kind === "model.quota_exhausted");
  const leftForAPerson = events.filter((e) => e.kind === "tool.tirion_fix.skipped");
  const noChange = events.filter((e) => e.kind === "tool.tirion_fix.nochange");
  const notes = events.filter((e) => e.kind === "note");
  const lastTest = tests.at(-1);
  const start = events.find((e) => e.kind === "shift.start");
  const end = events.find((e) => e.kind === "shift.end");

  const voided = events.filter((e) => e.kind === "cycle.voided");
  const green = fixed.filter((c) => c.tests.ok === true);
  const firstTs = events[0]?.ts ?? "unknown";
  const lastTs = events.at(-1)?.ts ?? new Date().toISOString();
  const facts = [
    `Log spans: ${firstTs} to ${lastTs} (${events.length} events)`,
    `Issues triaged: ${triaged.length} of ${start?.issues ?? "?"}`,
    `Issues finished: ${fixed.length} of which ${green.length} with a passing test run`,
    ...(failed.length ? [`Cycles that failed: ${failed.length}`] : []),
    ...(voided.length ? [`Cycles voided after the fact (no tirion_fix and no test run): ${voided.length}`] : []),
    `Resumed from a checkpoint: ${resumes.length}`,
    ...(leftForAPerson.length
      ? [`Issues left for a person (the crew made no change): ${leftForAPerson.map((skip) => {
          const start = [...events].reverse().find((e) => e.kind === "cycle.start" && e.ts <= skip.ts);
          return start ? `#${start.issue}` : "unknown";
        }).join(", ")}`]
      : []),
    ...(noChange.length ? [`Patches rejected because target/ did not change: ${noChange.length}`] : []),
    ...(quota.length ? [`Model quota: ran out at ${quota[0].ts}, resets ${quota[0].resetAt ?? "unknown"}`] : []),
    lastTest ? `Last test run: ${lastTest.passed} passed, ${lastTest.failed} failed` : "No test run recorded",
    ...triaged.slice(-6).map((t) => `#${t.issueId}: ${t.type}/${t.priority}`)
  ].join("\n");

  let summary = "";
  if (model) {
    try {
      const written = await runAgent(reporterSpec(model), `Write the morning report from these facts:\n${facts}`, { providers: [model] });
      summary = String(written.content || "").trim();
    } catch (error) {
      summary = `(the reporter could not reach the model: ${error?.message || error})`;
    }
  }

  const report = [
    "# Morning report",
    "",
    summary || "_No model summary; the facts follow._",
    "",
    "## Facts",
    "",
    "```",
    facts,
    "```",
    "",
    `Full log: runs/night-shift.log (${events.length} events)`,
    ""
  ].join("\n");

  if (!existsSync(join(process.cwd(), "report"))) mkdirSync(join(process.cwd(), "report"), { recursive: true });
  writeFileSync(join(process.cwd(), "report", "morning.md"), report);
  return report;
}

if (process.argv[1]?.endsWith("report.mjs")) {
  const { createModel } = await import("./model.mjs");
  // createModel() picks the hosted model when a key is set, the local server otherwise.
  await writeMorningReport({ model: createModel() });
  console.log("wrote report/morning.md");
}
