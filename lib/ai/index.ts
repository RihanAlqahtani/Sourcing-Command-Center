import type { AiClassifier } from "./classifier";
import { RuleBasedClassifier } from "./rules";
import { LocalLlmClassifier } from "./local";

/**
 * Pick the active AI classifier.
 *
 * This project runs against a local OpenAI-compatible LLM as the official,
 * default provider. There is no external AI dependency — all AI features
 * (classification, urgency, summary, supplier extraction, next-step
 * suggestion, and follow-up draft generation) run against the endpoint
 * configured by the LLM_* environment variables.
 *
 * Selection logic:
 *   • AI_PROVIDER defaults to "local" when unset.
 *   • If AI_PROVIDER="local" and LLM_ENDPOINT is set → LocalLlmClassifier.
 *     The local classifier wraps its network call in try/catch and, on any
 *     failure (timeout, non-2xx, malformed JSON), falls back to the rule-
 *     based classifier so sync and the UI never block on the model.
 *   • AI_PROVIDER="rules" or LLM_ENDPOINT missing → RuleBasedClassifier.
 *     Intended for offline dev and deterministic tests.
 *
 * Required env vars for the default (local) setup:
 *   LLM_ENDPOINT   — OpenAI-compatible /v1/chat/completions URL
 *   LLM_API_KEY    — Bearer token (optional but usually required)
 *   LLM_MODEL      — model id accepted by the endpoint
 *   LLM_TIMEOUT_MS — request timeout (default 30000)
 *   LLM_MAX_TOKENS — max completion tokens (default 500)
 *   LLM_TEMPERATURE — sampling temperature (default 0.3)
 */
export function getClassifier(): AiClassifier {
  const provider = (process.env.AI_PROVIDER || "local").toLowerCase();

  if (provider === "rules") return new RuleBasedClassifier();

  if (provider === "local" && process.env.LLM_ENDPOINT) {
    return new LocalLlmClassifier(
      process.env.LLM_ENDPOINT,
      process.env.LLM_API_KEY || "",
      process.env.LLM_MODEL || "localmodel",
      Number(process.env.LLM_TIMEOUT_MS || 30_000),
      Number(process.env.LLM_MAX_TOKENS || 500),
      Number(process.env.LLM_TEMPERATURE || 0.3),
    );
  }

  // LLM_ENDPOINT missing → safe offline fallback.
  return new RuleBasedClassifier();
}

export type { AiClassifier };
