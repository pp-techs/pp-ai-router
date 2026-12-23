import { describe, expect, it } from "vite-plus/test";
import { readAuditDetails } from "./audit-details.ts";

describe("readAuditDetails", () => {
  it("lays out a failed gateway request and keeps the rest as JSON", () => {
    const attempts = [{ provider: "p", model: "m", failure: "rate_limited", status: 429 }];
    const details = readAuditDetails(
      JSON.stringify({
        provider_id: "p",
        stream: true,
        status: "error",
        attempts,
        request: { messages: 1, tools: 12, bytes: 2048, max_tokens: 64, params: ["top_p"] },
      }),
    );
    expect(details.attempts).toEqual(attempts);
    expect(details.request).toBe(
      "1 message · 12 tools · 2.0 KB · up to 64 output tokens · parameters: top_p",
    );
    expect(JSON.parse(details.rest!)).toEqual({ provider_id: "p", stream: true, status: "error" });
  });

  it("leaves entries written before attempts were recorded, and admin entries, as they are", () => {
    const old = readAuditDetails(JSON.stringify({ stream: false, status: "ok" }));
    expect(old).toMatchObject({ attempts: [], request: null, message: null });
    const admin = readAuditDetails(JSON.stringify({ message: "note" }));
    expect(admin.message).toBeNull();
    expect(JSON.parse(admin.rest!)).toEqual({ message: "note" });
  });

  it("copes with no details and with text that is not JSON", () => {
    expect(readAuditDetails(null).rest).toBeNull();
    expect(readAuditDetails("plain").rest).toBe("plain");
  });
});
