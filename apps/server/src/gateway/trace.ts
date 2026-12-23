/**
 * What the audit log keeps about how a request went wrong: what each upstream attempt answered and
 * the shape of the request. Never the prompt, the tools or the answer, and never a credential.
 * Field names are the ones stored in `audit_logs.details`.
 */

/** One upstream attempt that failed, or a provider that had no credential to try. */
export interface AttemptTrace {
  provider: string;
  model: string;
  credential_id?: string;
  /** HTTP status upstream answered with; absent when it never answered. */
  status?: number;
  failure: string;
  /** Upstream's error body, or the transport error with its causes. */
  error?: string;
  /** Upstream's own id for the call, to quote to its support. */
  request_id?: string;
  latency_ms?: number;
  /** When the provider's next credential comes back (epoch ms). */
  retry_at?: number;
}

export interface RequestSummary {
  messages?: number;
  tools?: number;
  max_tokens?: number;
  /** Size of the body the client sent. */
  bytes?: number;
  /** Names, not values, of the other fields the client set. */
  params?: string[];
}

export interface RequestTrace {
  attempts?: AttemptTrace[];
  request?: RequestSummary;
  /** Why the router itself refused the request. */
  message?: string;
  upstream_request_id?: string;
}

const MAX_ERROR_CHARS = 1000;
/** Redaction scans no more than this of an error body; far beyond what is kept. */
const MAX_SCAN_CHARS = 20_000;
const MAX_PARAMS = 40;
const MAX_PARAM_CHARS = 64;
const MAX_CAUSES = 4;
/** Shorter values would blank out ordinary words. */
const MIN_SECRET_CHARS = 8;

const REQUEST_ID_HEADERS = ["x-request-id", "request-id", "x-amzn-requestid", "cf-ray"];

/** Credentials by shape, for one that is not ours or that upstream echoes partly masked. */
const SECRET_PATTERNS: [RegExp, string][] = [
  [/\bBearer\s+[\w.~+/=-]{8,}/gi, "Bearer [REDACTED]"],
  [/\b(?:sk|pk|rk|gsk|xai)-[\w*.-]{6,}/g, "[REDACTED]"],
  [/\bAIza[\w-]{20,}/g, "[REDACTED]"],
  [/\bya29\.[\w-]{10,}/g, "[REDACTED]"],
  [/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, "[REDACTED]"],
];

/** Makes upstream text safe to store: `secrets` and anything shaped like one is masked, then it is cut. */
export function errorExcerpt(text: string, secrets: readonly string[] = []): string {
  let out = text.slice(0, MAX_SCAN_CHARS);
  for (const secret of secrets) {
    if (secret.length >= MIN_SECRET_CHARS) out = out.replaceAll(secret, "[REDACTED]");
  }
  for (const [pattern, mask] of SECRET_PATTERNS) out = out.replace(pattern, mask);
  out = out.trim();
  return out.length > MAX_ERROR_CHARS ? `${out.slice(0, MAX_ERROR_CHARS)}…` : out;
}

/** An error with its causes: `fetch` says only "fetch failed" and keeps the timeout or DNS error in `cause`. */
export function describeError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current !== undefined && current !== null && parts.length < MAX_CAUSES) {
    if (!(current instanceof Error)) {
      parts.push(typeof current === "string" ? current : "unknown error");
      break;
    }
    // Node reports a host whose every address failed as an AggregateError with an empty message.
    const nested = current instanceof AggregateError ? current.errors : [];
    const message =
      current.message ||
      nested.map((e) => (e instanceof Error ? e.message : String(e))).join(", ") ||
      current.name;
    const { code } = current as { code?: unknown };
    parts.push(
      typeof code === "string" && !message.includes(code) ? `${code}: ${message}` : message,
    );
    current = current.cause;
  }
  return parts.join("; caused by ") || "unknown error";
}

export function upstreamRequestId(res: Response): string | undefined {
  for (const name of REQUEST_ID_HEADERS) {
    const value = res.headers.get(name);
    if (value) return value.slice(0, 200);
  }
  return undefined;
}

const SUMMARIZED = new Set(["model", "messages", "tools", "stream", "stream_options"]);

/** The shape of a request body, which may be anything the client sent. */
export function summarizeRequest(
  body: unknown,
  contentLength: string | undefined,
): RequestSummary | undefined {
  const summary: RequestSummary = {};
  const bytes = Number(contentLength);
  if (contentLength && Number.isSafeInteger(bytes)) summary.bytes = bytes;
  if (typeof body === "object" && body !== null && !Array.isArray(body)) {
    const fields = body as Record<string, unknown>;
    if (Array.isArray(fields.messages)) summary.messages = fields.messages.length;
    if (Array.isArray(fields.tools)) summary.tools = fields.tools.length;
    const cap = fields.max_completion_tokens ?? fields.max_tokens;
    if (typeof cap === "number") summary.max_tokens = cap;
    const params = Object.keys(fields)
      .filter((name) => !SUMMARIZED.has(name) && fields[name] !== undefined)
      .slice(0, MAX_PARAMS)
      .map((name) => name.slice(0, MAX_PARAM_CHARS));
    if (params.length > 0) summary.params = params;
  }
  return Object.keys(summary).length > 0 ? summary : undefined;
}
