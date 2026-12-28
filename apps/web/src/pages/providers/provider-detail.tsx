import { useQuery } from "@tanstack/react-query";
import { KeyIcon, LogInIcon, PlusIcon } from "@pp-techs/bb-ui/icons";
import type { ReactNode } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { Provider } from "@/api/types";
import { ConfirmModal } from "@/components/confirm-modal";
import { PageHeader, Panel } from "@/components/page";
import { EmptyState, QueryBoundary } from "@/components/query-state";
import { ProviderLogo } from "@/components/provider-logo";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@pp-techs/bb-ui/components/badge";
import { Button } from "@pp-techs/bb-ui/components/button";
import { Spinner } from "@pp-techs/bb-ui/components/spinner";
import { AliasModal } from "../alias-dialog";
import { AddCredentialModal } from "./credential-dialogs";
import { CredentialsTable } from "./credentials-table";
import { ModelsCard } from "./models-card";
import { OAuthModal } from "./oauth-dialog";
import { EditProviderModal } from "./provider-dialogs";
import { QuotaCard } from "./quota-card";

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="mb-1 text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="break-all">{children}</dd>
    </div>
  );
}

export function ProviderDetailPage() {
  const id = useParams({ from: "/_app/providers/$id" }).id;
  const providers = useQuery({ queryKey: qk.providers, queryFn: api.providers });
  const provider = providers.data?.find((p) => p.id === id);

  return (
    <>
      <QueryBoundary
        query={providers}
        isEmpty={() => provider === undefined}
        empty={<EmptyState title={`No provider "${id}"`}>It may have been deleted.</EmptyState>}
      >
        {(list) => provider && <ProviderView provider={provider} providers={list} />}
      </QueryBoundary>
    </>
  );
}

function ProviderView({ provider, providers }: { provider: Provider; providers: Provider[] }) {
  const navigate = useNavigate();

  const types = useQuery({ queryKey: qk.providerTypes, queryFn: api.providerTypes });
  const type = types.data?.find((t) => t.type === provider.type);
  // Inflight counts and cooldowns are live state, so keep the table fresh.
  const credentials = useQuery({
    queryKey: qk.credentials(provider.id),
    queryFn: () => api.credentials(provider.id),
    refetchInterval: 10_000,
  });

  const toggle = useAction(() => api.updateProvider(provider.id, { enabled: !provider.enabled }), {
    invalidate: [qk.providers],
  });
  const remove = useAction(() => api.deleteProvider(provider.id), {
    invalidate: [qk.providers],
    success: "Provider deleted.",
    inline: true,
    onSuccess: () => void navigate({ to: "/providers" }),
  });

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3 font-mono">
            <ProviderLogo type={provider.type} />
            {provider.id}
          </span>
        }
        description={type?.label ?? provider.type}
        actions={
          <>
            <Button variant="secondary" onClick={() => void EditProviderModal.show({ provider })}>
              Edit settings
            </Button>
            <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate()}>
              {toggle.isPending && <Spinner data-icon="inline-start" />}
              {provider.enabled ? "Disable" : "Enable"}
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                void ConfirmModal.show({
                  title: `Delete ${provider.id}?`,
                  message:
                    "Its credentials are deleted with it and aliases pointing here stop resolving. Usage history is kept.",
                  confirmLabel: "Delete provider",
                  action: () => remove.mutateAsync(),
                })
              }
            >
              Delete
            </Button>
          </>
        }
      />

      <Panel className="mb-6">
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Detail label="Status">
            <StatusBadge dot tone={provider.enabled ? "ok" : "neutral"}>
              {provider.enabled ? "enabled" : "disabled"}
            </StatusBadge>
          </Detail>
          <Detail label="Base URL">
            <span className="font-mono text-xs">{provider.base_url}</span>
          </Detail>
          <Detail label="Strategy">
            <Badge variant="outline" className="font-mono">
              {provider.key_strategy}
            </Badge>
          </Detail>
          <Detail label="Sticky TTL">
            {provider.sticky_ttl_sec === 0 ? "off" : `${provider.sticky_ttl_sec}s`}
          </Detail>
          <Detail label="Max attempts">{provider.max_key_attempts}</Detail>
        </dl>
      </Panel>

      <Panel
        title="Credentials"
        flush
        actions={
          <>
            {provider.oauth && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void OAuthModal.show({
                    provider,
                    label: type?.oauth?.label ?? "Sign in with account",
                  })
                }
              >
                <LogInIcon data-icon="inline-start" />
                {type?.oauth?.label ?? "Sign in with account"}
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => void AddCredentialModal.show({ providerId: provider.id })}
            >
              <PlusIcon data-icon="inline-start" />
              Add API key
            </Button>
          </>
        }
      >
        <QueryBoundary
          query={credentials}
          isEmpty={(list) => list.length === 0}
          empty={
            <EmptyState
              title="No credentials"
              icon={KeyIcon}
              action={
                <Button onClick={() => void AddCredentialModal.show({ providerId: provider.id })}>
                  <PlusIcon data-icon="inline-start" />
                  Add API key
                </Button>
              }
            >
              This provider cannot serve requests until it has at least one.
            </EmptyState>
          }
        >
          {(list) => <CredentialsTable credentials={list} />}
        </QueryBoundary>
      </Panel>

      {type?.quota && (
        <div className="mt-6">
          <QuotaCard provider={provider} />
        </div>
      )}

      <div className="mt-6">
        <ModelsCard
          provider={provider}
          type={type}
          onCreateAlias={(model) =>
            void AliasModal.show({
              alias: null,
              firstTarget: { provider: provider.id, model },
              providers,
            })
          }
        />
      </div>
    </>
  );
}
