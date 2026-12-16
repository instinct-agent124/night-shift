/**
 * Start the local model the crew runs on, if it is not already up.
 *
 * llama.cpp's server speaks OpenAI's chat-completions API, needs no key and no network, and is the
 * same endpoint Tirion lists as its local llama.cpp provider. The child is killed when the shift ends.
 */
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

const BASE = process.env.OMEGA_BASE_URL || "http://127.0.0.1:9931/v1";

/**
 * Where the .gguf file lives. The default sits inside the project, not in /tmp: a world-writable
 * directory lets any local user swap the weights under us. An override is checked for the same thing.
 */
function modelPath() {
  const override = process.env.OMEGA_LOCAL_MODEL;
  const full = override ? (isAbsolute(override) ? resolve(override) : null) : join(process.cwd(), "runs", "models", "qwen.gguf");
  if (!full) throw new Error("OMEGA_LOCAL_MODEL must be an absolute path");
  const dir = dirname(full);
  if (existsSync(dir) && statSync(dir).mode & 0o002) {
    throw new Error(`${dir} is world-writable; keep the model in a directory only this user can write`);
  }
  return full;
}

const MODEL_PATH = modelPath();

const up = async () => {
  try {
    const res = await fetch(`${BASE}/models`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
};

export async function ensureLocalModel({ log = () => {} } = {}) {
  if (await up()) return { started: false, baseUrl: BASE };
  if (!existsSync(MODEL_PATH)) {
    throw new Error(`no local model at ${MODEL_PATH}. Set OMEGA_LOCAL_MODEL to a .gguf file, or set a provider key instead.`);
  }
  const port = new URL(BASE).port || "9931";
  const child = spawn(process.env.PYTHON || "python3", [
    "-m", "llama_cpp.server",
    "--model", MODEL_PATH,
    "--host", "127.0.0.1",
    "--port", port,
    "--n_ctx", "4096",
    "--n_threads", String(process.env.OMEGA_LOCAL_THREADS || 4)
  ], { stdio: "ignore", detached: false });
  log("model.start", { model: MODEL_PATH, port });
  for (let i = 0; i < 60; i += 1) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await up()) return { started: true, baseUrl: BASE, child };
  }
  throw new Error("the local model did not come up");
}
