import { createModal } from "@buiducnhat/better-modal";
import { PlusIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { KeyGroup, LimitInput } from "@/api/types";
import { FormError } from "@/components/form-error";
import { FormField } from "@/components/form-field";
import { ModalDialog } from "@/components/modal-dialog";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { emptyLimitDraft, validateLimit, type LimitDraft } from "@/lib/limits";
import { LimitFields } from "./limit-fields";

function CreateGroupForm({ onDone }: { onDone: (created: boolean) => void }) {
  const [name, setName] = useState("");
  const [limits, setLimits] = useState<LimitDraft[]>([]);
  const [limitErrors, setLimitErrors] = useState<(string | null)[]>([]);

  const create = useAction(api.createKeyGroup, {
    invalidate: [qk.keyGroups],
    inline: true,
    success: "Key group created.",
    onSuccess: () => onDone(true),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const results = limits.map(validateLimit);
    setLimitErrors(results.map((r) => (r.ok ? null : r.error)));
    if (!results.every((r) => r.ok)) return;
    create.mutate({
      name: name.trim(),
      limits: results.flatMap((r): LimitInput[] => (r.ok ? [r.limit] : [])),
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <FormField label="Name" hint="e.g. a team, project or customer.">
        <Input
          required
          autoFocus
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FormField>
      <FieldSet>
        <FieldLegend variant="label">Shared limits</FieldLegend>
        {limits.length === 0 && (
          <p className="text-muted-foreground">
            No limits yet. A limit can be one pool shared by all keys, or apply to each key
            separately.
          </p>
        )}
        {limits.map((draft, i) => (
          <div key={i} className="grid gap-2 rounded-lg border border-border bg-muted/40 p-3">
            <LimitFields
              draft={draft}
              onChange={(patch) => {
                setLimits((list) => list.map((d, j) => (j === i ? { ...d, ...patch } : d)));
                setLimitErrors((errors) => errors.map((e, j) => (j === i ? null : e)));
              }}
            />
            <div className="flex items-center justify-between gap-3">
              {limitErrors[i] ? <FormError error={limitErrors[i]} /> : <span />}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setLimits((list) => list.filter((_, j) => j !== i));
                  setLimitErrors([]);
                }}
              >
                Remove limit
              </Button>
            </div>
          </div>
        ))}
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={limits.length >= 20}
            onClick={() => setLimits((l) => [...l, emptyLimitDraft(true)])}
          >
            <PlusIcon data-icon="inline-start" />
            Add limit
          </Button>
        </div>
      </FieldSet>
      <FormError error={create.error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending && <Spinner data-icon="inline-start" />}
          Create group
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Resolves `true` once created, `false` if dismissed. */
export const CreateGroupModal = createModal<Record<string, unknown>, boolean>(
  "create-key-group",
  ({ modal }) => (
    <ModalDialog
      modal={modal}
      dismissed={false}
      title="Create key group"
      description="Group keys so they share limits. Assign keys to the group when creating or editing them."
      wide
    >
      <CreateGroupForm onDone={modal.resolve} />
    </ModalDialog>
  ),
);

function RenameGroupForm({ group, onDone }: { group: KeyGroup; onDone: (saved: boolean) => void }) {
  const [name, setName] = useState(group.name);
  const save = useAction((next: string) => api.renameKeyGroup(group.id, next), {
    invalidate: [qk.keyGroups],
    inline: true,
    success: "Key group renamed.",
    onSuccess: () => onDone(true),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(name.trim());
      }}
      className="grid gap-4"
    >
      <FormField label="Name">
        <Input
          required
          autoFocus
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FormField>
      <FormError error={save.error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Resolves `true` once renamed, `false` if dismissed. */
export const RenameGroupModal = createModal<{ group: KeyGroup }, boolean>(
  "rename-key-group",
  ({ group, modal }) => (
    <ModalDialog
      modal={modal}
      dismissed={false}
      title={`Rename ${group.name}`}
      description="Keys stay in the group; only its name changes."
    >
      <RenameGroupForm group={group} onDone={modal.resolve} />
    </ModalDialog>
  ),
);
