// Wire types of the admin API (apps/server/src/admin/routes.ts). All fields are snake_case; times are epoch ms.

export const STRATEGIES = [
  "round_robin",
  "weighted",
  "least_inflight",
  "least_used",
  "fill_first",
  "random",
] as const;
export type Strategy = (typeof STRATEGIES)[number];

export const METRICS = [
  "usd",
  "input_tokens",
  "output_tokens",
  "total_tokens",
  "requests",
] as const;
export type Metric = (typeof METRICS)[number];
export type LimitMode = "fixed" | "rolling";
export type LimitSharing = "pool" | "each";

export interface ProviderType {
  type: string;
  label: string;
  default_base_url: string | null;
  oauth: { label: string } | null;
  /** How the provider's model list is known: fixed in the adapter, fetched from the upstream, or not at all. */
  models: "static" | "fetch" | "none";
  /** True when the provider type can report per-account quota. */
  quota: boolean;
}

export interface Provider {
  id: string;
  type: string;
  base_url: string;
  key_strategy: Strategy;
  sticky_ttl_sec: number;
  max_key_attempts: number;
  enabled: boolean;
  credentials: number;
  oauth: boolean;
  /** Headers added to every upstream request of this provider. */
  headers: Record<string, string>;
}

export interface ProviderCreate {
  id: string;
  type: string;
  base_url?: string;
  key_strategy: Strategy;
  sticky_ttl_sec: number;
  max_key_attempts: number;
  enabled: boolean;
  headers: Record<string, string>;
}

export type ProviderPatch = Partial<Omit<ProviderCreate, "id" | "type">>;

export interface Credential {
  id: string;
  provider_id: string;
  label: string;
  kind: "api_key" | "oauth";
  secret_hint: string | null;
  account: string | null;
  expires_at: number | null;
  weight: number;
  priority: number;
  models: string[] | null;
  rpm_limit: number | null;
  enabled: boolean;
  status: "active" | "dead";
  last_error: string | null;
  inflight: number;
  fail_count: number;
  cooldown_until: number | null;
  /** This credential's overrides of the provider's custom headers. */
  headers: Record<string, string>;
}

export interface CredentialCreate {
  secret: string;
  label: string;
  weight: number;
  priority: number;
  models: string[] | null;
  rpm_limit: number | null;
  enabled: boolean;
  headers: Record<string, string>;
}

export interface CredentialPatch {
  label?: string;
  secret?: string;
  weight?: number;
  priority?: number;
  models?: string[] | null;
  rpm_limit?: number | null;
  enabled?: boolean;
  status?: "active";
  headers?: Record<string, string>;
}

/** Optional settings applied to the credential an OAuth login creates. */
export interface OAuthStartBody {
  label?: string;
  weight?: number;
  priority?: number;
  models?: string[] | null;
  rpm_limit?: number | null;
}

export type OAuthStart = { session_id: string } & (
  | {
      flow: "device";
      verification_uri: string;
      verification_uri_complete: string | null;
      user_code: string;
      interval_sec: number;
      expires_at: number;
    }
  | { flow: "paste"; auth_url: string; instructions: string; expires_at: number }
);

export type OAuthSession =
  | { status: "pending" }
  | { status: "complete"; credential_id: string }
  | { status: "error"; error: string }
  | { status: "expired" };

export interface AliasTarget {
  provider: string;
  model: string;
}

export interface Alias {
  alias: string;
  targets: AliasTarget[];
}

export interface LimitInput {
  metric: Metric;
  window: string;
  mode: LimitMode;
  max: number;
  /** `*` glob over requested model names; null = every model of the key. */
  model: string | null;
  /** Group limits only: `pool` = one total for all keys, `each` = every key gets the limit on its own. */
  sharing?: LimitSharing;
}

export interface Limit extends LimitInput {
  id: string;
  /** `group` limits are shared by every key of a key group. */
  scope: "key" | "group";
  used: number;
  resets_at: number | null;
}

export interface VirtualKey {
  id: string;
  name: string;
  prefix: string;
  allowed_models: string[] | null;
  expires_at: number | null;
  enabled: boolean;
  /** Key group whose limits this key shares; null = ungrouped. */
  group_id: string | null;
  group: { id: string; name: string } | null;
  /** The group's model restriction, applied on top of `allowed_models`; null = none. */
  group_allowed_models: string[] | null;
  created_at: number;
  /** The key's own limits. */
  limits: Limit[];
  /** Its group's limits as they apply to this key (an `each` limit shows this key's usage). */
  group_limits: Limit[];
}

export interface KeyCreate {
  name: string;
  allowed_models: string[] | null;
  expires_at: number | null;
  group_id: string | null;
  limits: LimitInput[];
}

export interface KeyPatch {
  name?: string;
  allowed_models?: string[] | null;
  expires_at?: number | null;
  enabled?: boolean;
  group_id?: string | null;
}

export interface KeyGroup {
  id: string;
  name: string;
  allowed_models: string[] | null;
  created_at: number;
  key_ids: string[];
  limits: Limit[];
}

export interface KeyGroupCreate {
  name: string;
  allowed_models: string[] | null;
  limits: LimitInput[];
  /** Existing keys to put in the group right away. */
  key_ids: string[];
}

export interface KeyGroupPatch {
  name?: string;
  allowed_models?: string[] | null;
}

export type CreatedKey = VirtualKey & { key: string };

export type UsageStatus = "ok" | "aborted" | "error" | "no_usage";

/** What a key holder learns about their own key (`GET /me/info`). */
export interface KeyInfo {
  name: string;
  prefix: string;
  allowed_models: string[] | null;
  expires_at: number | null;
  created_at: number;
  /** Name of the key group, when the key belongs to one. */
  group: string | null;
  /** The group's model restriction, applied on top of `allowed_models`. */
  group_allowed_models: string[] | null;
  /** The key's own limits followed by its group's. */
  limits: Limit[];
}

/** A ledger row of `GET /me/usage`: no key, provider, credential or upstream model. */
export type KeyUsageEvent = Omit<
  UsageEvent,
  "key_id" | "provider_id" | "credential_id" | "upstream_model"
>;

/** A ledger row from either API. */
export type LedgerEvent = KeyUsageEvent & Partial<UsageEvent>;

export interface UsageEvent {
  id: number;
  ts: number;
  key_id: string;
  provider_id: string;
  credential_id: string;
  model: string;
  upstream_model: string;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  cache_write_tokens: number;
  reasoning_tokens: number;
  cost_usd: number;
  price_source: string;
  stream: 0 | 1;
  status: UsageStatus;
  latency_ms: number;
}

/** The filter fields shared by the ledger, the summary and the timeline. */
export interface UsageQuery {
  key_id?: string;
  provider_id?: string;
  credential_id?: string;
  /** Exact requested-model match (API callers); the dashboard uses `q`. */
  model?: string;
  /** Case-insensitive substring of the requested or upstream model name. */
  q?: string;
  /** One status, or a comma list when set through the API. */
  status?: UsageStatus;
  stream?: 0 | 1;
  /** `1` narrows to events whose price could not be resolved. */
  unpriced?: 1;
}

export interface UsageFilter extends UsageQuery {
  since?: number;
  before?: number;
  limit?: number;
}

export type UsageGroup = "model" | "provider" | "key";

export interface UsageSummaryRow {
  group: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  unpriced_requests: number;
  cached_tokens: number;
  reasoning_tokens: number;
  /** Requests that did not end `ok`. */
  failed_requests: number;
  avg_latency_ms: number;
  max_latency_ms: number;
}

export interface UsageBucket {
  /** Start of the bucket, ms since the epoch. */
  ts: number;
  requests: number;
  /** Requests that did not end `ok` (error, aborted, no usage). */
  failed_requests: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

/** A bucket split per group, from a timeline requested with `group_by`. */
export interface GroupedUsageBucket extends UsageBucket {
  group: string;
}

export interface GroupedUsageTimeline {
  since: number;
  bucket_ms: number;
  data: GroupedUsageBucket[];
}

export interface UsageTimeline {
  since: number;
  bucket_ms: number;
  /** Only buckets that saw traffic; see `fillBuckets`. */
  data: UsageBucket[];
}

export interface UsageSummary {
  since: number;
  group_by: string;
  data: UsageSummaryRow[];
}

export interface PriceTier {
  aboveTokens: number;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}

/** Prices are USD per 1M tokens, except `tiers`, which the server returns per single token. */
export interface Price {
  model: string;
  source: string;
  input_per_1m: number | null;
  output_per_1m: number | null;
  cache_read_per_1m: number | null;
  cache_write_per_1m: number | null;
  reasoning_per_1m: number | null;
  tiers: PriceTier[];
}

export interface OverrideInput {
  model: string;
  input_per_1m: number;
  output_per_1m: number;
  cache_read_per_1m?: number;
  cache_write_per_1m?: number;
}

export interface PricingSyncState {
  source: string;
  etag: string | null;
  synced_at: number | null;
  model_count: number | null;
  last_error: string | null;
}

export interface PricingSyncResult {
  source: string;
  status: "updated" | "not_modified" | "error";
  models?: number;
  error?: string;
}
/** Outcome of the latest test request sent to a model (`POST /admin/model-tests`). */
export interface ModelTest {
  /** The upstream answered 2xx. */
  ok: boolean;
  /** Upstream HTTP status; null when nothing came back (no credential, transport error, timeout). */
  status: number | null;
  latency_ms: number;
  error: string | null;
  /** Start of the model's answer. */
  reply: string | null;
  /** Label of the credential that served (or last refused) the test. */
  credential: string | null;
  /** Epoch ms. */
  tested_at: number;
}

/** The facts an operator can give a hand-made model; blank/null leaves one unset. */
export interface CustomModelInput {
  name: string | null;
  description: string | null;
  /** Release date, Unix seconds. */
  created: number | null;
  context_window: number | null;
  max_output_tokens: number | null;
  input_modalities: string[] | null;
  output_modalities: string[] | null;
  supported_parameters: string[] | null;
}

export interface ProviderModel {
  id: string;
  name: string | null;
  context_window: number | null;
  description: string | null;
  /** Unix seconds. */
  created: number | null;
  max_output_tokens: number | null;
  input_modalities: string[] | null;
  output_modalities: string[] | null;
  supported_parameters: string[] | null;
  /** Fields the provider did not report, and the catalog that filled them (`{ context_window: "openrouter" }`). */
  sources: Record<string, string> | null;
  /** False when an operator switched the model off: it is not routed to and not listed in `/v1/models`. */
  enabled: boolean;
  /** Added by hand (editable and deletable) rather than listed by the provider. */
  custom: boolean;
  price: { input_per_1m: number | null; output_per_1m: number | null; source: string } | null;
  /** Null until the model was tested. */
  last_test: ModelTest | null;
}

export interface ProviderModels {
  source: "static" | "fetched" | "none";
  fetched_at: number | null;
  /** Error of the latest fetch; the previous list stays in `data`. */
  error: string | null;
  data: ProviderModel[];
}

/** One provider's stored model list, as returned for all providers at once by `GET /admin/models`. */
export interface ProviderModelGroup extends ProviderModels {
  provider: string;
  type: string;
  provider_enabled: boolean;
}

export interface QuotaWindow {
  label: string;
  used_percent: number;
  /** Epoch ms; null when unknown. */
  resets_at: number | null;
}

export interface QuotaCredits {
  used: number;
  limit: number;
}

export type QuotaFailure =
  | "account_unavailable"
  | "access_denied"
  | "rate_limited"
  | "upstream_error"
  | "timeout"
  | "transport_error"
  | "response_unusable";

export interface ProviderQuota {
  windows: QuotaWindow[];
  /** Null when the provider has no credit counter. */
  credits: QuotaCredits | null;
  /** The credential is parked (not routed to) until `resets_at`. */
  exhausted: boolean;
  resets_at: number | null;
}

/** One credential's quota in a provider's quota report. */
export interface AccountQuota {
  credential_id: string;
  label: string;
  account: string | null;
  status: "ok" | "unavailable";
  failure: QuotaFailure | null;
  checked_at: number;
  quota: ProviderQuota | null;
}

export interface ProviderQuotaReport {
  supported: boolean;
  data: AccountQuota[];
}

export type AuditCategory = "admin" | "gateway";
export type AuditStatus = "success" | "failure";

export interface AuditLog {
  id: number;
  ts: number;
  category: AuditCategory;
  action: string;
  actor: string;
  target_type: string | null;
  target_id: string | null;
  status: AuditStatus;
  status_code: number | null;
  ip: string | null;
  details: string | null;
  latency_ms: number | null;
}

export interface AuditLogFilter {
  category?: AuditCategory;
  action?: string;
  actor?: string;
  target_type?: string;
  target_id?: string;
  status?: AuditStatus;
  since?: number;
  until?: number;
  before?: number;
  limit?: number;
}
