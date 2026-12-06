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
