import { createModal } from "@buiducnhat/better-modal";
import { PlusIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { KeyGroup, KeyGroupPatch, LimitInput } from "@/api/types";
import { FormError } from "@/components/form-error";
import { FormField } from "@/components/form-field";
import { ModalDialog } from "@/components/modal-dialog";
import { Button } from "@pp-techs/bb-ui/components/button";
import { DialogFooter } from "@pp-techs/bb-ui/components/dialog";
import { FieldLegend, FieldSet } from "@pp-techs/bb-ui/components/field";
import { Input } from "@pp-techs/bb-ui/components/input";
import { Spinner } from "@pp-techs/bb-ui/components/spinner";
import { formatList, parseList } from "@/lib/input";
import { emptyLimitDraft, validateLimit, type LimitDraft } from "@/lib/limits";
import { KeyPicker } from "./key-picker";
import { LimitFields } from "./limit-fields";

function CreateGroupForm({ onDone }: { onDone: (created: boolean) => void }) {
  const [name, setName] = useState("");
  const [models, setModels] = useState("");
  const [keyIds, setKeyIds] = useState<string[]>([]);
  const [limits, setLimits] = useState<LimitDraft[]>([]);
  const [limitErrors, setLimitErrors] = useState<(string | null)[]>([]);

  const create = useAction(api.createKeyGroup, {
    invalidate: [qk.keyGroups, qk.keys],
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
      allowed_models: parseList(models),
      key_ids: keyIds,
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
      <FormField
        label="Allowed models (optional)"
        hint="Globs, e.g. gpt-*, claude-*. Applies to every key in the group on top of the key's own list. Blank = no group restriction."
      >
        <Input value={models} placeholder="*" onChange={(e) => setModels(e.target.value)} />
      </FormField>
      <FieldSet>
        <FieldLegend variant="label">Keys</FieldLegend>
        <KeyPicker groupId={null} selected={keyIds} onChange={setKeyIds} />
      </FieldSet>
      <FieldSet>
        <FieldLegend variant="label">Limits</FieldLegend>
        {limits.length === 0 && (
          <p className="text-muted-foreground">
            No limits yet. A limit can be one pool shared by all keys, or apply to each key
            separately.
          </p>
        )}
        {limits.map((draft, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-border bg-muted/40 p-3">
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

function EditGroupForm({ group, onDone }: { group: KeyGroup; onDone: (saved: boolean) => void }) {
  const [name, setName] = useState(group.name);
  const [models, setModels] = useState(formatList(group.allowed_models));
  const save = useAction((patch: KeyGroupPatch) => api.updateKeyGroup(group.id, patch), {
    invalidate: [qk.keyGroups, qk.keys],
    inline: true,
    success: "Key group updated.",
    onSuccess: () => onDone(true),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ name: name.trim(), allowed_models: parseList(models) });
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
      <FormField
        label="Allowed models (optional)"
        hint="Globs, e.g. gpt-*, claude-*. Applies to every key in the group on top of the key's own list. Blank = no group restriction."
      >
        <Input value={models} placeholder="*" onChange={(e) => setModels(e.target.value)} />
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

/** Resolves `true` once saved, `false` if dismissed. */
export const EditGroupModal = createModal<{ group: KeyGroup }, boolean>(
  "edit-key-group",
  ({ group, modal }) => (
    <ModalDialog
      modal={modal}
      dismissed={false}
      title={`Edit ${group.name}`}
      description="Rename the group or restrict the models all its keys may use."
    >
      <EditGroupForm group={group} onDone={modal.resolve} />
    </ModalDialog>
  ),
);

function ManageKeysForm({ group, onDone }: { group: KeyGroup; onDone: (saved: boolean) => void }) {
  const [keyIds, setKeyIds] = useState(group.key_ids);
  const save = useAction(() => api.setGroupMembers(group.id, keyIds), {
    invalidate: [qk.keyGroups, qk.keys],
    inline: true,
    success: "Group keys updated.",
    onSuccess: () => onDone(true),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
      className="grid gap-4"
    >
      <KeyPicker groupId={group.id} selected={keyIds} onChange={setKeyIds} />
      <FormError error={save.error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          Save keys
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Resolves `true` once saved, `false` if dismissed. */
export const ManageKeysModal = createModal<{ group: KeyGroup }, boolean>(
  "manage-group-keys",
  ({ group, modal }) => (
    <ModalDialog
      modal={modal}
      dismissed={false}
      title={`Keys in ${group.name}`}
      description="Tick the keys that belong to this group. Unticked keys leave it and keep their own limits."
      wide
    >
      <ManageKeysForm group={group} onDone={modal.resolve} />
    </ModalDialog>
  ),
);
