import { ChatCompletionsCompatibleProvider, createProviderFromModel } from "@future-agi/omega-core";

/**
 * The crew's model.
 *
 * Default: an OpenAI-compatible endpoint that needs no key (the anonymous tier), so the night shift
 * runs with nothing to leak and nothing to pay for. Set OMEGA_MODEL to a `vendor:model` spec and the
 * vendor's key to run on a paid or private provider instead.
 */
export function createModel(spec = process.env.OMEGA_MODEL, { baseUrl: overrideBaseUrl } = {}) {
  if (spec) return createProviderFromModel(spec);
  const baseUrl = overrideBaseUrl || process.env.OMEGA_BASE_URL || "http://127.0.0.1:8787";
  const model = process.env.OMEGA_BASE_MODEL || "openai";
  return new ChatCompletionsCompatibleProvider({
    id: `openai-compatible:${model}`,
    baseUrl,
    apiKey: process.env.OMEGA_BASE_KEY || "anonymous",
    model
  });
}
