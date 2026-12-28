import { createModal } from "@buiducnhat/better-modal";
import { useState, type FormEvent } from "react";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { KeyPatch, VirtualKey } from "@/api/types";
import { FormError } from "@/components/form-error";
import { FormField } from "@/components/form-field";
import { ModalDialog } from "@/components/modal-dialog";
import { ModelPatternsInput } from "@/components/model-patterns-input";
import { Button } from "@pp-techs/bb-ui/components/button";
import { DialogFooter } from "@pp-techs/bb-ui/components/dialog";
import { Input } from "@pp-techs/bb-ui/components/input";
import { Spinner } from "@pp-techs/bb-ui/components/spinner";
import { GroupSelect } from "./group-select";
import { fromDatetimeLocal, toDatetimeLocal } from "@/lib/input";

type Props = { apiKey: VirtualKey };

function EditKeyForm({ apiKey, onDone }: { apiKey: VirtualKey; onDone: (saved: boolean) => void }) {
  const [name, setName] = useState(apiKey.name);
  const [models, setModels] = useState<string[]>(apiKey.allowed_models ?? []);
  const [groupId, setGroupId] = useState(apiKey.group_id);
  const [expiry, setExpiry] = useState(toDatetimeLocal(apiKey.expires_at));

  const save = useAction((patch: KeyPatch) => api.updateKey(apiKey.id, patch), {
    invalidate: [qk.keys, qk.keyGroups],
    inline: true,
    success: "API key updated.",
    onSuccess: () => onDone(true),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({
      name: name.trim(),
      allowed_models: models.length > 0 ? models : null,
      expires_at: fromDatetimeLocal(expiry),
      group_id: groupId,
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Name" hint="Who or what uses this key.">
          <Input
            required
            autoFocus
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
        <FormField label="Expires (optional)" hint="Your local time. Blank = never.">
          <Input type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </FormField>
      </div>
      <ModelPatternsInput
        label="Allowed models"
        hint="Model ids or globs matched against the requested model, e.g. fast, gpt-*. Add each with Enter or a comma. None = any model."
        value={models}
        onChange={setModels}
      />
      <GroupSelect value={groupId} onChange={setGroupId} />
      <FormError error={save.error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={() => onDone(false)}>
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
export const EditKeyModal = createModal<Props, boolean>("edit-key", ({ apiKey, modal }) => (
  <ModalDialog
    modal={modal}
    dismissed={false}
    title={`Edit ${apiKey.name}`}
    description="Rename the key or change its model access and expiry. The secret stays the same."
    wide
  >
    <EditKeyForm apiKey={apiKey} onDone={modal.resolve} />
  </ModalDialog>
));
