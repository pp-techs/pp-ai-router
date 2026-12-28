import { createModal } from "@buiducnhat/better-modal";
import { useState, type FormEvent } from "react";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { Limit, LimitInput } from "@/api/types";
import { FormError } from "@/components/form-error";
import { limitTitle } from "@/components/limit-meter";
import { ModalDialog } from "@/components/modal-dialog";
import { Button } from "@pp-techs/bb-ui/components/button";
import { DialogFooter } from "@pp-techs/bb-ui/components/dialog";
import { Spinner } from "@pp-techs/bb-ui/components/spinner";
import { draftFromLimit, validateLimit } from "@/lib/limits";
import { LimitFields } from "./limit-fields";

function EditLimitForm({ limit, onDone }: { limit: Limit; onDone: (saved: boolean) => void }) {
  const [draft, setDraft] = useState(() => draftFromLimit(limit));
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAction((input: LimitInput) => api.updateLimit(limit.id, input), {
    invalidate: [qk.keys, qk.keyGroups],
    inline: true,
    success: "Limit updated.",
    onSuccess: () => onDone(true),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validateLimit(draft);
    setProblem(result.ok ? null : result.error);
    if (result.ok) save.mutate(result.limit);
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <LimitFields draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />
      <p className="text-xs text-muted-foreground">
        Usage already counted stays: changing the window or model re-measures it against the new
        rule.
      </p>
      <FormError error={problem ?? save.error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          Save limit
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Resolves `true` once saved, `false` if dismissed. */
export const EditLimitModal = createModal<{ limit: Limit }, boolean>(
  "edit-limit",
  ({ limit, modal }) => (
    <ModalDialog
      modal={modal}
      dismissed={false}
      title="Edit limit"
      description={limitTitle(limit)}
      wide
    >
      <EditLimitForm limit={limit} onDone={modal.resolve} />
    </ModalDialog>
  ),
);
