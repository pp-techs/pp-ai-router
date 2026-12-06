import { describe, expect, it } from "vite-plus/test";
import { createHarness } from "./harness.ts";

describe("key groups admin API", () => {
  it("creates, lists, renames and deletes a group, freeing its keys on delete", async () => {
    const h = createHarness();
    const created = await h.admin("POST", "/key-groups", {
      name: "Team A",
      limits: [{ metric: "usd", window: "1d", max: 5 }],
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      name: "Team A",
      key_ids: [],
      limits: [{ scope: "group", metric: "usd", window: "1d", max: 5, used: 0 }],
    });
    const id = created.json.id;

    const key = await h.newKey({ group_id: id });
    expect((await h.admin("GET", `/keys/${key.id}`)).json.group_id).toBe(id);
    expect((await h.admin("GET", `/key-groups/${id}`)).json.key_ids).toEqual([key.id]);

    expect((await h.admin("PATCH", `/key-groups/${id}`, { name: "Team B" })).json.name).toBe(
      "Team B",
    );
    expect((await h.admin("GET", "/key-groups")).json.data).toHaveLength(1);

    const added = await h.admin("POST", `/key-groups/${id}/limits`, {
      metric: "requests",
      window: "1h",
      max: 10,
    });
    expect(added.status).toBe(201);
    expect((await h.admin("DELETE", `/limits/${added.json.id}`)).status).toBe(204);

    expect((await h.admin("DELETE", `/key-groups/${id}`)).status).toBe(204);
    expect((await h.admin("GET", `/keys/${key.id}`)).json.group_id).toBeNull();
    expect((await h.admin("GET", `/key-groups/${id}`)).status).toBe(404);
  });

  it("rejects duplicate names, unknown groups and bad limits", async () => {
    const h = createHarness();
    await h.admin("POST", "/key-groups", { name: "dup" });
    expect((await h.admin("POST", "/key-groups", { name: "DUP" })).status).toBe(409);
    expect((await h.admin("POST", "/keys", { name: "k", group_id: "nope" })).status).toBe(400);
    const key = await h.newKey();
    expect((await h.admin("PATCH", `/keys/${key.id}`, { group_id: "nope" })).status).toBe(400);
    expect(
      (
        await h.admin("POST", "/key-groups", {
          name: "bad",
          limits: [{ metric: "usd", window: "5x", max: 1 }],
        })
      ).status,
    ).toBe(400);
    // Nothing is written when a limit is invalid.
    expect((await h.admin("GET", "/key-groups")).json.data).toHaveLength(1);
  });
});

describe("key group management", () => {
  it("sets membership in bulk and creates a group with keys", async () => {
    const h = createHarness();
    const a = await h.newKey();
    const b = await h.newKey();
    const c = await h.newKey();
    const g = (await h.admin("POST", "/key-groups", { name: "g", key_ids: [a.id, b.id] })).json;
    expect(g.key_ids.sort()).toEqual([a.id, b.id].sort());

    const set = await h.admin("PUT", `/key-groups/${g.id}/members`, { key_ids: [b.id, c.id] });
    expect(set.json.key_ids.sort()).toEqual([b.id, c.id].sort());
    expect((await h.admin("GET", `/keys/${a.id}`)).json.group).toBeNull();
    expect((await h.admin("GET", `/keys/${c.id}`)).json.group).toMatchObject({ id: g.id });

    expect(
      (await h.admin("PUT", `/key-groups/${g.id}/members`, { key_ids: ["nope"] })).status,
    ).toBe(400);
    expect((await h.admin("GET", `/key-groups/${g.id}`)).json.key_ids).toHaveLength(2);
  });

  it("edits a limit in place, keeping its usage", async () => {
    const h = createHarness();
    const g = (
      await h.admin("POST", "/key-groups", {
        name: "g",
        limits: [{ metric: "requests", window: "1d", max: 5, sharing: "each" }],
      })
    ).json;
    const id = g.limits[0].id;
    const edited = await h.admin("PATCH", `/limits/${id}`, { max: 9, sharing: "pool" });
    expect(edited.json).toMatchObject({ id, max: 9, sharing: "pool", window: "1d" });
    expect((await h.admin("PATCH", `/limits/${id}`, { window: "5x" })).status).toBe(400);
    expect((await h.admin("PATCH", `/limits/nope`, { max: 1 })).status).toBe(404);

    const key = await h.newKey({ limits: [{ metric: "usd", window: "1h", max: 1 }] });
    const keyLimit = (await h.admin("GET", `/keys/${key.id}`)).json.limits[0].id;
    expect((await h.admin("PATCH", `/limits/${keyLimit}`, { max: 2 })).json.max).toBe(2);
    expect((await h.admin("PATCH", `/limits/${keyLimit}`, { sharing: "each" })).status).toBe(400);
  });

  it("applies a group's allowed models on top of the key's and exposes the group on the key", async () => {
    const h = createHarness();
    const g = (
      await h.admin("POST", "/key-groups", {
        name: "g",
        allowed_models: ["acme/*"],
        limits: [{ metric: "requests", window: "total", max: 4 }],
      })
    ).json;
    const key = await h.newKey({ group_id: g.id, allowed_models: ["acme/a", "other/x"] });
    const view = (await h.admin("GET", `/keys/${key.id}`)).json;
    expect(view).toMatchObject({
      group: { id: g.id, name: "g" },
      group_allowed_models: ["acme/*"],
      group_limits: [{ scope: "group", max: 4 }],
    });
    // Must satisfy both lists: other/x passes the key but not the group.
    expect((await h.chat(key.secret, { model: "other/x" })).status).toBe(403);
    expect((await h.chat(key.secret, { model: "acme/b" })).status).toBe(403);
    expect((await h.chat(key.secret, { model: "acme/a" })).status).not.toBe(403);

    const patched = await h.admin("PATCH", `/key-groups/${g.id}`, { allowed_models: null });
    expect(patched.json.allowed_models).toBeNull();
    expect((await h.chat(key.secret, { model: "other/x" })).status).not.toBe(403);
  });
});
