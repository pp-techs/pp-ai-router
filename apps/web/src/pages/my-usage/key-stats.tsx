import { useQuery } from "@tanstack/react-query";
import {
  ActivityIcon,
  BrainIcon,
  CircleDollarSignIcon,
  DatabaseZapIcon,
  GaugeIcon,
  TimerIcon,
  TriangleAlertIcon,
  WholeWordIcon,
} from "lucide-react";
import { portalApi } from "@/api/client";
import { qk } from "@/api/queries";
import type { UsageQuery } from "@/api/types";
import { Stat } from "@/components/page";
import { ErrorState } from "@/components/query-state";
import { formatInt, formatLatency, formatUsd } from "@/lib/format";
import {
  cacheHitRate,
  costPer1mTokens,
  costPerRequest,
  errorRate,
  formatPercent,
  totalsOf,
} from "@/lib/insights";
import { RANGES, type RangeKey } from "@/lib/timeline";

const usd = (value: number | null) => (value === null ? "—" : formatUsd(value));

/** Headline numbers of the key for the selected range and filters. */
export function KeyStats({ range, query }: { range: RangeKey; query: UsageQuery }) {
  const summary = useQuery({
    queryKey: ["me", ...qk.usageSummary("model", range, query)],
    queryFn: () => {
      const { ms } = RANGES[range];
      return portalApi.usageSummary(ms === null ? 0 : Date.now() - ms, query);
    },
    refetchInterval: 15_000,
  });

  if (summary.isError)
    return <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />;
  const t = summary.data && totalsOf(summary.data.data);
  const dash = "—";

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Requests" icon={ActivityIcon} value={t ? formatInt(t.requests) : dash} />
      <Stat
        label="Cost"
        icon={CircleDollarSignIcon}
        value={t ? formatUsd(t.cost_usd) : dash}
        hint={
          t && t.unpriced_requests > 0
            ? `${formatInt(t.unpriced_requests)} requests had no known price`
            : t
              ? `${usd(costPerRequest(t))} per request`
              : undefined
        }
      />
      <Stat
        label="Tokens"
        icon={WholeWordIcon}
        value={t ? formatInt(t.input_tokens + t.output_tokens) : dash}
        hint={t ? `${formatInt(t.input_tokens)} in · ${formatInt(t.output_tokens)} out` : undefined}
      />
      <Stat
        label="Reasoning tokens"
        icon={BrainIcon}
        value={t ? formatInt(t.reasoning_tokens) : dash}
      />
      <Stat
        label="Cache hit rate"
        icon={DatabaseZapIcon}
        value={t ? formatPercent(cacheHitRate(t)) : dash}
        hint={t ? `${formatInt(t.cached_tokens)} input tokens read from cache` : undefined}
      />
      <Stat
        label="Error rate"
        icon={TriangleAlertIcon}
        value={t ? formatPercent(errorRate(t)) : dash}
        hint={
          t
            ? `${formatInt(t.failed_requests)} of ${formatInt(t.requests)} requests failed`
            : undefined
        }
      />
      <Stat
        label="Avg latency"
        icon={TimerIcon}
        value={t && t.requests > 0 ? formatLatency(t.avg_latency_ms) : dash}
        hint="Time to complete a request"
      />
      <Stat
        label="Cost efficiency"
        icon={GaugeIcon}
        value={t ? usd(costPer1mTokens(t)) : dash}
        hint="per 1M tokens"
      />
    </div>
  );
}
