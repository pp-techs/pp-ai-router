import { createModal } from "@buiducnhat/better-modal";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { Provider, ProviderType } from "@/api/types";
import { FormError } from "@/components/form-error";
import { FormField } from "@/components/form-field";
import { ModalDialog, type ModalHandle } from "@/components/modal-dialog";
import { ProviderLogo } from "@/components/provider-logo";
import { LoadingState } from "@/components/query-state";
import { Button } from "@pp-techs/bb-ui/components/button";
import { DialogFooter } from "@pp-techs/bb-ui/components/dialog";
import { Input } from "@pp-techs/bb-ui/components/input";
import { Spinner } from "@pp-techs/bb-ui/components/spinner";
import { headerMap, headerRows } from "@/lib/headers";
import { ProviderSettingsFields, type ProviderSettingsDraft } from "./provider-fields";
import { ProviderTypePicker } from "./provider-type-picker";

const ID_PATTERN = "[a-z0-9][a-z0-9_\\-]{0,62}";

type CreateProps = Record<string, unknown>;

/** Add a provider: pick its type, fill in the settings, then open it. Resolves `true` once created. */
export const CreateProviderModal = createModal<CreateProps, boolean>(
  "create-provider",
  ({ modal }) => <CreateProviderDialog modal={modal} />,
);

function CreateProviderDialog({ modal }: { modal: ModalHandle<boolean> }) {
  const types = useQuery({ queryKey: qk.providerTypes, queryFn: api.providerTypes });
  const [picked, setPicked] = useState<ProviderType | null>(null);
  // Kept here so going back from the form returns to the same results.
  const [query, setQuery] = useState("");

  return (
    <ModalDialog
      modal={modal}
      dismissed={false}
      wide={!picked}
      title="Add provider"
      description={
        picked
          ? "Connect an upstream endpoint. Credentials are added after it is created."
          : "Choose what to connect."
      }
    >
      {picked ? (
        <CreateProviderForm
          selected={picked}
          onBack={() => setPicked(null)}
          onDone={() => modal.resolve(true)}
          onCancel={() => modal.resolve(false)}
        />
      ) : types.isPending ? (
        <LoadingState />
      ) : types.isError ? (
        <FormError error={types.error} />
      ) : (
        <ProviderTypePicker
          types={types.data}
          query={query}
          onQueryChange={setQuery}
          onPick={setPicked}
        />
      )}
    </ModalDialog>
  );
}

function CreateProviderForm({
  selected,
  onBack,
  onDone,
  onCancel,
}: {
  selected: ProviderType;
  onBack: () => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const navigate = useNavigate();
  // null = "untouched": show the type's default (and let the server apply it).
  const [idEdit, setIdEdit] = useState<string | null>(null);
  const [baseUrlEdit, setBaseUrlEdit] = useState<string | null>(null);
  const [settings, setSettings] = useState<Omit<ProviderSettingsDraft, "base_url">>({
    key_strategy: "round_robin",
    sticky_ttl_sec: "0",
    max_key_attempts: "3",
    enabled: true,
    headers: [],
  });

  const defaultUrl = selected.default_base_url ?? "";

  const create = useAction(api.createProvider, {
    invalidate: [qk.providers],
    inline: true,
    success: (_, body) => `Provider "${body.id}" created.`,
    onSuccess: (_, body) => {
      onDone();
      void navigate({ to: "/providers/$id", params: { id: body.id } });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const baseUrl = baseUrlEdit?.trim();
    create.mutate({
      id: (idEdit ?? selected.type).trim(),
      type: selected.type,
      ...(baseUrl && { base_url: baseUrl }),
      key_strategy: settings.key_strategy,
      sticky_ttl_sec: Number(settings.sticky_ttl_sec),
      max_key_attempts: Number(settings.max_key_attempts),
      enabled: settings.enabled,
      headers: headerMap(settings.headers),
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="flex items-center gap-2 rounded-md border p-2">
        <ProviderLogo type={selected.type} />
        <span className="min-w-0 flex-1 truncate font-medium">{selected.label}</span>
        {/* Leaving the form mid-request would unmount the only place its error shows. */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onBack}
          disabled={create.isPending}
        >
          Change
        </Button>
      </div>
      <FormField
        label="ID"
        hint="Used in model names: <id>/<model>. Lowercase letters, digits, - and _."
      >
        <Input
          required
          pattern={ID_PATTERN}
          maxLength={63}
          value={idEdit ?? selected.type}
          onChange={(e) => setIdEdit(e.target.value)}
        />
      </FormField>
      <ProviderSettingsFields
        draft={{ ...settings, base_url: baseUrlEdit ?? defaultUrl }}
        onChange={({ base_url, ...rest }) => {
          if (base_url !== undefined) setBaseUrlEdit(base_url);
          setSettings((s) => ({ ...s, ...rest }));
        }}
        baseUrlRequired={selected.default_base_url === null}
      />
      <FormError error={create.error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending && <Spinner data-icon="inline-start" />}
          Create provider
        </Button>
      </DialogFooter>
    </form>
  );
}

type EditProps = { provider: Provider };

/** Edit a provider's settings. Resolves `true` once saved, `false` if dismissed. */
export const EditProviderModal = createModal<EditProps, boolean>(
  "edit-provider",
  ({ provider, modal }) => (
    <ModalDialog modal={modal} dismissed={false} title={`Edit ${provider.id}`}>
      <EditProviderForm
        provider={provider}
        onDone={() => modal.resolve(true)}
        onCancel={() => modal.resolve(false)}
      />
    </ModalDialog>
  ),
);

function EditProviderForm({
  provider,
  onDone,
  onCancel,
}: {
  provider: Provider;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [settings, setSettings] = useState<ProviderSettingsDraft>({
    base_url: provider.base_url,
    key_strategy: provider.key_strategy,
    sticky_ttl_sec: String(provider.sticky_ttl_sec),
    max_key_attempts: String(provider.max_key_attempts),
    enabled: provider.enabled,
    headers: headerRows(provider.headers),
  });
  const update = useAction(
    (draft: ProviderSettingsDraft) =>
      api.updateProvider(provider.id, {
        base_url: draft.base_url.trim(),
        key_strategy: draft.key_strategy,
        sticky_ttl_sec: Number(draft.sticky_ttl_sec),
        max_key_attempts: Number(draft.max_key_attempts),
        enabled: draft.enabled,
        headers: headerMap(draft.headers),
      }),
    {
      invalidate: [qk.providers],
      inline: true,
      success: "Provider updated.",
      onSuccess: onDone,
    },
  );

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate(settings);
      }}
    >
      <ProviderSettingsFields
        draft={settings}
        onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
        baseUrlRequired
      />
      <FormError error={update.error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={update.isPending}>
          {update.isPending && <Spinner data-icon="inline-start" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
