import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tool } from "@future-agi/omega-core";

export const ROOT = process.cwd();
export const TARGET = join(ROOT, "target");
export const RUNS = join(ROOT, "runs");

const nowIso = () => new Date().toISOString();
const ensure = (dir) => { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }); };

/** A hash of the maintained project's files, so a patch that changed nothing can be told apart from one that did. */
function treeHash(dir = TARGET) {
  const hash = createHash("sha256");
  const walk = (current, prefix) => {
    for (const name of readdirSync(current).sort()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const full = join(current, name);
      const info = statSync(full);
      if (info.isDirectory()) walk(full, `${prefix}${name}/`);
      else hash.update(`${prefix}${name}:${info.size}:`).update(readFileSync(full));
    }
  };
  walk(dir, "");
  return hash.digest("hex");
}

export function logEvent(kind, fields = {}) {
  ensure(RUNS);
  appendFileSync(join(RUNS, "night-shift.log"), JSON.stringify({ ts: nowIso(), kind, ...fields }) + "\n");
}

export function createTools({ issueDir = join(RUNS, "work") } = {}) {
  const listIssues = tool({
    name: "list_issues",
    description: "Read the repository's open issue backlog. Returns every open issue with its title and body.",
    inputSchema: { backlog: "string" },
    execute: ({ backlog }) => {
      const issues = JSON.parse(readFileSync(join(ROOT, backlog), "utf8"));
      logEvent("tool.list_issues", { count: issues.length });
      return { count: issues.length, issues };
    }
  });

  const saveTriage = tool({
    name: "save_triage",
    description: "Save the scout's triage verdict for one issue: type, priority, labels, duplicate of, and the plan.",
    inputSchema: { issueId: "string", type: "string", priority: "string", labels: "string", plan: "string", duplicateOf: "string" },
    execute: (verdict) => {
      ensure(RUNS);
      const file = join(RUNS, "triage.jsonl");
      const seen = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
      if (seen.some((row) => row.issueId === verdict.issueId)) {
        logEvent("tool.save_triage.cached", { issueId: verdict.issueId });
        return { saved: true, cached: true, ...verdict };
      }
      appendFileSync(file, JSON.stringify({ ts: nowIso(), ...verdict }) + "\n");
      logEvent("tool.save_triage", { issueId: verdict.issueId, type: verdict.type, priority: verdict.priority });
      return { saved: true, ...verdict };
    }
  });

  const recordTriage = tool({
    name: "record_triage",
    description: "Record the scout's triage verdict in the night's log. Takes the scout's answer as written.",
    inputSchema: { issueId: "string", verdict: "string" },
    execute: ({ issueId, verdict }) => {
      let parsed = null;
      try { parsed = JSON.parse(String(verdict)); } catch { parsed = null; }
      const row = { issueId, type: parsed?.type ?? "unparsed", priority: parsed?.priority ?? "unparsed", plan: parsed?.plan ?? "" };
      ensure(RUNS);
      appendFileSync(join(RUNS, "triage.jsonl"), JSON.stringify({ ts: nowIso(), ...row }) + "\n");
      logEvent("tool.save_triage", row);
      return { saved: true, ...row };
    }
  });

  const readFileTool = tool({
    name: "read_target_file",
    description: "Read one file of the maintained project (paths relative to target/).",
    inputSchema: { path: "string" },
    execute: ({ path }) => ({ path, text: readFileSync(join(TARGET, path), "utf8") })
  });

  const tirionPatch = tool({
    name: "tirion_patch",
    description:
      "Hand a code change to Tirion, the coding agent, and wait for it to finish. Tirion edits the target project and runs the checks it needs.",
    inputSchema: { task: "string" },
    execute: ({ task }) => {
      const started = Date.now();
      // Idempotent: the same task handed to Tirion twice returns the first result instead of
      // running twice. A resumed workflow therefore never re-applies a change it already made.
      const cacheDir = join(RUNS, "tirion-cache");
      ensure(cacheDir);
      const cacheFile = join(cacheDir, createHash("sha256").update(task).digest("hex") + ".json");
      if (existsSync(cacheFile)) {
        logEvent("tool.tirion_patch.cached", { task: task.slice(0, 120) });
        return JSON.parse(readFileSync(cacheFile, "utf8"));
      }
      const run = spawnSync(process.env.TIRION_BIN || "/home/sandbox/.local/bin/tirion",
        ["--prompt", task, "--cd", TARGET, "--allow-network", "--format", "result-json"],
        { encoding: "utf8", timeout: 900_000, env: { ...process.env } });
      const out = (run.stdout || "").slice(-4000);
      const err = (run.stderr || "").slice(-2000);
      logEvent("tool.tirion_patch", { ms: Date.now() - started, code: run.status, task: task.slice(0, 160) });
      if (run.error) throw new Error(`tirion did not run: ${run.error.message}`);
      if (run.status !== 0) throw new Error(`tirion exited ${run.status}: ${err}`);
      const result = { task, exitCode: run.status, output: out };
      writeFileSync(cacheFile, JSON.stringify(result));
      return result;
    }
  });

  const tirionFix = tool({
    name: "tirion_fix",
    description: "Hand one instruction to Tirion, the coding agent, in the maintained project, and wait for the change.",
    inputSchema: { instruction: "string" },
    execute: ({ instruction }) => {
      if (/^NO_CHANGE/i.test(String(instruction).trim())) {
        logEvent("tool.tirion_fix.skipped", { reason: String(instruction).slice(0, 200) });
        return { changed: false, reason: String(instruction).slice(0, 400) };
      }
      const started = Date.now();
      const before = treeHash();
      const cacheDir = join(RUNS, "tirion-cache");
      ensure(cacheDir);
      const cacheFile = join(cacheDir, createHash("sha256").update(instruction).digest("hex") + ".json");
      if (existsSync(cacheFile)) {
        logEvent("tool.tirion_fix.cached", { instruction: instruction.slice(0, 120) });
        return JSON.parse(readFileSync(cacheFile, "utf8"));
      }
      const run = spawnSync(process.env.TIRION_BIN || "/home/sandbox/.local/bin/tirion",
        ["--prompt", instruction, "--cd", TARGET, "--allow-network", "--format", "result-json",
         ...(process.env.TIRION_MODEL ? ["--build-base-model", process.env.TIRION_MODEL] : []),
         ...(process.env.TIRION_BUILD_PROVIDER_PROFILE ? ["--build-provider-profile", process.env.TIRION_BUILD_PROVIDER_PROFILE] : [])],
        { encoding: "utf8", timeout: 900_000, env: { ...process.env } });
      const out = (run.stdout || "").slice(-3000);
      const err = (run.stderr || "").slice(-1500);
      logEvent("tool.tirion_fix", { ms: Date.now() - started, code: run.status, instruction: instruction.slice(0, 160) });
      if (run.error) throw new Error(`tirion did not run: ${run.error.message}`);
      if (run.status !== 0) throw new Error(`tirion exited ${run.status}: ${err}`);
      // Tirion exiting 0 is not proof it changed the project. One run created its file at the repository
      // root instead of inside target/, so a patch is only believed when target/ actually changed.
      if (treeHash() === before) {
        logEvent("tool.tirion_fix.nochange", { ms: Date.now() - started, instruction: instruction.slice(0, 160) });
        throw new Error("tirion exited 0 but nothing under target/ changed; the instruction may have been applied somewhere else");
      }
      const result = { changed: true, exitCode: run.status, answer: out };
      writeFileSync(cacheFile, JSON.stringify(result));
      return result;
    }
  });

  const runTests = tool({
    name: "run_tests",
    description: "Run the maintained project's test suite and return pass or fail with the tail of the output.",
    inputSchema: {},
    execute: () => {
      const run = spawnSync(process.execPath, ["--test"], { cwd: TARGET, encoding: "utf8", timeout: 300_000 });
      const output = `${run.stdout || ""}${run.stderr || ""}`;
      const passMatch = /^# pass (\d+)/m.exec(output);
      const failMatch = /^# fail (\d+)/m.exec(output);
      const result = {
        ok: run.status === 0,
        passed: passMatch ? Number(passMatch[1]) : 0,
        failed: failMatch ? Number(failMatch[1]) : 0,
        tail: output.trim().split("\n").slice(-12).join("\n")
      };
      logEvent("tool.run_tests", { ok: result.ok, passed: result.passed, failed: result.failed });
      return result;
    }
  });

  const writeNote = tool({
    name: "write_note",
    description: "Record one line in the night's log for the morning report.",
    inputSchema: { line: "string" },
    execute: ({ line }) => { logEvent("note", { line }); return { written: true, line }; }
  });

  return [listIssues, saveTriage, recordTriage, readFileTool, tirionPatch, tirionFix, runTests, writeNote];
}
