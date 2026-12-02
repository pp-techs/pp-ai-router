import { createContext, useContext } from "react";
import { api, portalApi } from "@/api/client";
import type {
  GroupedUsageTimeline,
  LedgerEvent,
  UsageFilter,
  UsageGroup,
  UsageQuery,
  UsageSummary,
  UsageTimeline,
} from "@/api/types";

/** Where the usage panels read from: the whole router (admin) or one key (its holder). */
export interface UsageSource {
  /** Prepended to every query key so the two never share cache entries. */
  keyPrefix: readonly string[];
  /** Dimensions usage can be split by; `key` and `provider` also add ledger columns and filters. */
  groups: readonly UsageGroup[];
  summary(group: UsageGroup, since: number, query: UsageQuery): Promise<UsageSummary>;
  timeline(since: number, bucketMs: number, query: UsageQuery): Promise<UsageTimeline>;
  timelineBy(
    group: UsageGroup,
    since: number,
    bucketMs: number,
    query: UsageQuery,
  ): Promise<GroupedUsageTimeline>;
  events(filter: UsageFilter): Promise<LedgerEvent[]>;
}

const adminSource: UsageSource = {
  keyPrefix: [],
  groups: ["key", "provider", "model"],
  summary: (group, since, query) => api.usageSummary(group, since, query),
  timeline: (since, bucketMs, query) => api.usageTimeline(since, bucketMs, query),
  timelineBy: (group, since, bucketMs, query) => api.usageTimelineBy(group, since, bucketMs, query),
  events: (filter) => api.usage(filter),
};

export const keySource: UsageSource = {
  keyPrefix: ["me"],
  groups: ["model"],
  summary: (_group, since, query) => portalApi.usageSummary(since, query),
  timeline: (since, bucketMs, query) => portalApi.usageTimeline(since, bucketMs, query),
  timelineBy: (_group, since, bucketMs, query) =>
    portalApi.usageTimelineByModel(since, bucketMs, query),
  events: (filter) => portalApi.usage(filter),
};

export const UsageSourceContext = createContext<UsageSource>(adminSource);
export const useUsageSource = () => useContext(UsageSourceContext);
