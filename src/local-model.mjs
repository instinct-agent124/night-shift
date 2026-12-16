/**
 * Start the local model the crew runs on, if it is not already up.
 *
 * llama.cpp's server speaks OpenAI's chat-completions API, needs no key and no network, and is the
 * same endpoint Tirion lists as its local llama.cpp provider. The child is killed when the shift ends.
 */
import { spawn } from "node:child_process";

const BASE = process.env.OMEGA_BASE_URL || "http://127.0.0.1:9931/v1";
const MODEL_PATH = process.env.OMEGA_LOCAL_MODEL || "/tmp/qwen.gguf";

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
