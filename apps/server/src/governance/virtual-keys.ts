import { randomUUID } from "node:crypto";
import { all, one, transaction, type Db } from "../db/database.ts";
import { generateVirtualKey, hashKey } from "../crypto.ts";
import { matchesAny } from "../glob.ts";
import { toLimit, type Limit, type LimitMode, type LimitSharing, type Metric } from "./limits.ts";

export interface VirtualKey {
  id: string;
  name: string;
  prefix: string;
  allowedModels: string[] | null;
  expiresAt: number | null;
  enabled: boolean;
  /** The group whose limits this key shares; null = ungrouped. */
  groupId: string | null;
  /** The group's model restriction, applied on top of `allowedModels`; null = none. */
  groupAllowedModels: string[] | null;
  createdAt: number;
}

export interface KeyGroup {
  id: string;
  name: string;
  allowedModels: string[] | null;
  createdAt: number;
}

interface KeyRow {
  id: string;
  name: string;
  key_prefix: string;
  allowed_models: string | null;
  expires_at: number | null;
  enabled: number;
  group_id: string | null;
  group_allowed_models: string | null;
  created_at: number;
}

/** Every key read also carries its group's model restriction. */
const KEY_SELECT = `SELECT k.*, g.allowed_models AS group_allowed_models
  FROM virtual_keys k LEFT JOIN key_groups g ON g.id = k.group_id`;

const toKey = (r: KeyRow): VirtualKey => ({
  id: r.id,
  name: r.name,
  prefix: r.key_prefix,
  allowedModels: r.allowed_models === null ? null : (JSON.parse(r.allowed_models) as string[]),
  expiresAt: r.expires_at,
  enabled: r.enabled === 1,
  groupId: r.group_id,
  groupAllowedModels:
    r.group_allowed_models === null ? null : (JSON.parse(r.group_allowed_models) as string[]),
  createdAt: r.created_at,
});

export interface NewKey {
  name: string;
  allowedModels?: string[] | null | undefined;
  expiresAt?: number | null | undefined;
  groupId?: string | null | undefined;
}

export interface NewLimit {
  metric: Metric;
  windowSec: number | null;
  mode: LimitMode;
  max: number;
  /** `*` glob over requested model names; null = the whole key. */
  model: string | null;
  /** Group limits only; default `pool`. */
  sharing?: LimitSharing | undefined;
}

export class VirtualKeyStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /** Returns the plaintext once; only its hash is stored. */
  create(input: NewKey, now: number): { key: VirtualKey; plaintext: string } {
    const { plaintext, hash, prefix } = generateVirtualKey();
    const id = randomUUID();
    this.#db
      .prepare(
        `INSERT INTO virtual_keys (id, name, key_hash, key_prefix, allowed_models, expires_at, enabled, group_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        input.name,
        hash,
        prefix,
        input.allowedModels ? JSON.stringify(input.allowedModels) : null,
        input.expiresAt ?? null,
        input.groupId ?? null,
        now,
      );
    return { key: this.get(id)!, plaintext };
  }

  /** The key behind a presented secret if it exists, is enabled and has not expired. */
  authenticate(plaintext: string, now: number): VirtualKey | null {
    const row = one<KeyRow>(
      this.#db.prepare(`${KEY_SELECT} WHERE k.key_hash = ?`),
      hashKey(plaintext),
    );
    if (!row || row.enabled !== 1) return null;
    if (row.expires_at !== null && row.expires_at <= now) return null;
    return toKey(row);
  }

  get(id: string): VirtualKey | undefined {
    const row = one<KeyRow>(this.#db.prepare(`${KEY_SELECT} WHERE k.id = ?`), id);
    return row && toKey(row);
  }

  list(): VirtualKey[] {
    return all<KeyRow>(this.#db.prepare(`${KEY_SELECT} ORDER BY k.created_at DESC`)).map(toKey);
  }

  update(
    id: string,
    patch: Partial<
      Pick<VirtualKey, "name" | "allowedModels" | "expiresAt" | "enabled" | "groupId">
    >,
  ): VirtualKey | undefined {
    const current = this.get(id);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    this.#db
      .prepare(
        "UPDATE virtual_keys SET name = ?, allowed_models = ?, expires_at = ?, enabled = ?, group_id = ? WHERE id = ?",
      )
      .run(
        next.name,
        next.allowedModels ? JSON.stringify(next.allowedModels) : null,
        next.expiresAt,
        next.enabled ? 1 : 0,
        next.groupId,
        id,
      );
    return this.get(id);
  }

  /** Replaces the secret in place (id, limits, usage history stay); the old secret stops working at once. */
  rotate(id: string): { key: VirtualKey; plaintext: string } | undefined {
    const { plaintext, hash, prefix } = generateVirtualKey();
    const changed = this.#db
      .prepare("UPDATE virtual_keys SET key_hash = ?, key_prefix = ? WHERE id = ?")
      .run(hash, prefix, id).changes;
    return changed > 0 ? { key: this.get(id)!, plaintext } : undefined;
  }

  delete(id: string): boolean {
    return this.#db.prepare("DELETE FROM virtual_keys WHERE id = ?").run(id).changes > 0;
  }

  addLimit(keyId: string, input: NewLimit, now: number): Limit {
    const id = randomUUID();
    this.#db
      .prepare(
        "INSERT INTO limits (id, key_id, metric, window_sec, mode, max_value, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, keyId, input.metric, input.windowSec, input.mode, input.max, input.model, now);
    return toLimit(one(this.#db.prepare("SELECT * FROM limits WHERE id = ?"), id)!);
  }

  getLimit(id: string): Limit | undefined {
    const row = one<Parameters<typeof toLimit>[0]>(
      this.#db.prepare("SELECT * FROM limits WHERE id = ?"),
      id,
    );
    return row && toLimit(row);
  }

  /** Replaces a limit's rule in place (key or group); usage history is untouched. */
  updateLimit(id: string, input: NewLimit): Limit | undefined {
    const changed = this.#db
      .prepare(
        "UPDATE limits SET metric = ?, window_sec = ?, mode = ?, max_value = ?, model = ?, sharing = ? WHERE id = ?",
      )
      .run(
        input.metric,
        input.windowSec,
        input.mode,
        input.max,
        input.model,
        input.sharing ?? "pool",
        id,
      ).changes;
    return changed > 0 ? this.getLimit(id) : undefined;
  }

  deleteLimit(id: string): boolean {
    return this.#db.prepare("DELETE FROM limits WHERE id = ?").run(id).changes > 0;
  }
}

export class KeyGroupStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  create(name: string, allowedModels: string[] | null, now: number): KeyGroup {
    const id = randomUUID();
    this.#db
      .prepare("INSERT INTO key_groups (id, name, allowed_models, created_at) VALUES (?, ?, ?, ?)")
      .run(id, name, allowedModels ? JSON.stringify(allowedModels) : null, now);
    return this.get(id)!;
  }

  update(
    id: string,
    patch: { name?: string | undefined; allowedModels?: string[] | null | undefined },
  ): KeyGroup | undefined {
    const current = this.get(id);
    if (!current) return undefined;
    const next = {
      name: patch.name ?? current.name,
      allowedModels:
        patch.allowedModels === undefined ? current.allowedModels : patch.allowedModels,
    };
    this.#db
      .prepare("UPDATE key_groups SET name = ?, allowed_models = ? WHERE id = ?")
      .run(next.name, next.allowedModels ? JSON.stringify(next.allowedModels) : null, id);
    return this.get(id);
  }

  /** Makes exactly `keyIds` the group's members: listed keys join (leaving any other group), the rest leave. */
  setMembers(id: string, keyIds: readonly string[]): void {
    transaction(this.#db, () => {
      this.#db.prepare("UPDATE virtual_keys SET group_id = NULL WHERE group_id = ?").run(id);
      const join = this.#db.prepare("UPDATE virtual_keys SET group_id = ? WHERE id = ?");
      for (const keyId of keyIds) join.run(id, keyId);
    });
  }

  get(id: string): KeyGroup | undefined {
    const row = one<GroupRow>(this.#db.prepare("SELECT * FROM key_groups WHERE id = ?"), id);
    return row && toGroup(row);
  }

  list(): KeyGroup[] {
    return all<GroupRow>(
      this.#db.prepare("SELECT * FROM key_groups ORDER BY name COLLATE NOCASE"),
    ).map(toGroup);
  }

  /** Member keys, newest first. */
  members(id: string): VirtualKey[] {
    return all<KeyRow>(
      this.#db.prepare(`${KEY_SELECT} WHERE k.group_id = ? ORDER BY k.created_at DESC`),
      id,
    ).map(toKey);
  }

  /** Its keys become ungrouped and keep their own limits; the group's limits go with it. */
  delete(id: string): boolean {
    return this.#db.prepare("DELETE FROM key_groups WHERE id = ?").run(id).changes > 0;
  }

  addLimit(groupId: string, input: NewLimit, now: number): Limit {
    const id = randomUUID();
    this.#db
      .prepare(
        "INSERT INTO limits (id, group_id, metric, window_sec, mode, max_value, model, sharing, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        id,
        groupId,
        input.metric,
        input.windowSec,
        input.mode,
        input.max,
        input.model,
        input.sharing ?? "pool",
        now,
      );
    return toLimit(one(this.#db.prepare("SELECT * FROM limits WHERE id = ?"), id)!);
  }
}

interface GroupRow {
  id: string;
  name: string;
  allowed_models: string | null;
  created_at: number;
}

const toGroup = (r: GroupRow): KeyGroup => ({
  id: r.id,
  name: r.name,
  allowedModels: r.allowed_models === null ? null : (JSON.parse(r.allowed_models) as string[]),
  createdAt: r.created_at,
});

export function isModelAllowed(key: VirtualKey, model: string): boolean {
  return (
    (key.allowedModels === null || matchesAny(key.allowedModels, model)) &&
    (key.groupAllowedModels === null || matchesAny(key.groupAllowedModels, model))
  );
}
