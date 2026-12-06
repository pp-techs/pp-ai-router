import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { qk } from "@/api/queries";
import { FormField } from "@/components/form-field";
import { OptionSelect } from "@/components/option-select";

const NONE = "none";

/** Picks the key group a key belongs to; `null` = ungrouped. Renders nothing until a group exists. */
export function GroupSelect({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (groupId: string | null) => void;
}) {
  const groups = useQuery({ queryKey: qk.keyGroups, queryFn: api.keyGroups });
  const list = groups.data ?? [];
  if (list.length === 0 && value === null) return null;
  return (
    <FormField
      label="Group (optional)"
      hint="A key in a group also counts towards the group's shared limits."
    >
      <OptionSelect
        value={value ?? NONE}
        options={[
          { value: NONE, label: "No group" },
          ...list.map((g) => ({ value: g.id, label: g.name })),
        ]}
        onValueChange={(v) => onChange(v === NONE ? null : v)}
      />
    </FormField>
  );
}
