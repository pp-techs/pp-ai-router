import type { Limit } from "@/api/types";
import { ProgressBar } from "@/components/progress";
import { formatDateTime, formatDuration, formatMetric } from "@/lib/format";
import { METRIC_LABELS, usedFraction } from "@/lib/limits";

export const limitTitle = (limit: Limit) =>
  `${limit.scope === "group" ? (limit.sharing === "each" ? "Group, each key · " : "Group pool · ") : ""}${limit.model ?? "All models"} · ${METRIC_LABELS[limit.metric]} / ${limit.window} / ${limit.mode}`;

function resetText(limit: Limit, now: number): string {
  if (limit.window === "total") return "lifetime total, never resets";
  if (limit.resets_at === null) return "rolling window";
  return `resets in ${formatDuration(limit.resets_at - now)} (${formatDateTime(limit.resets_at)})`;
}

export function LimitMeter({ limit, now }: { limit: Limit; now: number }) {
  const fraction = usedFraction(limit.used, limit.max);
  const title = limitTitle(limit);
  return (
    <li className="grid gap-1">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium">{title}</span>
        <span className="text-xs tabular-nums">
          {formatMetric(limit.metric, limit.used)} / {formatMetric(limit.metric, limit.max)}
        </span>
      </div>
      <ProgressBar fraction={fraction} label={`${title} used`} />
      <p className="text-xs text-muted-foreground">
        {Math.round(fraction * 100)}% used · {resetText(limit, now)}
      </p>
    </li>
  );
}
