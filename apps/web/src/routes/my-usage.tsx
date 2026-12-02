import { createFileRoute, redirect } from "@tanstack/react-router";
import { keyAuth } from "@/api/http";
import { parseUsageSearch } from "@/lib/usage-search";
import { MyUsagePage } from "@/pages/my-usage/my-usage-page";

/** A key holder's own dashboard, outside the admin shell. */
export const Route = createFileRoute("/my-usage")({
  validateSearch: parseUsageSearch,
  beforeLoad: () => {
    if (!keyAuth.token()) throw redirect({ to: "/login", search: { as: "key" } });
  },
  component: MyUsagePage,
});
