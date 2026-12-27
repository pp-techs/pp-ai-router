/** Splits typed or pasted text into tag candidates: commas, whitespace and newlines all separate. */
export function splitTags(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Appends the new tags that are not already present, keeping order; returns `list` itself when nothing is new. */
export function addTags(list: readonly string[], incoming: readonly string[]): string[] {
  const next = [...list];
  for (const tag of incoming) if (!next.includes(tag)) next.push(tag);
  return next.length === list.length ? (list as string[]) : next;
}

/**
 * Whether an input event is a pick from the `<datalist>` rather than typing that happens to spell a
 * suggestion: `gpt-6` on the way to `gpt-6-mini` must stay a draft. Browsers report a pick as
 * `insertReplacementText` or as a plain event without an `inputType`.
 */
export function isSuggestionPick(
  text: string,
  inputType: string | undefined,
  suggestions: readonly string[] = [],
): boolean {
  return (!inputType || inputType === "insertReplacementText") && suggestions.includes(text);
}

/** The draft after a paste over the selection `start`..`end`, as the browser itself would build it. */
export function pasteInto(draft: string, pasted: string, start: number, end: number): string {
  return draft.slice(0, start) + pasted + draft.slice(end);
}
