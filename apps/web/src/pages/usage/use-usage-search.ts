import { useNavigate, useSearch } from "@tanstack/react-router";
import type { UsageQuery } from "@/api/types";
import type { RangeKey } from "@/lib/timeline";
import { parseUsageSearch, splitUsageSearch, type UsageSearch } from "@/lib/usage-search";

/** The range and filters of a usage dashboard, held in the URL so they survive a reload and can be shared. */
export function useUsageSearch() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const { range, query } = splitUsageSearch(parseUsageSearch(search));

  // `replace` keeps each filter change out of the history; other params (`?settings=`) are left alone.
  const update = (patch: UsageSearch) =>
    void navigate({
      to: ".",
      search: (prev) => ({ ...prev, ...patch }),
      replace: true,
      resetScroll: false,
    });

  return {
    range,
    query,
    setRange: (next: RangeKey) => update({ range: next === "24h" ? undefined : next }),
    /** Replaces the whole filter set: a filter missing from `next` is removed. */
    setQuery: (next: UsageQuery) =>
      update({
        key_id: next.key_id,
        provider_id: next.provider_id,
        status: next.status,
        stream: next.stream,
        unpriced: next.unpriced,
        q: next.q,
      }),
  };
}
