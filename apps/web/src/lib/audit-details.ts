/** A failed upstream attempt, or a provider that had no credential to try (`gateway/trace.ts` on the server). */
export interface AuditAttempt {
  provider: string;
  model: string;
  credential_id?: string;
  status?: number;
  failure: string;
  error?: string;
  request_id?: string;
  latency_ms?: number;
  retry_at?: number;
}

export interface AuditDetails {
  attempts: AuditAttempt[];
  /** What the client sent, in one line; null when nothing is known about it. */
  request: string | null;
  /** Why the router refused the request itself. */
  message: string | null;
  /** The stored details without the parts above, to show as JSON; null when nothing is left. */
  rest: string | null;
}

const FAILURES: Record<string, string> = {
  auth: "Credential rejected",
  forbidden: "Access denied",
  rate_limited: "Rate limited",
  server_error: "Upstream error",
  request_rejected: "Request rejected",
  no_response: "No response",
  credential_unavailable: "Credential could not be used",
  no_credential: "No credential available",
  provider_unavailable: "Provider disabled",
};

export const describeAttempt = (failure: string): string => FAILURES[failure] ?? failure;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const count = (n: number, noun: string) =>
  `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 ** 2
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function summarize(request: unknown): string | null {
  if (!isRecord(request)) return null;
  const { messages, tools, max_tokens, bytes, params } = request;
  const parts = [
    typeof messages === "number" && count(messages, "message"),
    typeof tools === "number" && count(tools, "tool"),
    typeof bytes === "number" && formatBytes(bytes),
    typeof max_tokens === "number" && `up to ${count(max_tokens, "output token")}`,
    Array.isArray(params) && params.length > 0 && `parameters: ${params.join(", ")}`,
  ].filter((part) => typeof part === "string");
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Splits an audit entry's stored details into what the dialog lays out and what it shows as JSON. */
export function readAuditDetails(raw: string | null): AuditDetails {
  const empty: AuditDetails = { attempts: [], request: null, message: null, rest: null };
  if (!raw) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...empty, rest: raw };
  }
  // Only gateway entries have these fields; an admin change may use the same names for its own data.
  if (!isRecord(parsed) || !("stream" in parsed && "status" in parsed))
    return {
      ...empty,
      rest: typeof parsed === "string" ? parsed : JSON.stringify(parsed, null, 2),
    };
  const { attempts, request, message, ...rest } = parsed;
  return {
    attempts: Array.isArray(attempts) ? (attempts as AuditAttempt[]) : [],
    request: summarize(request),
    message: typeof message === "string" ? message : null,
    rest: JSON.stringify(rest, null, 2),
  };
}
