import { createModal } from "@buiducnhat/better-modal";
import { useState, type FormEvent } from "react";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { LimitInput } from "@/api/types";
import { FormError } from "@/components/form-error";
import { ModalDialog } from "@/components/modal-dialog";
import { Button } from "@pp-techs/bb-ui/components/button";
import { DialogFooter } from "@pp-techs/bb-ui/components/dialog";
import { Spinner } from "@pp-techs/bb-ui/components/spinner";
import { emptyLimitDraft, validateLimit } from "@/lib/limits";
import { LimitFields } from "./limit-fields";

/** What the limit is added to: one key, or a key group (shared by its members). */
type Props = { owner: { kind: "key" | "group"; id: string; name: string } };

function AddLimitForm({
  owner,
  onDone,
}: {
  owner: Props["owner"];
  onDone: (added: boolean) => void;
}) {
  const [draft, setDraft] = useState(() => emptyLimitDraft(owner.kind === "group"));
  const [problem, setProblem] = useState<string | null>(null);
  const add = useAction(
    (limit: LimitInput) =>
      owner.kind === "group" ? api.addGroupLimit(owner.id, limit) : api.addLimit(owner.id, limit),
    {
      invalidate: [qk.keys, qk.keyGroups],
      inline: true,
      success: "Limit added.",
      onSuccess: () => onDone(true),
    },
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validateLimit(draft);
    setProblem(result.ok ? null : result.error);
    if (result.ok) add.mutate(result.limit);
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <LimitFields draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />
      <FormError error={problem ?? add.error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={add.isPending}>
          {add.isPending && <Spinner data-icon="inline-start" />}
          Add limit
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Resolves `true` once the limit was added, `false` if dismissed. */
export const AddLimitModal = createModal<Props, boolean>("add-limit", ({ owner, modal }) => (
  <ModalDialog
    modal={modal}
    dismissed={false}
    title={`Add limit to ${owner.name}`}
    description={
      owner.kind === "group"
        ? "Cap spend or usage shared by every key in this group, overall or for specific models."
        : "Cap spend or usage for this key, overall or for specific models, over a fixed or rolling window."
    }
    wide
  >
    <AddLimitForm owner={owner} onDone={modal.resolve} />
  </ModalDialog>
));
