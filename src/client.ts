// Copyright (c) 2026 2Lines Sistem SRL. Licensed under the MIT License (see LICENSE).

import createFetchClient from "openapi-fetch";
import type { Client, ClientOptions as FetchClientOptions } from "openapi-fetch";

import { ProblemError } from "./problem.js";
import type { paths } from "./schema.js";

/** Version of this package. */
export const VERSION = "1.0.0";

/** Path of the API under a panel's origin. */
export const BASE_PATH = "/api/v1";

/** Default limit for a whole request, headers and body, in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 60_000;

/** Default cap on a response body, in bytes; a longer body fails the call. */
export const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;

/** A typed client for every operation of the PlusPanel API. */
export type PlusPanelClient = Client<paths>;

export interface CreateClientOptions {
  /**
   * The panel's address, e.g. `https://panel.example.com`. Without a path, `/api/v1` is
   * appended; a URL with a path is used as is. Plain `http:` is refused except for loopback
   * hosts, so the key never crosses a network in clear text. Redirects to another origin
   * drop the key (fetch removes Authorization on a cross-origin redirect).
   */
  baseUrl: string;
  /** An API key (`ppk_…`), sent as `Authorization: Bearer <key>`. */
  apiKey: string;
  /** A fetch implementation (default: `globalThis.fetch`). */
  fetch?: (input: Request) => Promise<Response>;
  /** Limit for a whole request in milliseconds (default DEFAULT_TIMEOUT_MS). */
  timeoutMs?: number;
  /** Cap on a response body in bytes (default MAX_RESPONSE_BYTES). */
  maxResponseBytes?: number;
}

/** Creates a client that authenticates every request with an API key. */
export function createClient(options: CreateClientOptions): PlusPanelClient {
  if (!validKey(options.apiKey)) {
    throw new TypeError("pluspanel: invalid API key");
  }
  const init: FetchClientOptions = {
    baseUrl: normalizeBaseUrl(options.baseUrl),
    headers: { Authorization: `Bearer ${options.apiKey}` },
  };
  const timeoutMs = positive(options.timeoutMs, DEFAULT_TIMEOUT_MS, "timeoutMs");
  const maxBytes = positive(options.maxResponseBytes, MAX_RESPONSE_BYTES, "maxResponseBytes");
  const base = options.fetch ?? ((req: Request) => globalThis.fetch(req));
  init.fetch = (req: Request) => guardedFetch(base, req, timeoutMs, maxBytes);
  return createFetchClient<paths>(init);
}

function positive(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError(`pluspanel: ${name} must be a positive number`);
  }
  return value;
}

/** Statuses whose responses never carry a body (the Response constructor rejects one). */
const NULL_BODY = new Set([101, 103, 204, 205, 304]);

/**
 * Adds a timeout to the caller's signal and makes the body fail past maxBytes, so a stuck or
 * hostile server cannot hold the caller or fill its memory.
 */
async function guardedFetch(
  fetchFn: (input: Request) => Promise<Response>,
  req: Request,
  timeoutMs: number,
  maxBytes: number,
): Promise<Response> {
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(timeoutMs)]);
  const res = await fetchFn(new Request(req, { signal }));
  if (!res.body || NULL_BODY.has(res.status)) return res;
  const tooLarge = () =>
    new RangeError(`pluspanel: response body exceeds ${String(maxBytes)} bytes`);
  const declared = Number(res.headers.get("Content-Length") ?? "");
  if (declared > maxBytes) {
    await res.body.cancel();
    throw tooLarge();
  }
  let total = 0;
  const limited = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > maxBytes) {
          controller.error(tooLarge());
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(limited, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

type Result<D> =
  | { data: D; error?: never; response: Response }
  | { data?: never; error: unknown; response: Response };

/**
 * Returns the data of a successful call and throws a ProblemError for a failed one:
 * `const page = await unwrap(client.GET("/servers"))`.
 */
export async function unwrap<D>(call: Promise<Result<D>> | Result<D>): Promise<D> {
  const result = await call;
  if (result.response.ok) {
    return result.data as D;
  }
  throw ProblemError.fromResponse(result.response, result.error);
}

/** Visible ASCII only: anything else could split or corrupt the Authorization header. */
function validKey(key: string): boolean {
  return /^[\x21-\x7e]+$/.test(key);
}

function normalizeBaseUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new TypeError(`pluspanel: invalid base URL ${JSON.stringify(raw)}`);
  }
  if (u.username || u.password || u.search || u.hash || raw.includes("?") || raw.includes("#")) {
    throw new TypeError(
      `pluspanel: base URL ${JSON.stringify(raw)} must be scheme://host[:port][/path]`,
    );
  }
  const secure = u.protocol === "https:" || (u.protocol === "http:" && isLoopback(u.hostname));
  if (!secure) {
    throw new TypeError(
      "pluspanel: base URL must use https (http is allowed for loopback hosts only)",
    );
  }
  const path = u.pathname === "/" ? BASE_PATH : u.pathname.replace(/\/+$/, "");
  return u.origin + path;
}

function isLoopback(host: string): boolean {
  return host === "localhost" || host === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}
