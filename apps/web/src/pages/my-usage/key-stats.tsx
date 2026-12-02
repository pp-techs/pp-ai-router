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
import { ErrorState, LoadingState } from "@/components/query-state";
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
  if (summary.isPending) return <LoadingState label="Loading statistics…" />;
  const t = totalsOf(summary.data.data);

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Requests" icon={ActivityIcon} value={formatInt(t.requests)} />
      <Stat
        label="Cost"
        icon={CircleDollarSignIcon}
        value={formatUsd(t.cost_usd)}
        hint={
          t.unpriced_requests > 0
            ? `${formatInt(t.unpriced_requests)} requests had no known price`
            : `${usd(costPerRequest(t))} per request`
        }
      />
      <Stat
        label="Tokens"
        icon={WholeWordIcon}
        value={formatInt(t.input_tokens + t.output_tokens)}
        hint={t ? `${formatInt(t.input_tokens)} in · ${formatInt(t.output_tokens)} out` : undefined}
      />
      <Stat label="Reasoning tokens" icon={BrainIcon} value={formatInt(t.reasoning_tokens)} />
      <Stat
        label="Cache hit rate"
        icon={DatabaseZapIcon}
        value={formatPercent(cacheHitRate(t))}
        hint={`${formatInt(t.cached_tokens)} input tokens read from cache`}
      />
      <Stat
        label="Error rate"
        icon={TriangleAlertIcon}
        value={formatPercent(errorRate(t))}
        hint={`${formatInt(t.failed_requests)} of ${formatInt(t.requests)} requests failed`}
      />
      <Stat
        label="Avg latency"
        icon={TimerIcon}
        value={t.requests > 0 ? formatLatency(t.avg_latency_ms) : "—"}
        hint="Time to complete a request"
      />
      <Stat
        label="Cost efficiency"
        icon={GaugeIcon}
        value={usd(costPer1mTokens(t))}
        hint="per 1M tokens"
      />
    </div>
  );
}
