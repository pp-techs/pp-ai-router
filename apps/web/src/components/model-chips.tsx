import { Badge } from "@pp-techs/bb-ui/components/badge";

/** A model restriction as one chip per id or glob, so each entry reads on its own. */
export function ModelChips({ models }: { models: readonly string[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {[...new Set(models)].map((model) => (
        <Badge key={model} variant="secondary" className="max-w-full font-mono">
          <span className="truncate">{model}</span>
        </Badge>
      ))}
    </span>
  );
}
