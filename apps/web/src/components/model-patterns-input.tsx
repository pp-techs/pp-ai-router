import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "@/api/client";
import { qk } from "@/api/queries";
import { TagInput } from "@/components/tag-input";

/**
 * "Allowed models" field: each model id or glob is a chip. Suggestions are what a client can request
 * (aliases and enabled `provider/model` ids, plus a `provider/*` per provider); any glob can still be typed.
 */
export function ModelPatternsInput({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const groups = useQuery({ queryKey: qk.models, queryFn: api.models, staleTime: 60_000 });
  const aliases = useQuery({ queryKey: qk.aliases, queryFn: api.aliases, staleTime: 60_000 });

  const suggestions = useMemo(() => {
    const out = new Set<string>();
    for (const a of aliases.data ?? []) out.add(a.alias);
    for (const g of groups.data ?? []) {
      if (!g.provider_enabled) continue;
      out.add(`${g.provider}/*`);
      for (const m of g.data) if (m.enabled) out.add(`${g.provider}/${m.id}`);
    }
    return [...out].filter((s) => !value.includes(s));
  }, [aliases.data, groups.data, value]);

  return (
    <TagInput
      label={label}
      hint={hint}
      value={value}
      onChange={onChange}
      placeholder="Any model: type an id or glob (e.g. gpt-*) and press Enter"
      suggestions={suggestions}
    />
  );
}
