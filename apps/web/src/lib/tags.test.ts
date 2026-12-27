import { describe, expect, it } from "vite-plus/test";
import { addTags, isSuggestionPick, pasteInto, splitTags } from "./tags.ts";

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

describe("isSuggestionPick", () => {
  const suggestions = ["gpt-6", "gpt-6-mini"];

  it("does not take typing or pasting that spells a suggestion", () => {
    for (const type of ["insertText", "insertFromPaste", "deleteContentBackward"])
      expect(isSuggestionPick("gpt-6", type, suggestions)).toBe(false);
  });

  it("takes a pick from the list, and only of a listed value", () => {
    expect(isSuggestionPick("gpt-6", "insertReplacementText", suggestions)).toBe(true);
    expect(isSuggestionPick("gpt-6", undefined, suggestions)).toBe(true);
    expect(isSuggestionPick("gpt", "insertReplacementText", suggestions)).toBe(false);
    expect(isSuggestionPick("gpt-6", undefined)).toBe(false);
  });
});

describe("pasteInto", () => {
  it("keeps the half-typed text around the caret and replaces a selection", () => {
    expect(splitTags(pasteInto("claude-", "opus-5, o1", 7, 7))).toEqual(["claude-opus-5", "o1"]);
    expect(pasteInto("abcd", "X", 1, 3)).toBe("aXd");
  });
});
