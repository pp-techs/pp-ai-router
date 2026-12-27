import { useQuery } from "@tanstack/react-query";
import {
  MinusCircleIcon,
  PencilIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import { api } from "@/api/client";
import { qk, useAction } from "@/api/queries";
import type { KeyGroup, Limit, VirtualKey } from "@/api/types";
import { ConfirmModal } from "@/components/confirm-modal";
import { LimitMeter, limitTitle } from "@/components/limit-meter";
import { Panel } from "@/components/page";
import { EmptyState, QueryBoundary } from "@/components/query-state";
import { RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@pp-techs/bb-ui/components/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@pp-techs/bb-ui/components/table";
import { formatDateTime } from "@/lib/format";
import { ModelChips } from "@/components/model-chips";
import { usedFraction } from "@/lib/limits";
import { AddLimitModal } from "./add-limit-dialog";
import { EditLimitModal } from "./edit-limit-dialog";
import { CreateGroupModal, EditGroupModal, ManageKeysModal } from "./group-dialogs";

function GroupRow({ group, keys, now }: { group: KeyGroup; keys: VirtualKey[]; now: number }) {
  const removeLimit = useAction((limit: Limit) => api.deleteLimit(limit.id), {
    invalidate: [qk.keyGroups],
    success: "Limit removed.",
  });
  const remove = useAction(() => api.deleteKeyGroup(group.id), {
    invalidate: [qk.keyGroups, qk.keys],
    inline: true,
    success: "Key group deleted.",
  });
  const members = keys.filter((k) => k.group_id === group.id);
  const limitReached = group.limits.some((l) => usedFraction(l.used, l.max) >= 1);

  return (
    <TableRow>
      <TableCell className="align-top whitespace-nowrap">
        <p className="font-medium">{group.name}</p>
        <p className="font-mono text-xs text-muted-foreground">
          ID: <span className="select-all">{group.id}</span>
        </p>
      </TableCell>
      <TableCell className="min-w-40 align-top whitespace-normal">
        {members.length === 0 ? (
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            onClick={() => void ManageKeysModal.show({ group })}
          >
            Add keys
          </Button>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {members.slice(0, 8).map((k) => (
              <StatusBadge key={k.id} tone="neutral">
                {k.name}
              </StatusBadge>
            ))}
            {members.length > 8 && (
              <span className="text-xs text-muted-foreground">+{members.length - 8} more</span>
            )}
          </div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Models:{" "}
          {group.allowed_models ? (
            <ModelChips models={group.allowed_models} />
          ) : (
            "no group restriction"
          )}
        </p>
        {limitReached && (
          <div className="mt-2">
            <StatusBadge tone="danger">limit reached</StatusBadge>
          </div>
        )}
      </TableCell>
      <TableCell className="min-w-64 align-top whitespace-normal">
        {group.limits.length === 0 ? (
          <span className="text-muted-foreground">no shared limits</span>
        ) : (
          <ul className="grid gap-3">
            {group.limits.map((limit) => (
              <LimitMeter key={limit.id} limit={limit} now={now} />
            ))}
          </ul>
        )}
      </TableCell>
      <TableCell className="align-top text-xs whitespace-nowrap">
        {formatDateTime(group.created_at)}
      </TableCell>
      <TableCell className="align-top">
        <RowActions
          label={`Actions for ${group.name}`}
          groups={[
            [
              {
                label: "Manage keys",
                icon: UsersIcon,
                onSelect: () => void ManageKeysModal.show({ group }),
              },
              {
                label: "Edit group",
                icon: PencilIcon,
                onSelect: () => void EditGroupModal.show({ group }),
              },
              {
                label: "Add limit",
                icon: PlusIcon,
                onSelect: () =>
                  void AddLimitModal.show({
                    owner: { kind: "group", id: group.id, name: group.name },
                  }),
              },
              group.limits.length > 0 && {
                label: "Edit limit",
                icon: SlidersHorizontalIcon,
                items: group.limits.map((limit) => ({
                  label: limitTitle(limit),
                  onSelect: () => void EditLimitModal.show({ limit }),
                })),
              },
              group.limits.length > 0 && {
                label: "Remove limit",
                icon: MinusCircleIcon,
                disabled: removeLimit.isPending,
                items: group.limits.map((limit) => ({
                  label: limitTitle(limit),
                  onSelect: () => removeLimit.mutate(limit),
                })),
              },
            ],
            [
              {
                label: "Delete",
                icon: Trash2Icon,
                destructive: true,
                onSelect: () =>
                  void ConfirmModal.show({
                    title: `Delete ${group.name}?`,
                    message:
                      "Its shared limits are removed. Member keys are kept, ungrouped, with their own limits.",
                    confirmLabel: "Delete group",
                    action: () => remove.mutateAsync(),
                  }),
              },
            ],
          ]}
        />
      </TableCell>
    </TableRow>
  );
}

/** Key groups: keys that share limits. Usage counts every member key together. */
export function GroupsPanel({ keys }: { keys: VirtualKey[] }) {
  const groups = useQuery({
    queryKey: qk.keyGroups,
    queryFn: api.keyGroups,
    refetchInterval: 10_000,
  });
  const create = () => void CreateGroupModal.show({});
  const now = Date.now();
  return (
    <Panel
      title="Key groups"
      description="Group keys to limit them together: a limit is either one pool shared by all keys or applies to each key separately."
      actions={
        <Button variant="outline" size="sm" onClick={create}>
          <PlusIcon data-icon="inline-start" />
          Create group
        </Button>
      }
      flush
    >
      <QueryBoundary
        query={groups}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState title="No key groups" icon={UsersIcon}>
            Create a group to cap the combined usage of several keys.
          </EmptyState>
        }
      >
        {(list) => (
          <Table className="min-w-176">
            <TableHeader>
              <TableRow>
                <TableHead>Group</TableHead>
                <TableHead>Keys</TableHead>
                <TableHead>Shared limits</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((g) => (
                <GroupRow key={g.id} group={g} keys={keys} now={now} />
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>
    </Panel>
  );
}
