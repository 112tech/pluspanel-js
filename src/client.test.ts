import { describe, expect, it, vi } from "vitest";

import { BASE_PATH, ProblemError, VERSION, createClient, isProblem, unwrap } from "./index.js";
import type { components } from "./index.js";
import pkg from "../package.json" with { type: "json" };

const KEY = "ppk_abcdefghijkl_c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I";

type Server = components["schemas"]["ServerView"];

const server: Server = {
  id: "6f1c1f9e-8f8a-4a7e-9d43-3c3f2f5c9b10",
  name: "web-1",
  status: "online",
  channel: "stable",
  channel_explicit: false,
  lab: false,
  update_ring_internal: false,
  created_at: "2026-10-01T10:00:00Z",
  agent_version: null,
  enrolled_at: null,
  os_image_digest: null,
  os_version: null,
  public_ipv4: null,
  public_ipv6: null,
};

function json(status: number, body: unknown, type = "application/json", headers = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": type, ...headers },
  });
}

/** A fetch that records requests and answers from a route table. */
function fakePanel(routes: Record<string, () => Response>) {
  const seen: Request[] = [];
  const fetch = vi.fn((req: Request) => {
    seen.push(req);
    const url = new URL(req.url);
    const route = routes[`${req.method} ${url.pathname}`];
    return Promise.resolve(route ? route() : json(404, { title: "Not Found", status: 404 }));
  });
  return { fetch, seen };
}

describe("createClient", () => {
  it("lists servers with the bearer key and typed params", async () => {
    const { fetch, seen } = fakePanel({
      "GET /api/v1/servers": () => json(200, { items: [server], next_cursor: "c2" }),
    });
    const client = createClient({ baseUrl: "https://panel.example.com", apiKey: KEY, fetch });
    const page = await unwrap(client.GET("/servers", { params: { query: { limit: 2 } } }));

    expect(page.items?.[0]?.name).toBe("web-1");
    expect(page.next_cursor).toBe("c2");
    expect(seen).toHaveLength(1);
    const req = seen[0];
    expect(req?.headers.get("Authorization")).toBe(`Bearer ${KEY}`);
    expect(req?.url).toBe("https://panel.example.com/api/v1/servers?limit=2");
  });

  it("sends JSON bodies and path parameters", async () => {
    const { fetch, seen } = fakePanel({
      "POST /api/v1/servers": () => json(201, { server, enrollment_token: "t" }),
    });
    const client = createClient({ baseUrl: "http://127.0.0.1:8080", apiKey: KEY, fetch });
    const { data, error } = await client.POST("/servers", { body: { name: "web-2" } });
    expect(error).toBeUndefined();
    expect(data).toBeDefined();
    const req = seen[0];
    expect(req?.url).toBe("http://127.0.0.1:8080/api/v1/servers");
    expect(await req?.json()).toEqual({ name: "web-2" });
  });

  it.each([
    ["https://panel.example.com", "https://panel.example.com/api/v1/servers"],
    ["https://panel.example.com/", "https://panel.example.com/api/v1/servers"],
    ["https://example.com/pp/api/v1/", "https://example.com/pp/api/v1/servers"],
    ["http://localhost:8080", "http://localhost:8080/api/v1/servers"],
    ["http://[::1]:8080", "http://[::1]:8080/api/v1/servers"],
    ["http://127.0.0.2", "http://127.0.0.2/api/v1/servers"],
  ])("resolves base URL %s", async (baseUrl, want) => {
    const { fetch, seen } = fakePanel({});
    const client = createClient({ baseUrl, apiKey: KEY, fetch });
    await client.GET("/servers");
    expect(seen[0]?.url).toBe(want);
  });

  it.each([
    ["http://panel.example.com", "must use https"],
    ["ftp://panel.example.com", "must use https"],
    ["http://127.0.0.1.example.com", "must use https"],
    ["not a url", "invalid base URL"],
    ["https://u:p@panel.example.com", "must be scheme://host"],
    ["https://panel.example.com?x=1", "must be scheme://host"],
    ["https://panel.example.com?", "must be scheme://host"],
    ["https://panel.example.com#x", "must be scheme://host"],
  ])("refuses base URL %s", (baseUrl, message) => {
    expect(() => createClient({ baseUrl, apiKey: KEY })).toThrow(message);
  });

  it.each(["", "a b", "a\r\nX-Evil: 1", "tökén"])("refuses the key %j", (apiKey) => {
    expect(() => createClient({ baseUrl: "https://panel.example.com", apiKey })).toThrow(
      "invalid API key",
    );
  });

  it("uses globalThis.fetch by default", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(json(200, { items: [], next_cursor: null })));
    try {
      const client = createClient({ baseUrl: "https://panel.example.com", apiKey: KEY });
      const page = await unwrap(client.GET("/servers"));
      expect(page.items).toEqual([]);
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps VERSION in step with package.json", () => {
    expect(VERSION).toBe(pkg.version);
    expect(BASE_PATH).toBe("/api/v1");
  });
});

describe("ProblemError", () => {
  it("is thrown by unwrap for a problem+json answer", async () => {
    const { fetch } = fakePanel({
      "GET /api/v1/servers/6f1c1f9e-8f8a-4a7e-9d43-3c3f2f5c9b10": () =>
        json(
          404,
          {
            type: "https://pluspanel.net/problems/not_found",
            title: "Not Found",
            status: 404,
            detail: "server not found",
            instance: "/api/v1/servers/6f1c1f9e-8f8a-4a7e-9d43-3c3f2f5c9b10",
            code: "not_found",
            request_id: "req-2",
            error: { code: "not_found", message: "server not found", request_id: "req-2" },
          },
          "application/problem+json",
        ),
    });
    const client = createClient({ baseUrl: "https://panel.example.com", apiKey: KEY, fetch });
    const err: unknown = await unwrap(
      client.GET("/servers/{id}", { params: { path: { id: server.id } } }),
    ).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ProblemError);
    expect(isProblem(err, "not_found")).toBe(true);
    expect(isProblem(err, "forbidden")).toBe(false);
    expect(isProblem(err)).toBe(true);
    expect(isProblem(new Error("x"))).toBe(false);
    expect(err).toMatchObject({
      name: "ProblemError",
      type: "https://pluspanel.net/problems/not_found",
      title: "Not Found",
      status: 404,
      detail: "server not found",
      instance: "/api/v1/servers/6f1c1f9e-8f8a-4a7e-9d43-3c3f2f5c9b10",
      code: "not_found",
      requestId: "req-2",
      message: "pluspanel: 404 not_found: server not found (request req-2)",
    });
  });

  it.each<[string, Response, unknown, Partial<ProblemError>]>([
    [
      "legacy envelope",
      new Response(null, { status: 403, statusText: "Forbidden" }),
      { error: { code: "forbidden", message: "missing permission", request_id: "r9" } },
      {
        status: 403,
        title: "Forbidden",
        code: "forbidden",
        detail: "missing permission",
        requestId: "r9",
        message: "pluspanel: 403 forbidden: missing permission (request r9)",
      },
    ],
    [
      "problem members win over legacy ones",
      new Response(null, { status: 409 }),
      {
        title: "Conflict",
        status: 409,
        detail: "new",
        code: "a",
        request_id: "r1",
        error: { code: "b", message: "old", request_id: "r2" },
      },
      { status: 409, title: "Conflict", detail: "new", code: "a", requestId: "r1" },
    ],
    [
      "text body with the request id header",
      new Response(null, {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "X-Request-ID": "hdr-id" },
      }),
      "<html>bad gateway</html>",
      {
        status: 502,
        title: "Bad Gateway",
        code: "",
        detail: "",
        type: "",
        instance: "",
        requestId: "hdr-id",
        message: "pluspanel: 502: Bad Gateway (request hdr-id)",
      },
    ],
    [
      "no body, no status text",
      new Response(null, { status: 429 }),
      undefined,
      { status: 429, title: "", requestId: "", message: "pluspanel: 429" },
    ],
    [
      "array body and a bogus status member",
      new Response(null, { status: 500 }),
      [{ status: "x" }],
      { status: 500 },
    ],
    [
      "non-integer status member and an empty error member",
      new Response(null, { status: 400 }),
      { status: 4.5, error: null, code: "" },
      { status: 400, code: "" },
    ],
  ])("fromResponse: %s", (_name, response, body, want) => {
    expect(ProblemError.fromResponse(response, body)).toMatchObject(want);
  });

  it("defaults every member when built from nothing", () => {
    const p = new ProblemError({});
    expect(p).toMatchObject({ status: 0, title: "", code: "", requestId: "" });
    expect(p.message).toBe("pluspanel: 0");
    expect(p).toBeInstanceOf(Error);
  });
});

describe("response limits", () => {
  const stream = (chunks: number[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const n of chunks) c.enqueue(new Uint8Array(n).fill(32));
        c.close();
      },
    });

  it("rejects a declared body over the cap", async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(
        new Response(stream([8]), {
          headers: { "Content-Length": "8", "Content-Type": "text/plain" },
        }),
      ),
    );
    const client = createClient({
      baseUrl: "https://panel.example.com",
      apiKey: KEY,
      fetch,
      maxResponseBytes: 4,
    });
    await expect(client.GET("/servers")).rejects.toThrow(/exceeds 4 bytes/);
  });

  it("fails a streamed body once it passes the cap", async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(new Response(stream([3, 3]), { headers: { "Content-Type": "text/plain" } })),
    );
    const client = createClient({
      baseUrl: "https://panel.example.com",
      apiKey: KEY,
      fetch,
      maxResponseBytes: 4,
    });
    await expect(client.GET("/servers")).rejects.toThrow(/exceeds 4 bytes/);
  });

  it("passes a body at the cap and null-body statuses", async () => {
    let status = 200;
    const fetch = vi.fn(() =>
      Promise.resolve(
        status === 204
          ? new Response(null, { status: 204 })
          : new Response(stream([2, 2]), { headers: { "Content-Type": "text/plain" } }),
      ),
    );
    const client = createClient({
      baseUrl: "https://panel.example.com",
      apiKey: KEY,
      fetch,
      maxResponseBytes: 4,
    });
    const ok = await client.GET("/servers", { parseAs: "text" });
    expect(ok.data).toBe("    ");
    status = 204;
    const empty = await client.GET("/servers");
    expect(empty.response.status).toBe(204);
  });

  it("aborts a request that outlives the timeout", async () => {
    const fetch = vi.fn(
      (req: Request) =>
        new Promise<Response>((_, reject) => {
          req.signal.addEventListener("abort", () => {
            reject(req.signal.reason as Error);
          });
        }),
    );
    const client = createClient({
      baseUrl: "https://panel.example.com",
      apiKey: KEY,
      fetch,
      timeoutMs: 10,
    });
    await expect(client.GET("/servers")).rejects.toThrow(/timeout|aborted/i);
  });

  it("uses the global fetch by default", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(200, { items: [] }));
    const client = createClient({ baseUrl: "https://panel.example.com", apiKey: KEY });
    await unwrap(client.GET("/servers"));
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("refuses non-positive limits", () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        createClient({ baseUrl: "https://panel.example.com", apiKey: KEY, timeoutMs: bad }),
      ).toThrow(/timeoutMs/);
      expect(() =>
        createClient({ baseUrl: "https://panel.example.com", apiKey: KEY, maxResponseBytes: bad }),
      ).toThrow(/maxResponseBytes/);
    }
  });
});
