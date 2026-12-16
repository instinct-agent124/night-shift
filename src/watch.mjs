/**
 * The watch.
 *
 * Between model windows the crew does not go dark. It keeps checking the two things that decide
 * whether the night's work holds up: the target project's test suite, and the SonarQube quality gate
 * on main. Both checks are free and need no model, so they run right through the hours when the
 * hosted quota is spent, and every result lands in runs/night-shift.log with its own timestamp.
 *
 *   node src/watch.mjs --hours 6 --every-seconds 600
 */
import { spawnSync } from "node:child_process";
import { logEvent, TARGET } from "./tools.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const hours = Number(arg("hours", process.env.WATCH_HOURS || 6));
const everySeconds = Number(arg("every-seconds", process.env.WATCH_EVERY_SECONDS || 600));
const project = arg("project", process.env.SONAR_PROJECT || "instinct-agent124_night-shift");
const deadline = Date.now() + hours * 3600_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Anything printed to a log line is stripped of control characters first. */
const clean = (value) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "?");

function runTests() {
  const run = spawnSync(process.execPath, ["--test"], { cwd: TARGET, encoding: "utf8", timeout: 120_000 });
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  const pass = /^# pass (\d+)/m.exec(output);
  const fail = /^# fail (\d+)/m.exec(output);
  return { ok: run.status === 0, passed: pass ? Number(pass[1]) : 0, failed: fail ? Number(fail[1]) : 0 };
}

async function readGate() {
  try {
    const res = await fetch(`https://sonarcloud.io/api/qualitygates/project_status?projectKey=${encodeURIComponent(project)}`, {
      signal: AbortSignal.timeout(20_000)
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const body = await res.json();
    const status = body?.projectStatus?.status ?? "unknown";
    const failing = (body?.projectStatus?.conditions || []).filter((c) => c.status !== "OK").map((c) => c.metricKey);
    return { ok: status === "OK", status, failing };
  } catch (error) {
    return { ok: false, error: String(error?.message || error).slice(0, 200) };
  }
}

async function main() {
  logEvent("watch.start", { everySeconds, hours, project });
  console.log(`watch: tests and the quality gate every ${clean(everySeconds)}s for ${clean(hours)}h`);
  let checks = 0;
  while (Date.now() < deadline) {
    const started = Date.now();
    const tests = runTests();
    logEvent("watch.tests", { ...tests, ms: Date.now() - started });
    const gate = await readGate();
    logEvent("watch.gate", gate);
    checks += 1;
    console.log(`check ${checks}: tests ${clean(tests.passed)}p/${clean(tests.failed)}f, gate ${clean(gate.status ?? gate.error)}`);
    if (Date.now() + everySeconds * 1000 >= deadline) break;
    await sleep(everySeconds * 1000);
  }
  logEvent("watch.end", { checks });
  console.log(`watch over after ${checks} checks`);
}

main().catch((error) => {
  logEvent("watch.fatal", { error: String(error?.message || error).slice(0, 300) });
  console.error(error);
  process.exitCode = 1;
});
