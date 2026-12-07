// Adapted from earendil-works/pi (MIT): packages/ai/src/api/openai-codex-responses.ts (buildBaseCodexHeaders,
// buildSSEHeaders, compressRequestBodyZstd).
import { createHash } from "node:crypto";
import { constants, zstdCompressSync } from "node:zlib";
import { ACCOUNT_ID_KEY, ORIGINATOR, USER_AGENT } from "./constants.ts";
import { readIdentity } from "./jwt.ts";

/** The workspace the token draws limits from, as the quota probe knows it: the stored one, else the token's claim. */
export const accountIdOf = (token: string, meta: Readonly<Record<string, string>>) =>
  meta[ACCOUNT_ID_KEY] || readIdentity(token).accountId;

/** A header carries only ASCII: any other session id is sent as its digest, which keeps one per session. */
const headerSafe = (value: string) =>
  /^[\x20-\x7e]*$/.test(value) ? value : createHash("sha256").update(value).digest("hex");

/**
 * Headers of a Codex `/responses` request over SSE. As in pi, a custom header may override the identity
 * (`originator`, `user-agent`) or add to it, but not the credential or the transport headers.
 * `sessionId` is what the backend derives prompt-cache affinity from; without one the session headers are
 * left out.
 */
export function requestHeaders(
  token: string,
  custom: Readonly<Record<string, string>>,
  sessionId: string | undefined,
): Headers {
  const headers = new Headers({ originator: ORIGINATOR, "user-agent": USER_AGENT });
  for (const [name, value] of Object.entries(custom)) headers.set(name, value);
  headers.delete("x-api-key");
  headers.set("authorization", `Bearer ${token}`);
  const account = readIdentity(token).accountId;
  if (account) headers.set("chatgpt-account-id", account);
  headers.set("openai-beta", "responses=experimental");
  headers.set("accept", "text/event-stream");
  headers.set("content-type", "application/json");
  headers.set("content-encoding", "zstd");
  if (sessionId) {
    headers.set("session-id", headerSafe(sessionId));
    headers.set("x-client-request-id", headerSafe(sessionId));
  }
  return headers;
}

/** The request body as the backend takes it from pi: zstd level 3. */
export const compressBody = (body: string) =>
  new Uint8Array(zstdCompressSync(body, { params: { [constants.ZSTD_c_compressionLevel]: 3 } }));
