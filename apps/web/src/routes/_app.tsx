import { createFileRoute, redirect } from "@tanstack/react-router";
import { auth, keyAuth } from "@/api/http";
import { AppLayout } from "@/components/app-layout";
import { parseSection, type SettingsSection } from "@/components/settings/sections";

/** Authenticated shell (sidebar + header). `?settings=` opens the settings dialog on any page. */
export const Route = createFileRoute("/_app")({
  validateSearch: (search): { settings?: SettingsSection } => {
    const settings = parseSection(search.settings);
    return settings ? { settings } : {};
  },
  beforeLoad: ({ location }) => {
    if (keyAuth.token()) throw redirect({ to: "/my-usage" });
    if (!auth.token()) throw redirect({ to: "/login", search: { from: location.href } });
  },
  component: AppLayout,
});
