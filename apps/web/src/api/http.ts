import ky from "ky";

const ADMIN_STORAGE = "pp-admin-token";
const KEY_STORAGE = "pp-api-key";
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * A secret in sessionStorage: it dies with the tab and is never written to disk. A tab holds one
 * session at a time, so signing in one way signs out the `other`.
 */
function session(storageKey: string, other: string) {
  return {
    token: () => sessionStorage.getItem(storageKey),
    set: (token: string) => {
      sessionStorage.removeItem(other);
      sessionStorage.setItem(storageKey, token);
      notify();
    },
    clear: () => {
      sessionStorage.removeItem(storageKey);
      notify();
    },
    subscribe,
  };
}

/** The operator's `ADMIN_TOKEN`, for `/admin/*`. */
export const auth = session(ADMIN_STORAGE, KEY_STORAGE);
/** A key holder's virtual key, for the read-only `/me/*`. */
export const keyAuth = session(KEY_STORAGE, ADMIN_STORAGE);

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

type Query = Record<string, string | number | undefined>;

interface RequestOptions {
  body?: unknown;
  query?: Query;
  /** Use this token instead of the stored one (the login screen checks a token before keeping it). */
  token?: string;
}

/** Blank and undefined values are dropped so optional filters never reach the server as `?q=`. */
function toSearchParams(query: Query | undefined): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== "") params[key] = String(value);
  }
  return params;
}

// Status handling and retries belong to this module and TanStack Query, and some admin calls
// (first model fetch for a provider) legitimately take seconds: no ky retries, no timeout.
const http = ky.create({ retry: 0, timeout: false, throwHttpErrors: false });

async function errorFrom(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => undefined);
  const error = (body as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  const code = typeof error?.code === "string" ? error.code : "http_error";
  const message =
    typeof error?.message === "string"
      ? error.message
      : `Request failed (HTTP ${response.status}).`;
  return new ApiError(response.status, code, message);
}

/**
 * JSON request against the router. `/me/*` uses the virtual key, everything else the admin token;
 * a 401 drops that secret so the app returns to the login screen.
 */
export async function request<T>(
  method: string,
  path: string,
  { body, query, token }: RequestOptions = {},
): Promise<T> {
  const current = path.startsWith("/me/") ? keyAuth : auth;
  token ??= current.token() ?? undefined;
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await http(path, {
      method,
      headers,
      baseUrl: location.origin,
      searchParams: toSearchParams(query),
      json: body,
    });
  } catch {
    throw new ApiError(0, "network_error", "Cannot reach the router. Check that the server is up.");
  }

  // Only the secret this request used: a late 401 must not sign out a session started since.
  if (response.status === 401 && token === current.token()) current.clear();
  if (!response.ok) throw await errorFrom(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
