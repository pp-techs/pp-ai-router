import { createFileRoute } from "@tanstack/react-router";
import { parseUsageSearch } from "@/lib/usage-search";
import { UsagePage } from "@/pages/usage/usage-page";

export const Route = createFileRoute("/_app/usage")({
  staticData: { crumb: "Usage" },
  validateSearch: parseUsageSearch,
  component: UsagePage,
});
