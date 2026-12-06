import type { KeyInfo } from "@/api/types";
import { LimitMeter } from "@/components/limit-meter";
import { Panel } from "@/components/page";
import { formatDateTime } from "@/lib/format";
import { formatList } from "@/lib/input";

/** The key's own settings and how much of each limit is used. */
export function KeyCard({ info }: { info: KeyInfo }) {
  const now = Date.now();
  const facts = [
    ["Allowed models", info.allowed_models ? formatList(info.allowed_models) : "Any"],
    ...(info.group_allowed_models
      ? ([["Group allowed models", formatList(info.group_allowed_models)]] as const)
      : []),
    ...(info.group === null ? [] : ([["Group", info.group]] as const)),
    ["Created", formatDateTime(info.created_at)],
    ["Expires", info.expires_at === null ? "Never" : formatDateTime(info.expires_at)],
  ] as const;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel
        title="Limits"
        description="Spend and rate limits set on this key or shared with its group."
      >
        {info.limits.length === 0 ? (
          <p className="text-muted-foreground">No limits: this key is unrestricted.</p>
        ) : (
          <ul className="grid gap-4">
            {info.limits.map((limit) => (
              <LimitMeter key={limit.id} limit={limit} now={now} />
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Key" description="Ask your administrator to change any of these.">
        <dl className="grid gap-3">
          {facts.map(([label, value]) => (
            <div key={label} className="grid gap-1 sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-mono text-xs break-all">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
