import { request } from "./http.ts";
import type {
  AuditLog,
  AuditLogFilter,
  Alias,
  AliasTarget,
  CreatedKey,
  Credential,
  CredentialCreate,
  CredentialPatch,
  CustomModelInput,
  KeyCreate,
  KeyGroup,
  KeyGroupCreate,
  KeyGroupPatch,
  KeyPatch,
  KeyInfo,
  KeyUsageEvent,
  Limit,
  LimitInput,
  ModelTest,
  OAuthSession,
  OAuthStart,
  OAuthStartBody,
  OverrideInput,
  Price,
  PricingSyncResult,
  PricingSyncState,
  Provider,
  ProviderCreate,
  ProviderModel,
  ProviderPatch,
  ProviderModelGroup,
  ProviderModels,
  ProviderQuotaReport,
  ProviderType,
  GroupedUsageTimeline,
  UsageEvent,
  UsageFilter,
  UsageGroup,
  UsageQuery,
  UsageSummary,
  UsageTimeline,
  VirtualKey,
} from "./types.ts";

interface List<T> {
  data: T[];
}

const id = encodeURIComponent;
// Alias names and model ids may contain "/" (the server routes match the rest of the path), so encode per segment.
const slashPath = (path: string) => path.split("/").map(id).join("/");
const unwrap = async <T>(list: Promise<List<T>>) => (await list).data;

/** Typed client for the admin API (`/admin/*`); one function per endpoint. */
export const api = {
  /** Cheapest authenticated call; resolves only for a valid admin token. */
  checkToken: (token: string) =>
    request<List<ProviderType>>("GET", "/admin/provider-types", { token }),
  providerTypes: () => unwrap(request<List<ProviderType>>("GET", "/admin/provider-types")),
  providers: () => unwrap(request<List<Provider>>("GET", "/admin/providers")),
  createProvider: (body: ProviderCreate) =>
    request<{ id: string }>("POST", "/admin/providers", { body }),
  updateProvider: (providerId: string, body: ProviderPatch) =>
    request<{ id: string }>("PATCH", `/admin/providers/${id(providerId)}`, { body }),
  deleteProvider: (providerId: string) =>
    request<void>("DELETE", `/admin/providers/${id(providerId)}`),

  /** Stored list; the first request for a never-fetched provider fetches it, which can take seconds. */
  providerModels: (providerId: string) =>
    request<ProviderModels>("GET", `/admin/providers/${id(providerId)}/models`),
  refreshProviderModels: (providerId: string) =>
    request<ProviderModels>("POST", `/admin/providers/${id(providerId)}/models/refresh`),

  /** Cached when fresh; `refresh` forces a live upstream probe. */
  providerQuota: (providerId: string, refresh = false) =>
    request<ProviderQuotaReport>("GET", `/admin/providers/${id(providerId)}/quota`, {
      query: { refresh: refresh ? "true" : undefined },
    }),

  credentials: (providerId: string) =>
    unwrap(request<List<Credential>>("GET", `/admin/providers/${id(providerId)}/credentials`)),
  createCredential: (providerId: string, body: CredentialCreate) =>
    request<{ id: string }>("POST", `/admin/providers/${id(providerId)}/credentials`, {
      body: { kind: "api_key", ...body },
    }),
  updateCredential: (credentialId: string, body: CredentialPatch) =>
    request<{ id: string }>("PATCH", `/admin/credentials/${id(credentialId)}`, { body }),
  deleteCredential: (credentialId: string) =>
    request<void>("DELETE", `/admin/credentials/${id(credentialId)}`),

  startOAuth: (providerId: string, body: OAuthStartBody) =>
    request<OAuthStart>("POST", `/admin/providers/${id(providerId)}/oauth/start`, { body }),
  oauthSession: (sessionId: string) =>
    request<OAuthSession>("GET", `/admin/oauth/sessions/${id(sessionId)}`),
  completeOAuth: (sessionId: string, input: string) =>
    request<OAuthSession>("POST", `/admin/oauth/sessions/${id(sessionId)}/complete`, {
      body: { input },
    }),

  aliases: () => unwrap(request<List<Alias>>("GET", "/admin/aliases")),
  putAlias: (alias: string, targets: AliasTarget[]) =>
    request<{ alias: string }>("PUT", `/admin/aliases/${slashPath(alias)}`, { body: { targets } }),
  deleteAlias: (alias: string) => request<void>("DELETE", `/admin/aliases/${slashPath(alias)}`),

  /** Every provider's stored model list (no upstream fetches). */
  models: () => unwrap(request<List<ProviderModelGroup>>("GET", "/admin/models")),
  setModelEnabled: (providerId: string, model: string, enabled: boolean) =>
    request<{ provider: string; id: string; enabled: boolean }>(
      "PATCH",
      `/admin/models/${id(providerId)}/${slashPath(model)}`,
      { body: { enabled } },
    ),
  /** Switches several of one provider's models at once; without `models`, every model it lists. */
  setModelsEnabled: (providerId: string, enabled: boolean, models?: string[]) =>
    request<{ provider: string; enabled: boolean; count: number }>(
      "PATCH",
      `/admin/models/${id(providerId)}`,
      { body: models ? { enabled, models } : { enabled } },
    ),
  /** Adds or replaces a hand-made model of a provider. */
  putCustomModel: (providerId: string, model: string, body: CustomModelInput) =>
    request<ProviderModel>("PUT", `/admin/models/${id(providerId)}/${slashPath(model)}`, { body }),
  deleteCustomModel: (providerId: string, model: string) =>
    request<void>("DELETE", `/admin/models/${id(providerId)}/${slashPath(model)}`),
  /** Sends one tiny request to the model; a failing model is still a resolved result with `ok: false`. */
  testModel: (provider: string, model: string) =>
    request<ModelTest>("POST", "/admin/model-tests", { body: { provider, model } }),

  keys: () => unwrap(request<List<VirtualKey>>("GET", "/admin/keys")),
  createKey: (body: KeyCreate) => request<CreatedKey>("POST", "/admin/keys", { body }),
  updateKey: (keyId: string, body: KeyPatch) =>
    request<VirtualKey>("PATCH", `/admin/keys/${id(keyId)}`, { body }),
  rotateKey: (keyId: string) => request<CreatedKey>("POST", `/admin/keys/${id(keyId)}/rotate`),
  deleteKey: (keyId: string) => request<void>("DELETE", `/admin/keys/${id(keyId)}`),
  addLimit: (keyId: string, body: LimitInput) =>
    request<Limit>("POST", `/admin/keys/${id(keyId)}/limits`, { body }),
  keyGroups: () => unwrap(request<List<KeyGroup>>("GET", "/admin/key-groups")),
  createKeyGroup: (body: KeyGroupCreate) =>
    request<KeyGroup>("POST", "/admin/key-groups", { body }),
  updateKeyGroup: (groupId: string, body: KeyGroupPatch) =>
    request<KeyGroup>("PATCH", `/admin/key-groups/${id(groupId)}`, { body }),
  /** Makes exactly these keys the group's members. */
  setGroupMembers: (groupId: string, keyIds: string[]) =>
    request<KeyGroup>("PUT", `/admin/key-groups/${id(groupId)}/members`, {
      body: { key_ids: keyIds },
    }),
  updateLimit: (limitId: string, body: Partial<LimitInput>) =>
    request<Limit>("PATCH", `/admin/limits/${id(limitId)}`, { body }),
  deleteKeyGroup: (groupId: string) => request<void>("DELETE", `/admin/key-groups/${id(groupId)}`),
  addGroupLimit: (groupId: string, body: LimitInput) =>
    request<Limit>("POST", `/admin/key-groups/${id(groupId)}/limits`, { body }),
  deleteLimit: (limitId: string) => request<void>("DELETE", `/admin/limits/${id(limitId)}`),

  usage: (filter: UsageFilter) =>
    unwrap(request<List<UsageEvent>>("GET", "/admin/usage", { query: { ...filter } })),
  usageSummary: (groupBy: UsageGroup, since: number, filter: UsageQuery = {}, until?: number) =>
    request<UsageSummary>("GET", "/admin/usage/summary", {
      query: { ...filter, group_by: groupBy, since, until },
    }),

  usageTimeline: (since: number, bucketMs: number, filter: UsageQuery = {}) =>
    request<UsageTimeline>("GET", "/admin/usage/timeline", {
      query: { ...filter, since, bucket_ms: bucketMs },
    }),

  usageTimelineBy: (
    groupBy: UsageGroup,
    since: number,
    bucketMs: number,
    filter: UsageQuery = {},
  ) =>
    request<GroupedUsageTimeline>("GET", "/admin/usage/timeline", {
      query: { ...filter, group_by: groupBy, since, bucket_ms: bucketMs },
    }),

  auditLogs: (filter?: AuditLogFilter) =>
    unwrap(request<List<AuditLog>>("GET", "/admin/audit-logs", { query: { ...filter } })),

  prices: (q: string) => unwrap(request<List<Price>>("GET", "/admin/pricing", { query: { q } })),
  priceLookup: (model: string) =>
    request<Price>("GET", "/admin/pricing/lookup", { query: { model } }),
  pricingSync: () => unwrap(request<List<PricingSyncState>>("GET", "/admin/pricing/sync")),
  syncPricing: () => unwrap(request<List<PricingSyncResult>>("POST", "/admin/pricing/sync")),
  overrides: () => unwrap(request<List<Price>>("GET", "/admin/pricing/overrides")),
  putOverride: (body: OverrideInput) =>
    request<{ model: string }>("PUT", "/admin/pricing/overrides", { body }),
  deleteOverride: (model: string) =>
    request<void>("DELETE", "/admin/pricing/overrides", { query: { model } }),
};

/** Typed client for a key holder's read-only API (`/me/*`), always scoped to the signed-in key. */
export const portalApi = {
  info: () => request<KeyInfo>("GET", "/me/info"),
  /** Resolves only for a usable virtual key. */
  checkKey: (key: string) => request<KeyInfo>("GET", "/me/info", { token: key }),
  usage: (filter: UsageFilter) =>
    unwrap(request<List<KeyUsageEvent>>("GET", "/me/usage", { query: { ...filter } })),
  usageSummary: (since: number, filter: UsageQuery = {}, until?: number) =>
    request<UsageSummary>("GET", "/me/usage/summary", { query: { ...filter, since, until } }),
  usageTimeline: (since: number, bucketMs: number, filter: UsageQuery = {}) =>
    request<UsageTimeline>("GET", "/me/usage/timeline", {
      query: { ...filter, since, bucket_ms: bucketMs },
    }),
  usageTimelineByModel: (since: number, bucketMs: number, filter: UsageQuery = {}) =>
    request<GroupedUsageTimeline>("GET", "/me/usage/timeline", {
      query: { ...filter, group_by: "model", since, bucket_ms: bucketMs },
    }),
};
