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
