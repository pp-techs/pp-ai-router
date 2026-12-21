import { Outlet, useMatches, useNavigate, useSearch } from "@tanstack/react-router";
import { Fragment } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@pp-techs/bb-ui/components/breadcrumb";
import {
  AppShell,
  AppShellContent,
  AppShellHeader,
  AppShellMain,
} from "@pp-techs/bb-ui/components/app-shell";
import { Link } from "@tanstack/react-router";

/** Header breadcrumb: every matched route that declares a `crumb` (statically or from its loader). */
function Crumbs() {
  const crumbs = useMatches({
    select: (matches) =>
      matches.flatMap((m) => {
        const loaded = (m.loaderData as { crumb?: string } | undefined)?.crumb;
        const label = loaded ?? m.staticData.crumb;
        return label ? [{ label, to: m.pathname }] : [];
      }),
  });

  return (
    <Breadcrumb>
      <BreadcrumbList>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <Fragment key={c.to}>
              <BreadcrumbItem className={last ? undefined : "hidden md:block"}>
                {last ? (
                  <BreadcrumbPage>{c.label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink render={<Link to={c.to} />}>{c.label}</BreadcrumbLink>
                )}
              </BreadcrumbItem>
              {!last && <BreadcrumbSeparator className="hidden md:block" />}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

/** Authenticated shell: the kit's app shell, with the route breadcrumb in the top bar. */
export function AppLayout() {
  const { settings } = useSearch({ from: "/_app" });
  const navigate = useNavigate();

  return (
    <AppShell>
      <AppSidebar />
      <AppShellMain>
        <AppShellHeader>
          <Crumbs />
        </AppShellHeader>
        {/* The only scroll container: the header and sidebar stay put. */}
        <AppShellContent id="main-scroll" data-scroll-restoration-id="main-scroll">
          {/* Pages space their own sections with margins, so they get a plain block. */}
          <div className="min-w-0">
            <Outlet />
          </div>
        </AppShellContent>
      </AppShellMain>
      <SettingsDialog
        section={settings}
        onSectionChange={(next) =>
          void navigate({ to: ".", search: (prev) => ({ ...prev, settings: next }) })
        }
        onClose={() =>
          void navigate({ to: ".", search: (prev) => ({ ...prev, settings: undefined }) })
        }
      />
    </AppShell>
  );
}
