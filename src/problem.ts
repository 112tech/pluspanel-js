// Copyright (c) 2026 2Lines Sistem SRL. Licensed under the MIT License (see LICENSE).

/** The RFC 9457 members of a PlusPanel problem document, plus the extensions. */
export interface ProblemDetails {
  /** URI identifying the problem: `https://pluspanel.net/problems/<code>`. */
  type?: string;
  /** Short summary of the problem type. */
  title?: string;
  /** HTTP status code. */
  status?: number;
  /** Explanation of this occurrence. */
  detail?: string;
  /** The request path. */
  instance?: string;
  /** Stable machine-readable code, e.g. `not_found`. */
  code?: string;
  /** Identifies the request in the panel's logs (quote it to support). */
  request_id?: string;
}

/**
 * An API error: an RFC 9457 problem details document (`application/problem+json`).
 * Answers in the older envelope `{"error": {"code", "message", "request_id"}}` fill the same
 * fields, so callers handle one type.
 */
export class ProblemError extends Error {
  override readonly name = "ProblemError";
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly instance: string;
  readonly code: string;
  readonly requestId: string;

  constructor(problem: ProblemDetails) {
    const status = problem.status ?? 0;
    super(describe(status, problem));
    this.type = problem.type ?? "";
    this.title = problem.title ?? "";
    this.status = status;
    this.detail = problem.detail ?? "";
    this.instance = problem.instance ?? "";
    this.code = problem.code ?? "";
    this.requestId = problem.request_id ?? "";
  }

  /**
   * Builds the error for a failed response. `body` is the decoded body (openapi-fetch's
   * `error`): a problem or legacy document, a string, or nothing.
   */
  static fromResponse(response: Response, body: unknown): ProblemError {
    const doc = isRecord(body) ? body : {};
    const legacy = isRecord(doc["error"]) ? doc["error"] : {};
    const status = num(doc["status"]) ?? response.status;
    return new ProblemError({
      type: str(doc["type"]) ?? "",
      title: str(doc["title"]) ?? response.statusText,
      status,
      detail: str(doc["detail"]) ?? str(legacy["message"]) ?? "",
      instance: str(doc["instance"]) ?? "",
      code: str(doc["code"]) ?? str(legacy["code"]) ?? "",
      request_id:
        str(doc["request_id"]) ??
        str(legacy["request_id"]) ??
        response.headers.get("X-Request-ID") ??
        "",
    });
  }
}

/** Reports whether `err` is a ProblemError, optionally with the given code. */
export function isProblem(err: unknown, code?: string): err is ProblemError {
  return err instanceof ProblemError && (code === undefined || err.code === code);
}

function describe(status: number, p: ProblemDetails): string {
  let msg = `pluspanel: ${String(status)}`;
  if (p.code) msg += ` ${p.code}`;
  if (p.detail) msg += `: ${p.detail}`;
  else if (p.title) msg += `: ${p.title}`;
  if (p.request_id) msg += ` (request ${p.request_id})`;
  return msg;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined;
}
