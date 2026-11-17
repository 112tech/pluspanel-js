// Copyright (c) 2026 2Lines Sistem SRL. Licensed under the MIT License (see LICENSE).

export {
  BASE_PATH,
  DEFAULT_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  VERSION,
  createClient,
  unwrap,
} from "./client.js";
export type { CreateClientOptions, PlusPanelClient } from "./client.js";
export { ProblemError, isProblem } from "./problem.js";
export type { ProblemDetails } from "./problem.js";
export type { components, operations, paths } from "./schema.js";
