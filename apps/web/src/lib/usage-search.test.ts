import { describe, expect, it } from "vite-plus/test";
import { parseUsageSearch, splitUsageSearch } from "./usage-search.ts";

const read = (search: Record<string, unknown>) => splitUsageSearch(parseUsageSearch(search));

describe("usage search params", () => {
  it("defaults to the last 24 hours with no filters", () => {
    expect(read({})).toEqual({ range: "24h", query: {} });
  });

  it("keeps valid params", () => {
    const query = {
      key_id: "k",
      provider_id: "p",
      status: "error",
      stream: 0,
      unpriced: 1,
      q: "x",
    };
    expect(read({ range: "7d", ...query })).toEqual({ range: "7d", query });
  });

  it("drops invalid and unrelated params", () => {
    const search = { range: "2y", status: "bogus", stream: "1", unpriced: 0, q: "", settings: "x" };
    expect(read(search)).toEqual({ range: "24h", query: {} });
  });

  it("reads a numeric model search as text", () => {
    expect(read({ q: 4 }).query).toEqual({ q: "4" });
  });
});
