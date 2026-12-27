// Sign-in and request identity adapted from earendil-works/pi (MIT): packages/ai/src/auth/oauth/openai-codex.ts,
// api/openai-codex-responses.ts, utils/identity.ts. The account endpoints are adapted from can1357/oh-my-pi
// (MIT): usage/openai-codex-base-url.ts.

/**
 * Every protocol constant of the ChatGPT sign-in and the Codex backend lives here. The OAuth client id
 * is the public identifier of the Codex CLI (not a user secret). The values are pi's at
 * 295ba95ef (pi-ai 1.12.0), so a bump there is a bump here.
 */
export const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
export const AUTHORIZE_URL = "https://auth.openai.com/oauth/authorize";
export const TOKEN_URL = "https://auth.openai.com/oauth/token";
export const SCOPES = "openid profile email offline_access";

/** Registered redirect of the Codex client. Nothing listens here on the router: the admin pastes the dead URL back. */
export const REDIRECT_URI = "http://localhost:1455/auth/callback";

/** Token endpoint timeout. */
export const REQUEST_TIMEOUT_MS = 15_000;
export const LOGIN_TTL_MS = 10 * 60_000;

/** Keys of the provider-side identity inside `OAuthTokens.extra`. */
export const ACCOUNT_ID_KEY = "account_id";
export const PLAN_KEY = "plan";

/**
 * Default `base_url` of the provider (pi `DEFAULT_CODEX_BASE_URL`). The Responses route is derived from it by
 * {@link resolveResponsesUrl}; the account endpoints (`wham/usage`) hang directly under it.
 */
export const DEFAULT_BASE_URL = "https://chatgpt.com/backend-api";

/** JWT claim namespaces of the access and id tokens. */
export const JWT_AUTH_CLAIM = "https://api.openai.com/auth";
export const JWT_PROFILE_CLAIM = "https://api.openai.com/profile";

/**
 * The identity the requests present: pi's. `originator` is expected on every request, and the user agent is
 * pi's detailed form, with the version of its `pi-ai` package. pi adds its `pi-ai` client token for its own
 * services only (aaf8155f3), so it is absent here.
 */
export const ORIGINATOR = "pi";
export const PI_VERSION = "1.12.0";
const RUNTIME = process.versions.bun ? `bun/${process.versions.bun}` : `node/${process.version}`;
export const USER_AGENT = `pi/${PI_VERSION} (${process.platform}; ${RUNTIME}; ${process.arch})`;

/** `POST {base}/responses` for a base ending in `/codex`, `{base}/codex/responses` otherwise (pi `resolveCodexUrl`). */
export function resolveResponsesUrl(baseUrl: string): string {
  const raw = baseUrl.trim() || DEFAULT_BASE_URL;
  const normalized = raw.replace(/\/+$/, "");
  if (normalized.endsWith("/codex/responses")) return normalized;
  if (normalized.endsWith("/codex")) return `${normalized}/responses`;
  return `${normalized}/codex/responses`;
}

/**
 * Base of the account endpoints (`wham/usage`; omp `normalizeCodexBaseUrl`). They live on the canonical
 * ChatGPT origin directly under `/backend-api` and are not part of the `/responses` surface a proxy
 * forwards, so any other host falls back to the default.
 */
export function accountApiBase(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return DEFAULT_BASE_URL;
  }
  const host = parsed.host.toLowerCase();
  if (host !== "chatgpt.com" && host !== "chat.openai.com") return DEFAULT_BASE_URL;
  return `${parsed.origin}/backend-api`;
}
