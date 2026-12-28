import { useQuery } from "@tanstack/react-query";
import { LogOutIcon } from "@pp-techs/bb-ui/icons";
import { portalApi } from "@/api/client";
import { keyAuth } from "@/api/http";
import { BrandMark } from "@/components/brand";
import { OptionSelect } from "@/components/option-select";
import { PageHeader } from "@/components/page";
import { QueryBoundary } from "@/components/query-state";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@pp-techs/bb-ui/components/button";
import { RANGE_KEYS, RANGES, type RangeKey } from "@/lib/timeline";
import { BreakdownChart } from "@/pages/usage/breakdown-chart";
import { UsageLedgerCard } from "@/pages/usage/ledger-card";
import { UsageSummaryCard } from "@/pages/usage/summary-card";
import { UsageChart } from "@/pages/usage/usage-chart";
import { useUsageSearch } from "@/pages/usage/use-usage-search";
import { UsageFilterBar } from "@/pages/usage/usage-filters";
import { keySource, UsageSourceContext } from "@/pages/usage/usage-source";
import { KeyCard } from "./key-card";
import { KeyStats } from "./key-stats";

/** Read-only dashboard of the signed-in virtual key: nothing here reaches other keys or the router's setup. */
export function MyUsagePage() {
  const info = useQuery({
    queryKey: ["me", "info"],
    queryFn: portalApi.info,
    refetchInterval: 15_000,
  });
  const search = useUsageSearch();
  const { range, setRange, setQuery } = search;
  // A key holder cannot pick a key or provider, so a hand-typed one is not applied.
  const { key_id: _key, provider_id: _provider, ...query } = search.query;

  return (
    <UsageSourceContext.Provider value={keySource}>
      <div className="mx-auto w-full max-w-7xl min-w-0 px-4 pb-8 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="flex items-center gap-3">
            <BrandMark />
            <div className="grid text-sm leading-tight">
              <span className="font-heading font-medium">{info.data?.name ?? "AI Router"}</span>
              <code className="font-mono text-xs text-muted-foreground">
                {info.data ? `${info.data.prefix}…` : "API key"}
              </code>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="secondary" size="sm" onClick={keyAuth.clear}>
              <LogOutIcon data-icon="inline-start" />
              Sign out
            </Button>
          </div>
        </div>

        <PageHeader
          title="Your usage"
          description="Requests made with this API key, with token counts and cost. The filters narrow the statistics, charts and ledger."
          actions={
            <OptionSelect
              aria-label="Time range"
              className="w-auto min-w-40"
              value={range}
              onValueChange={(v) => setRange(v as RangeKey)}
              options={RANGE_KEYS.map((value) => ({ value, label: RANGES[value].label }))}
            />
          }
        />

        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <QueryBoundary query={info}>{(data) => <KeyCard info={data} />}</QueryBoundary>
          <UsageFilterBar
            keys={undefined}
            providers={undefined}
            value={query}
            onChange={setQuery}
          />
          <KeyStats range={range} query={query} />
          <UsageChart range={range} query={query} />
          <BreakdownChart range={range} query={query} />
          <UsageSummaryCard keys={undefined} range={range} query={query} />
          <UsageLedgerCard keys={undefined} range={range} query={query} />
        </div>
      </div>
    </UsageSourceContext.Provider>
  );
}
