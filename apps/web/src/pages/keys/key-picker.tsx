import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/api/client";
import { qk } from "@/api/queries";
import type { VirtualKey } from "@/api/types";
import { Button } from "@pp-techs/bb-ui/components/button";
import { Checkbox } from "@pp-techs/bb-ui/components/checkbox";
import { Input } from "@pp-techs/bb-ui/components/input";
import { Label } from "@pp-techs/bb-ui/components/label";

/**
 * Checklist of API keys with search. A key that is already in another group says so: ticking it
 * moves it here, since a key belongs to at most one group.
 */
export function KeyPicker({
  groupId,
  selected,
  onChange,
}: {
  /** The group being edited, so its own members are not flagged as "in another group". */
  groupId: string | null;
  selected: readonly string[];
  onChange: (keyIds: string[]) => void;
}) {
  const keys = useQuery({ queryKey: qk.keys, queryFn: api.keys });
  const [search, setSearch] = useState("");
  const list = keys.data ?? [];
  const needle = search.trim().toLowerCase();
  const shown = list.filter(
    (k) => !needle || `${k.name} ${k.prefix} ${k.group?.name ?? ""}`.toLowerCase().includes(needle),
  );
  const chosen = new Set(selected);
  const toggle = (key: VirtualKey, on: boolean) =>
    onChange(on ? [...selected, key.id] : selected.filter((id) => id !== key.id));

  if (keys.isPending) return <p className="text-muted-foreground">Loading keys…</p>;
  if (list.length === 0) return <p className="text-muted-foreground">No API keys yet.</p>;

  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <Input
          type="search"
          placeholder="Search keys…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange([...new Set([...selected, ...shown.map((k) => k.id)])])}
        >
          Select shown
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={selected.length === 0}
          onClick={() => onChange([])}
        >
          Clear
        </Button>
      </div>
      <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {shown.length === 0 && <li className="p-3 text-muted-foreground">No keys match.</li>}
        {shown.map((key) => {
          const elsewhere = key.group_id !== null && key.group_id !== groupId;
          return (
            <li key={key.id}>
              <Label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                <Checkbox
                  checked={chosen.has(key.id)}
                  onCheckedChange={(on) => toggle(key, on === true)}
                />
                <span className="font-medium">{key.name}</span>
                <code className="font-mono text-xs text-muted-foreground">{key.prefix}…</code>
                {elsewhere && (
                  <span className="ml-auto text-xs text-muted-foreground">
                    in {key.group?.name} (will move)
                  </span>
                )}
              </Label>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{selected.length} selected</p>
    </div>
  );
}
