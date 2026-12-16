#!/usr/bin/env node
/**
 * The pull-the-plug test, as a script, so it can be run and shown without hand-timing it.
 *
 * Starts the night shift, waits until the process is inside Tirion's patch step, kills it with SIGKILL,
 * then starts it again and prints the lines from the log that show the resume. Nothing is edited
 * afterwards: every line printed here is read back out of runs/night-shift.log.
 *
 *   node tools/pull-the-plug.mjs [--wait-after-restart-seconds 60]
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const logPath = join(root, "runs", "night-shift.log");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? Number(process.argv[i + 1]) : fallback;
};
const afterRestart = arg("wait-after-restart-seconds", 60);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const readLog = () => (existsSync(logPath) ? readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((l) => {
  try { return JSON.parse(l); } catch { return null; }
}).filter(Boolean) : []);

const env = {
  ...process.env,
  OPENROUTER_API_KEY: readFileSync(join(root, ".secrets", "openrouter.key"), "utf8").trim(),
  TIRION_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  TIRION_BUILD_PROVIDER_PROFILE: "openrouter"
};

const start = (label) => {
  const child = spawn(process.execPath, ["src/night-shift.mjs", "--hours", "0.03", "--cycle-minutes", "1"], {
    cwd: root, env, stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (d) => process.stdout.write(`[${label}] ${d}`));
  child.stderr.on("data", (d) => process.stderr.write(`[${label}] ${d}`));
  return child;
};

const issueInFlight = () => {
  const events = readLog();
  const startEvent = [...events].reverse().find((e) => e.kind === "cycle.start");
  if (!startEvent) return null;
  const since = events.filter((e) => e.ts >= startEvent.ts);
  const lastStep = since.filter((e) => e.kind === "checkpoint").at(-1);
  return { issue: startEvent.issue, superstep: lastStep?.superstep ?? -1, resumed: startEvent.resumed, since };
};

async function main() {
  console.log("pull the plug: starting the shift");
  const first = start("run 1");
  let killed = false;
  for (let i = 0; i < 90; i += 1) {
    await sleep(1000);
    const state = issueInFlight();
    if (state && state.superstep >= 3) {
      // Superstep 3 is the fixer finishing; the next step is the Tirion patch, so this is mid-job.
      await sleep(4000);
      console.log(`\npull the plug: SIGKILL on issue #${state.issue} while Tirion is editing (superstep ${state.superstep})`);
      first.kill("SIGKILL");
      killed = true;
      break;
    }
    if (first.exitCode !== null) break;
  }
  if (!killed) {
    console.log("never reached the patch step; the first run is left to finish");
    return;
  }
  await sleep(1500);

  console.log("pull the plug: starting the same command again");
  const second = start("run 2");
  const deadline = Date.now() + afterRestart * 1000;
  let sawResume = false;
  while (Date.now() < deadline) {
    await sleep(1000);
    const state = issueInFlight();
    if (state?.resumed && !sawResume) {
      sawResume = true;
      console.log("\n--- evidence from runs/night-shift.log ---");
      for (const e of readLog().slice(-6)) console.log(JSON.stringify(e).slice(0, 220));
    }
    if (readLog().some((e) => e.kind === "cycle.done" && e.issue === state?.issue)) break;
    if (second.exitCode !== null) break;
  }
  if (second.exitCode === null) {
    console.log("\nstopping the second run; the checkpoint on disk keeps the work");
    second.kill("SIGKILL");
  }
  console.log(`resume seen: ${sawResume}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
