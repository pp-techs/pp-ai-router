import { afterEach, describe, expect, it } from "vite-plus/test";
import { completion, createHarness, readJson, startUpstream } from "./harness.ts";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

/** Two keys: "alice" with two requests and a limit, "bob" with one. */
async function setup() {
  const upstream = await startUpstream(() => completion());
  closers.push(upstream.close);
  const h = createHarness();
  await h.addProvider("up", upstream.url, ["upstream-secret"]);
  const alice = await h.newKey({
    name: "alice",
    limits: [{ metric: "requests", window: "total", max: 2 }],
  });
  const bob = await h.newKey({ name: "bob" });
  await h.chat(alice.secret, { model: "up/small" });
  await h.chat(alice.secret, { model: "up/big" });
  await h.chat(bob.secret, { model: "up/bobs-model" });

  const me = async (secret: string | null, path: string) => {
    const res = await h.services.app.request(`/me${path}`, {
      headers: secret === null ? {} : { authorization: `Bearer ${secret}` },
    });
    return { status: res.status, headers: res.headers, json: await readJson(res) };
  };
  return { h, alice, bob, me };
}

describe("/me", () => {
  it("describes the key and its limits, even once a limit is used up", async () => {
    const { alice, me } = await setup();
    const res = await me(alice.secret, "/info");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.json).toMatchObject({
      name: "alice",
      allowed_models: null,
      expires_at: null,
      limits: [{ metric: "requests", window: "total", max: 2, used: 2 }],
    });
    expect(res.json).not.toHaveProperty("id");
    expect(res.json).not.toHaveProperty("key");
  });

  it("refuses missing, unknown, admin and disabled credentials", async () => {
    const { h, alice, me } = await setup();
    for (const secret of [null, "sk-pp-nope", "admin-token-for-tests-only"]) {
      expect((await me(secret, "/info")).status).toBe(401);
    }
    await h.admin("PATCH", `/keys/${alice.id}`, { enabled: false });
    expect((await me(alice.secret, "/usage")).status).toBe(401);
  });

  it("does not let a virtual key into the admin API", async () => {
    const { h, alice } = await setup();
    const res = await h.services.app.request("/admin/usage", {
      headers: { authorization: `Bearer ${alice.secret}` },
    });
    expect(res.status).toBe(401);
  });

  it("only ever returns the caller's own usage, whatever the query asks for", async () => {
    const { alice, bob, me } = await setup();
    const query = `?since=0&key_id=${bob.id}&provider_id=elsewhere&credential_id=x`;

    const events = await me(alice.secret, `/usage${query}`);
    expect(events.json.data.map((e: any) => e.model)).toEqual(["up/big", "up/small"]);

    const summary = await me(alice.secret, `/usage/summary${query}`);
    expect(summary.json.data.map((r: any) => r.group).sort()).toEqual(["up/big", "up/small"]);

    const timeline = await me(alice.secret, `/usage/timeline${query}&bucket_ms=60000`);
    expect(timeline.json.data).toMatchObject([{ requests: 2, input_tokens: 200 }]);
  });

  it("keeps upstream details out of the answer and out of search", async () => {
    const { alice, me } = await setup();
    const [event] = (await me(alice.secret, "/usage")).json.data;
    for (const field of ["key_id", "provider_id", "credential_id", "upstream_model"]) {
      expect(event).not.toHaveProperty(field);
    }
    expect(["known", "unknown"]).toContain(event.price_source);
    for (const group of ["key", "provider"]) {
      expect((await me(alice.secret, `/usage/summary?group_by=${group}`)).status).toBe(400);
      const timeline = await me(alice.secret, `/usage/timeline?bucket_ms=60000&group_by=${group}`);
      expect(timeline.status).toBe(400);
    }
  });

  it("searches the requested model name, never the upstream one behind an alias", async () => {
    const { h, alice, me } = await setup();
    await h.admin("PUT", "/aliases/fast", { targets: [{ provider: "up", model: "secret-model" }] });
    const carol = await h.newKey({ name: "carol" });
    await h.chat(carol.secret, { model: "fast" });

    expect((await me(carol.secret, "/usage?q=fas")).json.data).toHaveLength(1);
    expect((await me(carol.secret, "/usage?q=secret")).json.data).toHaveLength(0);
    expect((await me(alice.secret, "/usage?q=big")).json.data).toHaveLength(1);
  });
});
