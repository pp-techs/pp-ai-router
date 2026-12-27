import { describe, expect, it } from "vite-plus/test";
import { addTags, splitTags } from "./tags.ts";

describe("splitTags", () => {
  it("splits on commas, spaces and newlines", () => {
    expect(splitTags("gpt-*, claude-*\n o1")).toEqual(["gpt-*", "claude-*", "o1"]);
    expect(splitTags(" , ")).toEqual([]);
  });
});

describe("addTags", () => {
  it("appends only new tags", () => {
    expect(addTags(["a"], ["b", "a", "b"])).toEqual(["a", "b"]);
  });

  it("returns the same list when nothing is new", () => {
    const list = ["a"];
    expect(addTags(list, ["a"])).toBe(list);
  });
});
