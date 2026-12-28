import type { IconComponent } from "@/lib/icon";
import type { ComponentProps, ReactNode } from "react";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pp-techs/bb-ui/components/card";
import { PageHeader as KitPageHeader } from "@pp-techs/bb-ui/components/page-header";
import { cn } from "@pp-techs/bb-ui/lib/utils";

/** The kit's page header, with the space these pages expect under it. */
export function PageHeader(props: ComponentProps<typeof KitPageHeader>) {
  return <KitPageHeader {...props} className={cn("mb-6", props.className)} />;
}

/**
 * A titled card section. `flush` drops the content padding for tables that run edge to edge;
 * `collapsed` leaves just the header.
 */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  flush = false,
  collapsed = false,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
  collapsed?: boolean;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      {(title || actions) && (
        <CardHeader className={cn(!collapsed && "border-b")}>
          <CardTitle>{title}</CardTitle>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
          {actions && <CardAction className="flex items-center gap-2">{actions}</CardAction>}
        </CardHeader>
      )}
      {!collapsed && <CardContent className={cn(flush && "px-0")}>{children}</CardContent>}
    </Card>
  );
}

export function Stat({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: IconComponent;
}) {
  return (
    <Card size="sm">
      <CardContent>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        </div>
        <p className="mt-1 font-heading text-2xl font-medium tabular-nums">{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
