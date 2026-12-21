import type { ReactNode } from "react";
import { Badge } from "@pp-techs/bb-ui/components/badge";
import { cn } from "@pp-techs/bb-ui/lib/utils";

export type Tone = "neutral" | "ok" | "warn" | "danger" | "accent";

// Every tone is a soft tint with coloured text and a leading dot, never a solid fill (accent excepted).
const VARIANTS: Record<Tone, "default" | "secondary" | "destructive" | "success" | "warning"> = {
  neutral: "secondary",
  accent: "default",
  danger: "destructive",
  ok: "success",
  warn: "warning",
};

const DOT: Record<Tone, string> = {
  neutral: "bg-muted-foreground/60",
  accent: "bg-primary-foreground",
  danger: "bg-destructive",
  ok: "bg-success",
  warn: "bg-warning",
};

export function StatusBadge({
  tone = "neutral",
  dot = false,
  children,
}: {
  tone?: Tone;
  /** Leading status dot, for state badges (healthy, enabled); omit for tags (api_key, primary). */
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <Badge variant={VARIANTS[tone]}>
      {dot && <span aria-hidden className={cn("size-1.5 rounded-full", DOT[tone])} />}
      {children}
    </Badge>
  );
}
