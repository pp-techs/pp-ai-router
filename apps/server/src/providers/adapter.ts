import type { OAuthProvider } from "../oauth/types.ts";
import type { ModelScope, Quota, QuotaCall } from "../quota/types.ts";
import { antigravity } from "./antigravity/adapter.ts";
import { anthropic } from "./anthropic.ts";
import { claudeSubscription } from "./claude-subscription/adapter.ts";
import { chatgptSubscription } from "./chatgpt-subscription/adapter.ts";
import { kiro } from "./kiro/adapter.ts";
import { openAiCompat } from "./openai-compat.ts";
import { VENDOR_ADAPTERS } from "./presets/index.ts";

export interface UpstreamCall {
  /** Provider base URL (the adapter's `defaultBaseUrl` unless the provider overrides it). */
  baseUrl: string;
  /** API key, or a fresh OAuth access token. */
  token: string;
  /** Provider-specific extras stored with an OAuth account (project id, profile ARN, ...). Empty for API keys. */
  meta: Readonly<Record<string, string>>;
  /**
   * Custom headers of the provider and the chosen credential merged (see `upstream-headers.ts`).
   * They go out on top of the adapter's own headers, so a name both set takes the custom value.
   */
  headers: Readonly<Record<string, string>>;
  /** OpenAI chat-completions body with `model` already rewritten to the upstream model. */
  body: Record<string, unknown>;
  /** Whether the client asked for SSE. */
  stream: boolean;
  signal: AbortSignal;
  /** The client's conversation id (`x-session-id` or `prompt_cache_key`), for prompt-cache affinity. */
  sessionId?: string;
  /**
   * Called with what the upstream's answer reveals about the account's allowance (rate-limit
   * headers), for providers that send it with every response, including a refusal.
   */
  observe?: (quota: Quota) => void;
}

/** Fields a model description can carry besides its id; also what enrichment can fill in. */
export interface ModelDetails {
  name?: string;
  description?: string;
  /** Unix seconds. */
  created?: number;
  contextWindow?: number;
  maxOutputTokens?: number;
  inputModalities?: string[];
  outputModalities?: string[];
  /** OpenAI/OpenRouter-style parameter names (`tools`, `reasoning`, `structured_outputs`, ...). */
  supportedParameters?: string[];
}

/** A model an upstream offers. `id` is the upstream name, i.e. what follows `provider/` in requests. */
export interface ModelInfo extends ModelDetails {
  id: string;
  /** Fields the upstream did not report and a catalog filled in: field name -> source (e.g. `openrouter`). */
  sources?: Partial<Record<keyof ModelDetails, string>>;
  /** Added by an operator rather than listed by the upstream or the adapter. */
  custom?: boolean;
}

export type ModelListCall = Pick<UpstreamCall, "baseUrl" | "token" | "meta" | "headers" | "signal">;
/**
 * An adapter turns the canonical OpenAI chat-completions request into one upstream call and returns
 * a `Response` in OpenAI chat-completions shape: JSON when `stream` is false, SSE when true (usage in
 * the final chunk). Upstream HTTP failures are returned as-is (non-2xx) so the gateway can classify
 * them; only transport errors throw. See `chunks.ts` for helpers that build the OpenAI shape.
 */
export interface ProviderAdapter {
  readonly type: string;
  /** Shown in the admin UI. */
  readonly label: string;
  /** Used when a provider is created without `base_url`. Null = base_url is mandatory. */
  readonly defaultBaseUrl: string | null;
  /** Present for subscription/OAuth providers; enables account login and token refresh. */
  readonly oauth?: OAuthProvider;
  /**
   * Fixed model list for providers with no discovery endpoint (subscription/OAuth backends). Takes
   * precedence over `listModels`.
   */
  readonly staticModels?: readonly ModelInfo[];
  /** Live discovery with one of the provider's credentials. Throws on any failure. */
  listModels?(input: ModelListCall): Promise<ModelInfo[]>;
  /**
   * Reads one OAuth account's remaining allowance from the upstream. Throws `QuotaError` with a
   * closed diagnosis (access refused, rate limited, unusable response, ...); transport errors may
   * throw as-is. Absent for providers without an account-level usage endpoint.
   */
  quota?(input: QuotaCall): Promise<Quota>;
  /**
   * The model scope of an upstream model id, when some of the provider's models draw on an allowance
   * of their own (`QuotaWindow.scope`). Models without one share the account's.
   */
  modelScope?(model: string): ModelScope | undefined;
  call(input: UpstreamCall): Promise<Response>;
}

export const ADAPTERS: Readonly<Record<string, ProviderAdapter>> = {
  [openAiCompat.type]: openAiCompat,
  [antigravity.type]: antigravity,
  [anthropic.type]: anthropic,
  [claudeSubscription.type]: claudeSubscription,
  [chatgptSubscription.type]: chatgptSubscription,
  [kiro.type]: kiro,
  ...Object.fromEntries(VENDOR_ADAPTERS.map((a) => [a.type, a])),
};

export const PROVIDER_TYPES = Object.keys(ADAPTERS);
