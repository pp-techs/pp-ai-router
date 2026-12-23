import { describe, expect, it } from "vite-plus/test";
import { describeError, errorExcerpt, summarizeRequest } from "../src/gateway/trace.ts";

describe("errorExcerpt", () => {
  it("masks given secrets and anything shaped like a credential", () => {
    const text = errorExcerpt(
      "key tok-abcdef123 sk-live12345678 Bearer abcdefgh1234 AIzaSyA1234567890abcdefghij ok",
      ["tok-abcdef123"],
    );
    expect(text).toBe("key [REDACTED] [REDACTED] Bearer [REDACTED] [REDACTED] ok");
  });

  it("masks a secret that straddles the cut, and cuts long text", () => {
    const text = errorExcerpt(`${"x".repeat(995)}super-secret-value`, ["super-secret-value"]);
    expect(text).not.toContain("super");
    expect(text.length).toBeLessThanOrEqual(1001);
  });

  it("ignores secrets too short to tell from words", () => {
    expect(errorExcerpt("bad key k1", ["k1", ""])).toBe("bad key k1");
  });
});

describe("describeError", () => {
  it("follows causes and adds their codes", () => {
    const cause = Object.assign(new Error("Connect Timeout Error"), {
      code: "UND_ERR_CONNECT_TIMEOUT",
    });
    expect(describeError(new TypeError("fetch failed", { cause }))).toBe(
      "fetch failed; caused by UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error",
    );
  });

  it("reads an AggregateError without a message, and values that are not errors", () => {
    const error = new AggregateError([new Error("connect a"), new Error("connect b")]);
    expect(describeError(error)).toBe("connect a, connect b");
    expect(describeError("boom")).toBe("boom");
    expect(describeError(undefined)).toBe("unknown error");
  });

  it("stops on a circular cause", () => {
    const error = new Error("loop");
    error.cause = error;
    expect(describeError(error)).toContain("loop");
  });
});

describe("summarizeRequest", () => {
  it("accepts whatever the client sent", () => {
    expect(summarizeRequest(null, undefined)).toBeUndefined();
    expect(summarizeRequest([1], "12")).toEqual({ bytes: 12 });
    expect(summarizeRequest({ messages: "no", top_p: 1 }, "x")).toEqual({ params: ["top_p"] });
  });
});
