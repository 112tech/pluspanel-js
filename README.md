# @pluspanel/api

TypeScript client for the [PlusPanel](https://pluspanel.net) public API (`/api/v1`).

Types are generated with [openapi-typescript](https://openapi-ts.dev) from the API's OpenAPI document;
requests go through [openapi-fetch](https://openapi-ts.dev/openapi-fetch/) (its only runtime
dependency), so every path, parameter, body and answer is typed. ESM only; Node.js 20+, Deno, Bun and
browsers.

## Install

```sh
npm install @pluspanel/api
```

## Usage

Create an API key (`ppk_…`) in the panel, or sign in with the CLI (`pluspanel login`), then:

```ts
import { createClient, isProblem, unwrap } from "@pluspanel/api";

const client = createClient({
  baseUrl: "https://panel.example.com",
  apiKey: process.env.PLUSPANEL_TOKEN ?? "",
});

// Every page of servers.
let cursor: string | undefined;
do {
  const query = cursor === undefined ? { limit: 100 } : { cursor, limit: 100 };
  const page = await unwrap(client.GET("/servers", { params: { query } }));
  for (const s of page.items ?? []) console.log(s.id, s.name, s.status);
  cursor = page.next_cursor ?? undefined;
} while (cursor);

// Errors are RFC 9457 problem details.
try {
  await unwrap(client.GET("/servers/{id}", { params: { path: { id: "…" } } }));
} catch (err) {
  if (isProblem(err, "not_found")) console.log("gone");
  else throw err;
}
```

- `createClient({ baseUrl, apiKey, fetch?, timeoutMs?, maxResponseBytes? })` returns an openapi-fetch client (`GET`, `POST`, `PUT`,
  `PATCH`, `DELETE`, `use` for middleware) that sends `Authorization: Bearer <apiKey>`. A base URL
  without a path gets `/api/v1` appended. Plain `http:` is refused except for loopback hosts. A call
  is aborted after `timeoutMs` (default 60 000) and fails when the response body exceeds
  `maxResponseBytes` (default 64 MiB).
- `unwrap(call)` returns the data of a successful call and throws a `ProblemError` otherwise; without
  it, a call resolves to `{ data, error, response }` as usual with openapi-fetch.
- `ProblemError` carries `type`, `title`, `status`, `detail`, `instance`, `code` and `requestId`
  (quote it when you contact support); `ProblemError.fromResponse(response, body)` builds one by hand.
- The schema types are exported as `paths`, `components` and `operations`, e.g.
  `components["schemas"]["ServerView"]`.
- Send `Idempotency-Key` on a retried `POST` with `{ headers: { "Idempotency-Key": "…" } }`.
- Ignore unknown response members and enum values: new ones are added without a new major version.

This package is generated from the PlusPanel platform; do not edit `src/schema.ts` by hand.

## License

MIT. See [LICENSE](LICENSE).
