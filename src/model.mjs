import { ChatCompletionsCompatibleProvider, createProviderFromModel } from "@future-agi/omega-core";

/**
 * The crew's model.
 *
 * Default: a local llama.cpp server (OpenAI-compatible) on 127.0.0.1:9931 running a small instruct
 * model. No key, no quota, no network: the night shift runs with nothing to leak and nothing to pay for.
 * Set OMEGA_MODEL to a `vendor:model` spec and the vendor's key to run on a hosted provider instead.
 */
export function createModel(spec = process.env.OMEGA_MODEL, { baseUrl: overrideBaseUrl } = {}) {
  if (spec) return createProviderFromModel(spec);
  if (process.env.OPENROUTER_API_KEY) {
    return new ChatCompletionsCompatibleProvider({
      id: "openai-compatible:nemotron-free",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
      model: process.env.OMEGA_OPENROUTER_MODEL || "nvidia/nemotron-3.5-super-vl:free"
    });
  }
  const baseUrl = overrideBaseUrl || process.env.OMEGA_BASE_URL || "http://127.0.0.1:9931/v1";
  const model = process.env.OMEGA_BASE_MODEL || "qwen";
  return new ChatCompletionsCompatibleProvider({
    id: `openai-compatible:${model}`,
    baseUrl,
    apiKey: process.env.OMEGA_BASE_KEY || "local",
    model
  });
}
