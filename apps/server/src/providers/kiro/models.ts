// Adapted from lidge-jun/opencodex (MIT): src/providers/kiro-models.ts
import type { ModelInfo } from "../adapter.ts";

/**
 * The reference's model list is static too (its `ListAvailableModels` call only feeds per-account routing
 * evidence, never the list), so this is a fixed list. Context windows are the ones Kiro documents. Any
 * other id still works as `kiro/<id>` (the router passes unknown ids through). Like the reference, the
 * list also carries ids announced ahead of Kiro's catalog (GPT-6 Sol/Luna, GPT-6.1 Sol/Terra, GPT-6.2 Sol/Astra, GPT-6.3 Astra,
 * Claude Sonnet 5.6 and Opus 5.6):
 * requests for them fail upstream until Kiro ships them. Claude Sonnet 5.5, Opus 5.5 and Haiku 5.5 are
 * listed on kiro.dev.
 * Checked against https://kiro.dev/docs/models/ (updated 2026-10-24). Claude Fable 5.1
 * (Enterprise-only preview, us-east-1) is not listed either.
 */
export const KIRO_MODELS: readonly ModelInfo[] = [
  { id: "kiro-auto" },
  { id: "gpt-5.6-sol", contextWindow: 1_000_000 },
  { id: "gpt-5.6-terra", contextWindow: 1_000_000 },
  { id: "gpt-5.6-luna", contextWindow: 1_000_000 },
  // Preemptive (mirrors the reference): GPT-6 Sol/Luna were announced 2026-09-22 and GPT-6.1
  // Sol/Terra follow them; Kiro does not list them yet, so calls fail upstream until it ships them.
  { id: "gpt-6-sol", contextWindow: 272_000 },
  { id: "gpt-6-luna", contextWindow: 272_000 },
  { id: "gpt-6.1-sol", contextWindow: 272_000 },
  { id: "gpt-6.1-terra", contextWindow: 272_000 },
  { id: "gpt-6.2-sol", contextWindow: 272_000 },
  { id: "gpt-6.2-astra", contextWindow: 272_000 },
  { id: "gpt-6.3-astra", contextWindow: 272_000 },
  // Preemptive like the GPT-6 ids: the 5.6 rows mirror 5.5 (opencodex, 2026-12-22).
  { id: "claude-sonnet-5.6", contextWindow: 1_000_000 },
  { id: "claude-sonnet-5.5", contextWindow: 1_000_000 },
  { id: "claude-sonnet-5", contextWindow: 1_000_000 },
  { id: "claude-opus-5.6", contextWindow: 1_000_000 },
  { id: "claude-opus-5.5", contextWindow: 1_000_000 },
  { id: "claude-opus-5", contextWindow: 1_000_000 },
  { id: "claude-opus-4.8", contextWindow: 1_000_000 },
  { id: "claude-opus-4.7", contextWindow: 1_000_000 },
  { id: "claude-opus-4.6", contextWindow: 1_000_000 },
  { id: "claude-opus-4.5", contextWindow: 200_000 },
  { id: "claude-sonnet-4.6", contextWindow: 1_000_000 },
  { id: "claude-sonnet-4.5", contextWindow: 200_000 },
  { id: "claude-sonnet-4.0", contextWindow: 200_000 },
  { id: "claude-haiku-4.5", contextWindow: 200_000 },
  { id: "claude-haiku-5.5", contextWindow: 1_000_000 },
  { id: "deepseek-3.2", contextWindow: 128_000 },
  { id: "minimax-m2.5", contextWindow: 200_000 },
  { id: "minimax-m2.1", contextWindow: 200_000 },
  { id: "glm-5", contextWindow: 200_000 },
  { id: "qwen3-coder-next", contextWindow: 256_000 },
];
