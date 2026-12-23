import { afterEach, describe, expect, it } from "vite-plus/test";
import { all } from "../src/db/database.ts";
import {
  completion,
  createHarness,
  readJson,
  sse,
  startUpstream,
  type Harness,
} from "./harness.ts";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function upstream(handler: Parameters<typeof startUpstream>[0]) {
  const u = await startUpstream(handler);
  closers.push(u.close);
  return u;
}

interface Bucket {
  ts: number;
  requests: number;
  input_tokens: number;
}

/** $10 per 1M tokens in and out, so cost = tokens / 100_000. */
const price = (h: ReturnType<typeof createHarness>, model: string) =>
  h.admin("PUT", "/pricing/overrides", { model, input_per_1m: 10, output_per_1m: 10 });

describe("request lifecycle", () => {
  it("routes an aliased model, rewrites the model name, and bills from the price override", async () => {
    const up = await upstream(() => completion({ prompt_tokens: 100, completion_tokens: 50 }));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    await h.admin("PUT", "/aliases/smart", {
      targets: [{ provider: "acme", model: "acme-large" }],
    });
    await price(h, "acme/acme-large");
    const key = await h.newKey();

    const res = await h.chat(key.secret, { model: "smart" });
    expect(res.status).toBe(200);
    expect((await readJson(res)).choices[0].message.content).toBe("hi");
    expect(up.calls[0]!.body.model).toBe("acme-large");

    const events = (await h.admin("GET", `/usage?key_id=${key.id}`)).json.data;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      model: "smart",
      upstream_model: "acme-large",
      input_tokens: 100,
      output_tokens: 50,
      status: "ok",
      price_source: "override",
    });
    expect(events[0].cost_usd).toBeCloseTo(150 / 100_000, 10);
  });

  it("buckets usage over time, aligned to the bucket size and scoped to a key", async () => {
    const up = await upstream(() => completion({ prompt_tokens: 100, completion_tokens: 50 }));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    await price(h, "acme/m");
    const a = await h.newKey({ name: "a" });
    const b = await h.newKey({ name: "b" });
    const HOUR = 3_600_000;
    const start = Math.floor(h.clock.now / HOUR) * HOUR;

    h.clock.now = start + 5 * 60_000;
    await h.chat(a.secret, { model: "acme/m" });
    await h.chat(b.secret, { model: "acme/m" });
    h.clock.now = start + 2 * HOUR + 1000;
    await h.chat(a.secret, { model: "acme/m" });

    const all = (await h.admin("GET", `/usage/timeline?since=${start}&bucket_ms=${HOUR}`)).json;
    expect(all.data.map((r: Bucket) => [r.ts, r.requests, r.input_tokens])).toEqual([
      [start, 2, 200],
      [start + 2 * HOUR, 1, 100],
    ]);
    expect(all.data[0].cost_usd).toBeCloseTo(300 / 100_000, 10);

    const scoped = (
      await h.admin("GET", `/usage/timeline?since=${start}&bucket_ms=${HOUR}&key_id=${b.id}`)
    ).json;
    expect(scoped.data.map((r: Bucket) => [r.ts, r.requests])).toEqual([[start, 1]]);

    const grouped = (
      await h.admin("GET", `/usage/timeline?since=${start}&bucket_ms=${HOUR}&group_by=key`)
    ).json;
    expect(
      grouped.data
        .map((r: Bucket & { group: string }) => [r.ts, r.group, r.requests])
        .sort((x: unknown[], y: unknown[]) => String(x).localeCompare(String(y))),
    ).toEqual(
      [
        [start, a.id, 1],
        [start, b.id, 1],
        [start + 2 * HOUR, a.id, 1],
      ].sort((x, y) => String(x).localeCompare(String(y))),
    );
    expect(
      (await h.admin("GET", `/usage/timeline?since=${start}&bucket_ms=${HOUR}&group_by=nope`))
        .status,
    ).toBe(400);

    expect((await h.admin("GET", "/usage/timeline?bucket_ms=5")).status).toBe(400);
    expect((await h.admin("GET", "/usage/timeline")).status).toBe(400);
  });

  it("filters the ledger, summary and timeline by status, traffic, price, model and time", async () => {
    const h = createHarness();
    const key = await h.newKey();
    const t0 = h.clock.now;
    const insert = (
      id: number,
      row: {
        ts: number;
        provider: string;
        model: string;
        upstream: string;
        cost: number;
        price: string;
        stream: 0 | 1;
        status: "ok" | "aborted" | "error" | "no_usage";
      },
    ) =>
      h.services.db
        .prepare(
          `INSERT INTO usage_events (id, ts, key_id, provider_id, credential_id, model, upstream_model,
             input_tokens, output_tokens, cached_tokens, cache_write_tokens, reasoning_tokens,
             cost_usd, price_source, stream, status, latency_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, 10, 5, 0, 0, 0, ?, ?, ?, ?, 10)`,
        )
        .run(
          id,
          row.ts,
          key.id,
          row.provider,
          "cred-1",
          row.model,
          row.upstream,
          row.cost,
          row.price,
          row.stream,
          row.status,
        );

    insert(1, {
      ts: t0,
      provider: "acme",
      model: "acme/alpha",
      upstream: "alpha",
      cost: 0.01,
      price: "override",
      stream: 0,
      status: "ok",
    });
    insert(2, {
      ts: t0 + 1000,
      provider: "cheap",
      model: "cheap/beta",
      upstream: "beta",
      cost: 0,
      price: "unknown",
      stream: 1,
      status: "error",
    });
    insert(3, {
      ts: t0 + 2000,
      provider: "acme",
      model: "other/delta",
      upstream: "gamma",
      cost: 0.02,
      price: "override",
      stream: 1,
      status: "aborted",
    });

    const ids = async (qs: string) =>
      (await h.admin("GET", `/usage?${qs}`)).json.data.map((e: { id: number }) => e.id);

    expect(await ids("status=error")).toEqual([2]);
    expect(await ids("status=error,aborted")).toEqual([3, 2]);
    expect(await ids("stream=1")).toEqual([3, 2]);
    expect(await ids("unpriced=1")).toEqual([2]);
    expect(await ids("q=alp")).toEqual([1]);
    expect(await ids("q=gamma")).toEqual([3]);
    expect(await ids(`since=${t0 + 1500}`)).toEqual([3]);
    expect(await ids("provider_id=acme&status=aborted")).toEqual([3]);
    expect(await ids(`since=${t0}&until=${t0 + 1000}`)).toEqual([1]);

    expect((await h.admin("GET", "/usage?status=nope")).status).toBe(400);
    expect((await h.admin("GET", "/usage?stream=2")).status).toBe(400);
    expect((await h.admin("GET", "/usage?since=-1")).status).toBe(400);

    const summary = (
      await h.admin("GET", `/usage/summary?group_by=provider&since=${t0}&status=error`)
    ).json;
    expect(summary.data).toEqual([
      {
        group: "cheap",
        requests: 1,
        input_tokens: 10,
        output_tokens: 5,
        cost_usd: 0,
        unpriced_requests: 1,
        cached_tokens: 0,
        reasoning_tokens: 0,
        failed_requests: 1,
        avg_latency_ms: 10,
        max_latency_ms: 10,
      },
    ]);

    const bucket = Math.floor((t0 + 1000) / 60_000) * 60_000;
    const timeline = (
      await h.admin("GET", `/usage/timeline?since=${t0}&bucket_ms=60000&status=error&q=beta`)
    ).json;
    expect(timeline.data).toEqual([
      {
        ts: bucket,
        requests: 1,
        input_tokens: 10,
        output_tokens: 5,
        cost_usd: 0,
        failed_requests: 1,
      },
    ]);
  });

  it("addresses a provider directly with provider/model", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();
    expect((await h.chat(key.secret, { model: "acme/some-model" })).status).toBe(200);
    expect(up.calls[0]!.body.model).toBe("some-model");
  });

  it("cools a key only briefly after a concurrency-limit 403, unlike any other 403", async () => {
    let message = "You've reached your concurrent request limit. Please wait and try again.";
    let refuse = true;
    const up = await upstream(() =>
      refuse ? Response.json({ error: { message } }, { status: 403 }) : completion(),
    );
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();
    const call = () => h.chat(key.secret, { model: "acme/m" });

    expect((await call()).status).toBe(502);
    refuse = false;
    h.clock.now += 6_000;
    expect((await call()).status).toBe(200);

    refuse = true;
    // A billing clause far down the body still rules the burst reading out.
    message = `Concurrent request limit reached.${" ".repeat(600)}Billing credits exhausted.`;
    expect((await call()).status).toBe(502);
    refuse = false;
    h.clock.now += 6_000;
    expect((await call()).status).not.toBe(200);
    expect(up.calls).toHaveLength(3);
  });

  it("rejects missing keys, disallowed models and unknown models with distinct errors", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey({ allowed_models: ["acme/cheap-*"] });

    expect((await h.chat("sk-pp-nope", { model: "acme/cheap-1" })).status).toBe(401);
    const denied = await h.chat(key.secret, { model: "acme/expensive" });
    expect(denied.status).toBe(403);
    expect((await readJson(denied)).error.code).toBe("model_not_allowed");
    const open = await h.newKey();
    expect((await h.chat(open.secret, { model: "ghost/model" })).status).toBe(404);
    expect(up.calls).toHaveLength(0);
  });

  it("refuses a disabled model, falls back past it inside an alias, and routes to it again once enabled", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    await h.admin("PUT", "/aliases/smart", {
      targets: [
        { provider: "acme", model: "primary" },
        { provider: "acme", model: "fallback" },
      ],
    });
    await h.admin("PUT", "/aliases/only-primary", {
      targets: [{ provider: "acme", model: "primary" }],
    });
    const key = await h.newKey();
    await h.admin("PATCH", "/models/acme/primary", { enabled: false });

    const direct = await h.chat(key.secret, { model: "acme/primary" });
    expect(direct.status).toBe(404);
    expect((await readJson(direct)).error).toMatchObject({
      code: "model_not_found",
      message: 'Model "acme/primary" is disabled.',
    });
    expect((await h.chat(key.secret, { model: "only-primary" })).status).toBe(404);
    expect(up.calls).toHaveLength(0);

    expect((await h.chat(key.secret, { model: "smart" })).status).toBe(200);
    expect(up.calls.map((c) => c.body.model)).toEqual(["fallback"]);

    await h.admin("PATCH", "/models/acme/primary", { enabled: true });
    expect((await h.chat(key.secret, { model: "acme/primary" })).status).toBe(200);
    expect(up.calls.map((c) => c.body.model)).toEqual(["fallback", "primary"]);
  });

  it("does not accept a disabled or expired key", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const expiring = await h.newKey({ expires_at: h.clock.now + 1000 });
    const disabled = await h.newKey();
    await h.admin("PATCH", `/keys/${disabled.id}`, { enabled: false });

    expect((await h.chat(expiring.secret, { model: "acme/m" })).status).toBe(200);
    h.clock.now += 2000;
    expect((await h.chat(expiring.secret, { model: "acme/m" })).status).toBe(401);
    expect((await h.chat(disabled.secret, { model: "acme/m" })).status).toBe(401);
  });

  it("rotates a key's secret in place, keeping its id and limits", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey({ limits: [{ metric: "requests", window: "total", max: 5 }] });

    const rotated = await h.admin("POST", `/keys/${key.id}/rotate`);
    expect(rotated.status).toBe(200);
    expect(rotated.json).toMatchObject({ id: key.id, limits: [{ metric: "requests", max: 5 }] });
    expect(rotated.json.key).not.toBe(key.secret);

    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(401);
    expect((await h.chat(rotated.json.key, { model: "acme/m" })).status).toBe(200);
    expect((await h.admin("POST", "/keys/ghost/rotate")).status).toBe(404);
  });

  it("passes an upstream 4xx through without penalising the credential", async () => {
    const up = await upstream((_c, n) =>
      n === 1 ? Response.json({ error: { message: "bad param" } }, { status: 400 }) : completion(),
    );
    const h = createHarness();
    const [cred] = await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();

    const bad = await h.chat(key.secret, { model: "acme/m" });
    expect(bad.status).toBe(400);
    expect((await readJson(bad)).error.message).toBe("bad param");
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
    const list = (await h.admin("GET", "/providers/acme/credentials")).json.data;
    expect(list.find((c: any) => c.id === cred)).toMatchObject({ status: "active", fail_count: 0 });
  });
});

describe("credential selection", () => {
  it("round-robins across a provider's credentials", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1", "k2"], { key_strategy: "round_robin" });
    const key = await h.newKey();
    for (let i = 0; i < 4; i++) await h.chat(key.secret, { model: "acme/m" });
    expect(up.calls.map((c) => c.secret).sort()).toEqual(["k1", "k1", "k2", "k2"]);
    expect(new Set(up.calls.slice(0, 2).map((c) => c.secret)).size).toBe(2);
  });

  it("honours weights", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    const [a] = await h.addProvider("acme", up.url, ["k1", "k2"], { key_strategy: "weighted" });
    await h.admin("PATCH", `/credentials/${a}`, { weight: 3 });
    const key = await h.newKey();
    for (let i = 0; i < 8; i++) await h.chat(key.secret, { model: "acme/m" });
    expect(up.calls.filter((c) => c.secret === "k1")).toHaveLength(6);
    expect(up.calls.filter((c) => c.secret === "k2")).toHaveLength(2);
  });

  it("fill_first sticks to the lowest priority until it fails", async () => {
    const up = await upstream((c) =>
      c.secret === "k1" ? new Response("down", { status: 503 }) : completion(),
    );
    const h = createHarness();
    const [first, second] = await h.addProvider("acme", up.url, ["k1", "k2"], {
      key_strategy: "fill_first",
    });
    await h.admin("PATCH", `/credentials/${first}`, { priority: 1 });
    await h.admin("PATCH", `/credentials/${second}`, { priority: 2 });
    const key = await h.newKey();

    const res = await h.chat(key.secret, { model: "acme/m" }); // k1 fails -> retried on k2
    expect(res.status).toBe(200);
    expect(up.calls.map((c) => c.secret)).toEqual(["k1", "k2"]);
    await h.chat(key.secret, { model: "acme/m" }); // k1 cooling down, straight to k2
    expect(up.calls.map((c) => c.secret)).toEqual(["k1", "k2", "k2"]);
  });

  it("keeps a session on one credential when the provider is sticky", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1", "k2", "k3"], {
      key_strategy: "round_robin",
      sticky_ttl_sec: 60,
    });
    const key = await h.newKey();
    for (let i = 0; i < 4; i++)
      await h.chat(key.secret, { model: "acme/m" }, { "x-session-id": "conv-1" });
    expect(new Set(up.calls.map((c) => c.secret)).size).toBe(1);
    h.clock.now += 61_000; // TTL elapsed: free to move
    await h.chat(key.secret, { model: "acme/m" }, { "x-session-id": "conv-1" });
    expect(up.calls).toHaveLength(5);
  });

  it("restricts a credential to the models it is allowed to serve", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    const [a] = await h.addProvider("acme", up.url, ["k1", "k2"]);
    await h.admin("PATCH", `/credentials/${a}`, { models: ["gpt-*"] });
    const key = await h.newKey();
    for (let i = 0; i < 3; i++) await h.chat(key.secret, { model: "acme/claude-x" });
    expect(new Set(up.calls.map((c) => c.secret))).toEqual(new Set(["k2"]));
  });

  it("enforces a per-credential requests-per-minute cap", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    const [a] = await h.addProvider("acme", up.url, ["k1"]);
    await h.admin("PATCH", `/credentials/${a}`, { rpm_limit: 2 });
    const key = await h.newKey();
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(503);
    h.clock.now += 61_000;
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
  });
});

describe("failure handling", () => {
  it("fails over on 429, honours Retry-After, and brings the credential back afterwards", async () => {
    const up = await upstream((c) =>
      c.secret === "k1"
        ? new Response("slow down", { status: 429, headers: { "retry-after": "120" } })
        : completion(),
    );
    const h = createHarness();
    const [a] = await h.addProvider("acme", up.url, ["k1", "k2"], { key_strategy: "fill_first" });
    await h.admin("PATCH", `/credentials/${a}`, { priority: -1 }); // k1 first, deterministically
    const key = await h.newKey();

    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
    const [cred] = (await h.admin("GET", "/providers/acme/credentials")).json.data.filter(
      (c: any) => c.id === a,
    );
    expect(cred.cooldown_until).toBe(h.clock.now + 120_000);

    await h.chat(key.secret, { model: "acme/m" });
    expect(up.calls.filter((c) => c.secret === "k1")).toHaveLength(1); // skipped while cooling down
    h.clock.now += 121_000;
    await h.chat(key.secret, { model: "acme/m" });
    expect(up.calls.filter((c) => c.secret === "k1")).toHaveLength(2); // half-open probe
  });

  it("retires a credential on 401 and keeps it out of rotation until its secret is replaced", async () => {
    const up = await upstream((c) =>
      c.secret === "k1" ? new Response("no", { status: 401 }) : completion(),
    );
    const h = createHarness();
    const [a] = await h.addProvider("acme", up.url, ["k1", "k2"], { key_strategy: "fill_first" });
    await h.admin("PATCH", `/credentials/${a}`, { priority: -1 });
    const key = await h.newKey();

    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
    await h.chat(key.secret, { model: "acme/m" });
    expect(up.calls.filter((c) => c.secret === "k1")).toHaveLength(1);
    const dead = (await h.admin("GET", "/providers/acme/credentials")).json.data.find(
      (c: any) => c.id === a,
    );
    expect(dead.status).toBe("dead");

    await h.admin("PATCH", `/credentials/${a}`, { secret: "k1-new" });
    await h.chat(key.secret, { model: "acme/m" });
    expect(up.calls.at(-1)!.secret).toBe("k1-new");
  });

  it("falls back to the next alias target when a provider is exhausted", async () => {
    const bad = await upstream(() => new Response("boom", { status: 500 }));
    const good = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("primary", bad.url, ["p1", "p2"]);
    await h.addProvider("backup", good.url, ["b1"]);
    await h.admin("PUT", "/aliases/chat", {
      targets: [
        { provider: "primary", model: "m" },
        { provider: "backup", model: "m2" },
      ],
    });
    const key = await h.newKey();

    const res = await h.chat(key.secret, { model: "chat" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-router-provider")).toBe("backup");
    expect(bad.calls).toHaveLength(2); // both primary credentials were tried
    expect(good.calls[0]!.body.model).toBe("m2");
  });

  it("returns 502 with the upstream status when every attempt fails, and 503 + Retry-After when nothing is available", async () => {
    const up = await upstream(() => new Response("kaput", { status: 500 }));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();

    const first = await h.chat(key.secret, { model: "acme/m" });
    expect(first.status).toBe(502);
    expect((await readJson(first)).error).toMatchObject({
      code: "upstream_error",
      upstream_status: 500,
    });

    const second = await h.chat(key.secret, { model: "acme/m" });
    expect(second.status).toBe(503);
    expect(Number(second.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("shares one deadline across credential retries and returns a clean 504, not a stacked timeout", async () => {
    const h = createHarness({ UPSTREAM_TIMEOUT_MS: 50 });
    // Simulates real elapsed time: by the time the first credential's 50ms wall-clock abort fires,
    // the fake clock the pipeline reads for its deadline check has already moved past it too.
    const up = await upstream(() => {
      h.clock.now += 50;
      return new Promise<Response>(() => {}); // never resolves
    });
    await h.addProvider("acme", up.url, ["k1", "k2"]);
    const key = await h.newKey();

    const res = await h.chat(key.secret, { model: "acme/m" });

    expect(res.status).toBe(504);
    expect((await readJson(res)).error.code).toBe("upstream_timeout");
    // The second credential must not get its own fresh 50ms window stacked on top of the first.
    expect(up.calls).toHaveLength(1);
  });
});

describe("streaming", () => {
  const chunks = [
    'data: {"choices":[{"delta":{"content":"he"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"llo"}}]}\n\n',
    'data: {"choices":[],"usage":{"prompt_tokens":200,"completion_tokens":20,"prompt_tokens_details":{"cached_tokens":100}}}\n\n',
    "data: [DONE]\n\n",
  ];

  it("passes bytes through, asks upstream for usage, and accounts for it when the stream ends", async () => {
    const up = await upstream(() => sse(chunks));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    await h.admin("PUT", "/pricing/overrides", {
      model: "acme/m",
      input_per_1m: 10,
      output_per_1m: 20,
      cache_read_per_1m: 1,
    });
    const key = await h.newKey();

    const res = await h.chat(key.secret, { model: "acme/m", stream: true });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(await res.text()).toBe(chunks.join(""));
    expect(up.calls[0]!.body.stream_options).toEqual({ include_usage: true });

    const [event] = (await h.admin("GET", `/usage?key_id=${key.id}`)).json.data;
    expect(event).toMatchObject({
      stream: 1,
      status: "ok",
      input_tokens: 200,
      cached_tokens: 100,
      output_tokens: 20,
    });
    expect(event.cost_usd).toBeCloseTo(100 * 10e-6 + 100 * 1e-6 + 20 * 20e-6, 10);
  });

  it("keeps a client's own stream_options and records no_usage when upstream never reports it", async () => {
    const up = await upstream(() => sse([chunks[0]!, "data: [DONE]\n\n"]));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();

    const res = await h.chat(key.secret, {
      model: "acme/m",
      stream: true,
      stream_options: { foo: 1 },
    });
    await res.text();
    expect(up.calls[0]!.body.stream_options).toEqual({ foo: 1, include_usage: true });
    const [event] = (await h.admin("GET", `/usage?key_id=${key.id}`)).json.data;
    expect(event.status).toBe("no_usage");
  });

  it("records an aborted event and frees the credential when the client disconnects", async () => {
    const up = await upstream(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(chunks[0]));
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const h = createHarness();
    const [cred] = await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();

    const res = await h.chat(key.secret, { model: "acme/m", stream: true });
    const reader = res.body!.getReader();
    await reader.read();
    expect(h.services.pool.snapshot(cred!).inflight).toBe(1);
    await reader.cancel();
    expect(h.services.pool.snapshot(cred!).inflight).toBe(0);
    const [event] = (await h.admin("GET", `/usage?key_id=${key.id}`)).json.data;
    expect(event.status).toBe("aborted");
    expect((await gatewayLogs(h))[0]).toMatchObject({ status: "failure", status_code: 499 });
  });

  /** Upstream sends `sent` and then keeps the connection open; the client reads it and hangs up. */
  async function hangUpAfter(sent: string[], body: Record<string, unknown> = {}) {
    const up = await upstream(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(sent.join("")));
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();
    const res = await h.chat(key.secret, { model: "acme/m", stream: true, ...body });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    for (let text = ""; text.length < sent.join("").length;) {
      text += decoder.decode((await reader.read()).value, { stream: true });
    }
    await reader.cancel();
    const [event] = (await h.admin("GET", `/usage?key_id=${key.id}`)).json.data;
    return { event, log: (await gatewayLogs(h))[0] };
  }

  const finishChunk = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n';

  it("counts a client that hangs up after [DONE] as ok, though upstream kept the stream open", async () => {
    const { event, log } = await hangUpAfter(chunks);
    expect(event).toMatchObject({ status: "ok", input_tokens: 200, output_tokens: 20 });
    expect(log).toMatchObject({ status: "success", status_code: 200 });
  });

  it("counts a finished answer with its usage as ok even before [DONE]", async () => {
    const { event } = await hangUpAfter([chunks[0]!, finishChunk, chunks[2]!]);
    expect(event.status).toBe("ok");
  });

  it("waits for every requested choice to finish", async () => {
    const choice = (index: number, reason: string | null) =>
      `data: {"choices":[{"index":${index},"delta":{},"finish_reason":${JSON.stringify(reason)}}],"usage":{"prompt_tokens":5,"completion_tokens":1}}\n\n`;
    const half = await hangUpAfter([choice(1, null), choice(0, "stop")], { n: 2 });
    expect(half.event.status).toBe("aborted");
    const all = await hangUpAfter([choice(0, "stop"), choice(1, "stop")], { n: 2 });
    expect(all.event.status).toBe("ok");
  });

  it("calls it an error when upstream breaks while the client still waits, finished or not", async () => {
    const up = await upstream(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(chunks[0]! + finishChunk + chunks[2]!));
              setTimeout(() => controller.error(new Error("boom")), 100);
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();

    const res = await h.chat(key.secret, { model: "acme/m", stream: true });
    await expect(res.text()).rejects.toThrow();
    const [event] = (await h.admin("GET", `/usage?key_id=${key.id}`)).json.data;
    expect(event.status).toBe("error");
  });

  it("still calls it aborted when usage arrived but the answer had not finished", async () => {
    // Some upstreams report running usage on every chunk, so usage alone proves nothing.
    const running =
      'data: {"choices":[{"delta":{"content":"he"},"finish_reason":null}],"usage":{"prompt_tokens":5,"completion_tokens":1}}\n\n';
    const { event, log } = await hangUpAfter([running]);
    expect(event).toMatchObject({ status: "aborted", output_tokens: 1 });
    expect(log.status_code).toBe(499);
  });
});

async function gatewayLogs(h: Harness) {
  const { json } = await h.admin("GET", "/audit-logs?action=gateway.request");
  return (json.data as any[]).map((log) => ({ ...log, details: JSON.parse(log.details) }));
}

describe("failed requests in the audit log", () => {
  const request = (h: Harness, secret: string, signal: AbortSignal) =>
    h.services.app.request("/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "acme/m", messages: [{ role: "user", content: "hi" }] }),
      signal,
    });

  /** A 200 whose body never finishes, or breaks off when `breakAfterMs` is given. */
  const stalledBody = (breakAfterMs?: number) =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(" "));
          if (breakAfterMs !== undefined)
            setTimeout(() => controller.error(new Error("boom")), breakAfterMs);
        },
      }),
      { headers: { "content-type": "application/json" } },
    );

  async function setup(handler: Parameters<typeof upstream>[0]) {
    const up = await upstream(handler);
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();
    return { h, up, key };
  }

  it("tells a client that gave up on a non-stream body apart from an upstream that broke", async () => {
    const gone = await setup(() => stalledBody());
    const controller = new AbortController();
    const pending = request(gone.h, gone.key.secret, controller.signal);
    setTimeout(() => controller.abort(), 200);
    expect((await pending).status).toBe(499);
    expect((await gatewayLogs(gone.h))[0]).toMatchObject({
      status_code: 499,
      details: { status: "aborted" },
    });

    const broken = await setup(() => stalledBody(100));
    const res = await broken.h.chat(broken.key.secret, { model: "acme/m" });
    expect(res.status).toBe(502);
    const [log] = await gatewayLogs(broken.h);
    expect(log).toMatchObject({ status_code: 502, details: { status: "error" } });
    expect(log.details.error).toEqual(expect.any(String));
  });

  it("records the 502 and the 503 that follow when no upstream attempt works", async () => {
    const { h, key } = await setup(() => new Response("kaput", { status: 500 }));
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(502);
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(503);

    const [unavailable, failed] = await gatewayLogs(h);
    expect(failed).toMatchObject({
      actor: key.id,
      target_id: "acme/m",
      status: "failure",
      status_code: 502,
      details: { provider_id: "acme", error: "upstream_error", upstream_status: 500 },
    });
    expect(unavailable).toMatchObject({
      status_code: 503,
      details: { provider_id: "acme", error: "no_available_credential" },
    });
    // Nothing was served, so nothing lands in the ledger or counts against a limit.
    expect((await h.admin("GET", `/usage?key_id=${key.id}`)).json.data).toHaveLength(0);
  });

  it("records 499, not 502, when the client leaves while an upstream error body is read", async () => {
    const { h, key } = await setup(
      () => new Response(new ReadableStream({ start() {} }), { status: 500 }),
    );
    const controller = new AbortController();
    const pending = request(h, key.secret, controller.signal);
    setTimeout(() => controller.abort(), 200);
    await pending;
    expect((await gatewayLogs(h))[0]).toMatchObject({
      status_code: 499,
      details: { error: "client_closed_request", status: "aborted" },
    });
  });

  it("attributes the 502 to the target that answered, not one it could not try", async () => {
    const bad = await upstream(() => new Response("kaput", { status: 500 }));
    const h = createHarness();
    const [cred] = await h.addProvider("first", bad.url, ["k1"]);
    await h.addProvider("second", bad.url, []);
    await h.admin("PUT", "/aliases/pair", {
      targets: [
        { provider: "first", model: "a" },
        { provider: "second", model: "b" },
      ],
    });
    const key = await h.newKey();

    expect((await h.chat(key.secret, { model: "pair" })).status).toBe(502);
    expect((await gatewayLogs(h))[0]!.details).toMatchObject({
      provider_id: "first",
      upstream_model: "a",
      credential_id: cred,
      upstream_status: 500,
    });
  });

  it("records a 504 when the upstream deadline passes", async () => {
    const h = createHarness({ UPSTREAM_TIMEOUT_MS: 50 });
    const up = await upstream(() => {
      h.clock.now += 50;
      return new Promise<Response>(() => {});
    });
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();

    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(504);
    expect((await gatewayLogs(h))[0]).toMatchObject({
      status_code: 504,
      details: { provider_id: "acme", error: "upstream_timeout" },
    });
  });

  it("keeps what each attempt answered, without the prompt or the credential", async () => {
    const h = createHarness();
    const up = await upstream((call, n) =>
      n === 1
        ? Response.json(
            { error: { message: `Quota spent for ${call.secret}, resets at 5pm` } },
            { status: 429, headers: { "request-id": "req_123" } },
          )
        : completion(),
    );
    const ids = await h.addProvider("acme", up.url, ["secret-key-one", "secret-key-two"]);
    const key = await h.newKey();

    // The other credential serves it, and the first one's refusal is still on record.
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
    const [log] = await gatewayLogs(h);
    expect(log.status).toBe("success");
    expect(log.details.request).toBeUndefined();
    expect(log.details.attempts).toHaveLength(1);
    expect(log.details.attempts[0]).toMatchObject({
      provider: "acme",
      model: "m",
      credential_id: expect.toBeOneOf(ids),
      status: 429,
      failure: "rate_limited",
      request_id: "req_123",
    });
    expect(log.details.attempts[0].error).toContain("resets at 5pm");
    expect(JSON.stringify(log)).not.toContain("secret-key");
  });

  it("summarizes the request and says when a provider's credential comes back", async () => {
    const { h, key } = await setup(() => new Response("kaput", { status: 500 }));
    const body = {
      model: "acme/m",
      messages: [{ role: "user", content: "the private prompt" }],
      tools: [{ type: "function", function: { name: "private_tool" } }],
      max_tokens: 64,
      temperature: 0.5,
    };
    await h.chat(key.secret, body, { "content-length": "321" });
    await h.chat(key.secret, body);

    const [unavailable, failed] = await gatewayLogs(h);
    expect(failed.details.attempts).toMatchObject([{ status: 500, error: "kaput" }]);
    expect(failed.details.request).toEqual({
      bytes: 321,
      messages: 1,
      tools: 1,
      max_tokens: 64,
      params: ["max_tokens", "temperature"],
    });
    expect(unavailable.details.attempts).toEqual([
      {
        provider: "acme",
        model: "m",
        failure: "no_credential",
        retry_at: h.clock.now + 5000,
      },
    ]);
    expect(JSON.stringify([unavailable, failed])).not.toContain("private");
  });

  it("names the cause of a connection that failed", async () => {
    const { h, up, key } = await setup(() => completion());
    await up.close();
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(502);
    const [attempt] = (await gatewayLogs(h))[0]!.details.attempts;
    expect(attempt).toMatchObject({ failure: "no_response" });
    expect(attempt.error).toContain("ECONNREFUSED");
  });

  it("records requests refused with 400, 404 or 422, by upstream or by the router", async () => {
    const { h, key } = await setup(() =>
      Response.json({ error: { message: "bad param" } }, { status: 422 }),
    );
    const rejected = await h.chat(key.secret, { model: "acme/m" });
    expect(rejected.status).toBe(422);
    expect((await readJson(rejected)).error.message).toBe("bad param");
    expect((await h.chat(key.secret, { model: "nowhere/m" })).status).toBe(404);
    expect((await h.chat(key.secret, { model: "acme/m", messages: [] })).status).toBe(400);
    const messages = await h.services.app.request("/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key.secret, "content-type": "application/json" },
      body: JSON.stringify({
        model: "acme/m",
        max_tokens: 5,
        messages: [{ role: "robot", content: "hi" }],
      }),
    });
    expect(messages.status).toBe(400);

    const [anthropic, invalid, unknown, upstreamRejected] = await gatewayLogs(h);
    expect(upstreamRejected).toMatchObject({
      status: "failure",
      status_code: 422,
      details: {
        error: "upstream_rejected",
        upstream_status: 422,
        attempts: [{ failure: "request_rejected", status: 422 }],
      },
    });
    expect(upstreamRejected.details.attempts[0].error).toContain("bad param");
    expect(unknown).toMatchObject({ status_code: 404, details: { error: "model_not_found" } });
    for (const log of [invalid, anthropic]) {
      expect(log).toMatchObject({
        target_id: "acme/m",
        status_code: 400,
        details: { error: "invalid_request", message: expect.any(String) },
      });
    }
    // Refused requests cost nothing and count against no limit.
    expect((await h.admin("GET", `/usage?key_id=${key.id}`)).json.data).toHaveLength(0);
  });

  it("records a client that left before upstream answered", async () => {
    const { h, key } = await setup(() => new Promise<Response>(() => {}));
    const controller = new AbortController();
    const pending = request(h, key.secret, controller.signal);
    setTimeout(() => controller.abort(), 200);
    expect((await pending).status).toBe(499);
    expect((await gatewayLogs(h))[0]).toMatchObject({
      status_code: 499,
      details: { error: "client_closed_request", status: "aborted" },
    });
  });
});

describe("budgets", () => {
  it("blocks a key once its dollar limit is spent and reports when the window resets", async () => {
    const up = await upstream(() => completion({ prompt_tokens: 100, completion_tokens: 50 })); // $0.0015 per call
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    await price(h, "acme/m");
    h.clock.now = Date.UTC(2030, 0, 1, 10, 30);
    const key = await h.newKey({
      limits: [{ metric: "usd", window: "1h", mode: "fixed", max: 0.002 }],
    });

    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200); // $0.0015 < $0.002 at admission
    const blocked = await h.chat(key.secret, { model: "acme/m" });
    expect(blocked.status).toBe(429);
    const body = await readJson(blocked);
    expect(body.error).toMatchObject({
      code: "limit_exceeded",
      limit: { metric: "usd", window: "1h", max: 0.002 },
    });
    expect(body.error.limit.used).toBeCloseTo(0.003, 10);
    expect(body.error.resets_at).toBe(Date.UTC(2030, 0, 1, 11, 0));
    expect(Number(blocked.headers.get("retry-after"))).toBe(30 * 60);
    expect(up.calls).toHaveLength(2); // the blocked request never reached upstream

    h.clock.now = Date.UTC(2030, 0, 1, 11, 0);
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(200);
  });

  it("enforces token and request limits independently per key", async () => {
    const up = await upstream(() => completion({ prompt_tokens: 100, completion_tokens: 50 }));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const tokenKey = await h.newKey({
      limits: [{ metric: "total_tokens", window: "1d", mode: "rolling", max: 200 }],
    });
    const requestKey = await h.newKey({
      limits: [{ metric: "requests", window: "total", max: 1 }],
    });

    expect((await h.chat(tokenKey.secret, { model: "acme/m" })).status).toBe(200); // 150 < 200
    expect((await h.chat(tokenKey.secret, { model: "acme/m" })).status).toBe(200); // 300 >= 200 after this
    expect((await h.chat(tokenKey.secret, { model: "acme/m" })).status).toBe(429);

    expect((await h.chat(requestKey.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(requestKey.secret, { model: "acme/m" })).status).toBe(429);
    expect((await h.chat(tokenKey.secret, { model: "ghost/x" })).status).toBe(429); // limits apply before routing
  });

  it("applies a model-scoped limit only to the models it covers and reports its scope", async () => {
    const up = await upstream(() => completion({ prompt_tokens: 100, completion_tokens: 50 }));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey({
      limits: [
        { metric: "requests", window: "total", max: 1, model: "acme/capped" },
        { metric: "requests", window: "total", max: 3 },
      ],
    });

    expect((await h.chat(key.secret, { model: "acme/capped" })).status).toBe(200);
    const blocked = await h.chat(key.secret, { model: "acme/capped" });
    expect(blocked.status).toBe(429);
    expect((await readJson(blocked)).error.limit).toMatchObject({
      model: "acme/capped",
      max: 1,
      used: 1,
    });
    // Other models are untouched by the model limit but still share the key-wide one.
    expect((await h.chat(key.secret, { model: "acme/free" })).status).toBe(200);
    expect((await h.chat(key.secret, { model: "acme/free" })).status).toBe(200);
    expect((await h.chat(key.secret, { model: "acme/free" })).status).toBe(429);

    const view = (await h.admin("GET", `/keys/${key.id}`)).json;
    const usedBy = (model: string | null) =>
      view.limits.find((l: { model: string | null }) => l.model === model).used;
    expect(usedBy("acme/capped")).toBe(1);
    expect(usedBy(null)).toBe(3);
  });

  it("shares a key group's limit across its member keys", async () => {
    const up = await upstream(() => completion({ prompt_tokens: 100, completion_tokens: 50 }));
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const group = (
      await h.admin("POST", "/key-groups", {
        name: "team",
        limits: [{ metric: "requests", window: "total", max: 3 }],
      })
    ).json;
    const a = await h.newKey({ group_id: group.id });
    const b = await h.newKey({ group_id: group.id });
    const outsider = await h.newKey();

    expect((await h.chat(a.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(b.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(a.secret, { model: "acme/m" })).status).toBe(200);
    // The group has used 3 of 3 between its two keys, so neither may continue.
    const blocked = await h.chat(b.secret, { model: "acme/m" });
    expect(blocked.status).toBe(429);
    const body = await readJson(blocked);
    expect(body.error.message).toContain("Key group limit reached");
    expect(body.error.limit).toMatchObject({ scope: "group", max: 3, used: 3 });
    expect((await h.chat(a.secret, { model: "acme/m" })).status).toBe(429);
    expect((await h.chat(outsider.secret, { model: "acme/m" })).status).toBe(200);

    // Leaving the group lifts the group limit; the key's own history is kept.
    await h.admin("PATCH", `/keys/${b.id}`, { group_id: null });
    expect((await h.chat(b.secret, { model: "acme/m" })).status).toBe(200);
    // Joining counts the newcomer's past usage too.
    await h.admin("PATCH", `/keys/${outsider.id}`, { group_id: group.id });
    expect((await h.chat(outsider.secret, { model: "acme/m" })).status).toBe(429);
  });

  it("applies an `each` group limit to every member key on its own", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const group = (
      await h.admin("POST", "/key-groups", {
        name: "each",
        limits: [{ metric: "requests", window: "total", max: 2, sharing: "each" }],
      })
    ).json;
    const a = await h.newKey({ group_id: group.id });
    const b = await h.newKey({ group_id: group.id });

    expect((await h.chat(a.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(a.secret, { model: "acme/m" })).status).toBe(200);
    const blocked = await h.chat(a.secret, { model: "acme/m" });
    expect(blocked.status).toBe(429);
    expect((await readJson(blocked)).error.limit).toMatchObject({
      scope: "group",
      sharing: "each",
      max: 2,
      used: 2,
    });
    // b has its own allowance: a's usage does not count against it.
    expect((await h.chat(b.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(b.secret, { model: "acme/m" })).status).toBe(200);
    expect((await h.chat(b.secret, { model: "acme/m" })).status).toBe(429);
    // The group shows its busiest key.
    const view = (await h.admin("GET", `/key-groups/${group.id}`)).json;
    expect(view.limits[0]).toMatchObject({ sharing: "each", used: 2, max: 2 });
  });

  it("applies group and key limits together and honours a model scope on the group", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const group = (
      await h.admin("POST", "/key-groups", {
        name: "scoped",
        limits: [{ metric: "requests", window: "total", max: 1, model: "acme/capped" }],
      })
    ).json;
    const a = await h.newKey({
      group_id: group.id,
      limits: [{ metric: "requests", window: "total", max: 2 }],
    });
    const b = await h.newKey({ group_id: group.id });

    expect((await h.chat(a.secret, { model: "acme/capped" })).status).toBe(200);
    expect((await h.chat(b.secret, { model: "acme/capped" })).status).toBe(429); // group cap, set by a
    expect((await h.chat(b.secret, { model: "acme/free" })).status).toBe(200); // other models unaffected
    expect((await h.chat(a.secret, { model: "acme/free" })).status).toBe(200);
    expect((await h.chat(a.secret, { model: "acme/free" })).status).toBe(429); // a's own limit (2)
  });

  it("exposes live usage against each limit in the admin API", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey({ limits: [{ metric: "total_tokens", window: "1d", max: 10_000 }] });
    await h.chat(key.secret, { model: "acme/m" });
    const view = (await h.admin("GET", `/keys/${key.id}`)).json;
    expect(view.limits[0]).toMatchObject({
      metric: "total_tokens",
      window: "1d",
      mode: "fixed",
      max: 10_000,
      used: 150,
    });
    expect(view.key).toBeUndefined(); // the plaintext is only ever shown at creation
  });

  it("refuses unpriced models when UNPRICED_MODELS=reject and bills them $0 otherwise", async () => {
    const up = await upstream(() => completion());
    const strict = createHarness({ UNPRICED_MODELS: "reject" });
    await strict.addProvider("acme", up.url, ["k1"]);
    const sk = await strict.newKey();
    const refused = await strict.chat(sk.secret, { model: "acme/mystery" });
    expect(refused.status).toBe(422);
    expect(up.calls).toHaveLength(0);

    const lax = createHarness();
    await lax.addProvider("acme", up.url, ["k1"]);
    const lk = await lax.newKey();
    expect((await lax.chat(lk.secret, { model: "acme/mystery" })).status).toBe(200);
    const [event] = all<{ price_source: string; cost_usd: number }>(
      lax.services.db.prepare("SELECT * FROM usage_events"),
    );
    expect(event).toMatchObject({ price_source: "unknown", cost_usd: 0 });
  });
});

describe("admin API", () => {
  it("requires the admin token", async () => {
    const h = createHarness();
    expect((await h.services.app.request("/admin/keys")).status).toBe(401);
    expect(
      (await h.services.app.request("/admin/keys", { headers: { authorization: "Bearer wrong" } }))
        .status,
    ).toBe(401);
  });

  it("never returns upstream secrets and stores them encrypted", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["sk-very-secret-1234"]);
    const listing = JSON.stringify((await h.admin("GET", "/providers/acme/credentials")).json);
    expect(listing).not.toContain("sk-very-secret");
    expect(listing).toContain("…1234");
    const [row] = all<{ secret_enc: string }>(
      h.services.db.prepare("SELECT secret_enc FROM credentials"),
    );
    expect(row!.secret_enc.startsWith("v1.")).toBe(true);
    expect(row!.secret_enc).not.toContain("sk-very-secret");
  });

  it("validates input: bad windows, unknown providers in aliases, unknown fields", async () => {
    const h = createHarness();
    expect(
      (
        await h.admin("POST", "/keys", {
          name: "x",
          limits: [{ metric: "usd", window: "90s", max: 1 }],
        })
      ).status,
    ).toBe(400);
    expect((await h.admin("GET", "/keys")).json.data).toHaveLength(0); // nothing half-created
    expect(
      (await h.admin("PUT", "/aliases/a", { targets: [{ provider: "nope", model: "m" }] })).status,
    ).toBe(400);
    expect(
      (
        await h.admin("POST", "/providers", {
          id: "Bad Id",
          type: "openai-compat",
          base_url: "https://x.test",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await h.admin("POST", "/providers", {
          id: "ok",
          type: "openai-compat",
          base_url: "https://x.test",
          surprise: 1,
        })
      ).status,
    ).toBe(400);
  });

  it("deleting a provider removes its credentials, and deleting a key keeps its ledger", async () => {
    const up = await upstream(() => completion());
    const h = createHarness();
    await h.addProvider("acme", up.url, ["k1"]);
    const key = await h.newKey();
    await h.chat(key.secret, { model: "acme/m" });
    expect((await h.admin("DELETE", `/keys/${key.id}`)).status).toBe(204);
    expect((await h.admin("GET", `/usage?key_id=${key.id}`)).json.data).toHaveLength(1);
    expect((await h.admin("DELETE", "/providers/acme")).status).toBe(204);
    expect(all(h.services.db.prepare("SELECT 1 FROM credentials"))).toHaveLength(0);
    expect((await h.chat(key.secret, { model: "acme/m" })).status).toBe(401);
  });
});
