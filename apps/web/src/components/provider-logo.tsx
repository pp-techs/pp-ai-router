import { ServerIcon } from "@pp-techs/bb-ui/icons";
import { cn } from "@pp-techs/bb-ui/lib/utils";

// Brand marks from https://thesvg.org (see assets/providers/README.md), one file per provider type.
const LOGOS = import.meta.glob<string>("../assets/providers/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

/**
 * The vendor's mark on a light tile (several are black). A type without one shows its initial, and the
 * custom endpoint a server glyph.
 */
export function ProviderLogo({ type, className }: { type: string; className?: string }) {
  const src = LOGOS[`../assets/providers/${type}.svg`];
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-md border bg-white p-0.5",
        className,
      )}
    >
      {src ? (
        <img src={src} alt="" className="size-full object-contain" />
      ) : type === "openai-compat" ? (
        <ServerIcon className="size-full p-0.5 text-neutral-600!" />
      ) : (
        <span className="text-xs font-medium text-neutral-700 uppercase">{type.charAt(0)}</span>
      )}
    </span>
  );
}
