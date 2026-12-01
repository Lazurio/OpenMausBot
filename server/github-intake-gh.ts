// Lazurio MausBot GitHub intake: the signed-in GitHub CLI of this server's
// user, the intake's only way to GitHub. No token of its own.
import { spawn } from "node:child_process";

const GH_TIMEOUT_MS = 60_000;

/** `headers` (lower-case names) and `status` come from the HTTP response, when `gh` printed one. */
export type GhResult =
  | { ok: true; stdout: string; status?: number; headers?: Record<string, string> }
  | { ok: false; code: number | null; stderr: string; missing?: boolean; status?: number; headers?: Record<string, string> };
export type GhRunner = (args: string[]) => Promise<GhResult>;

/** `gh api --include` output: the status line and headers, a blank line, then
 * the body; gh prints them for a refused call too (gh 2.106). Output that does
 * not start with a status line (gh failed before any response) is all body. */
export function splitIncluded(stdout: string): { body: string; status?: number; headers?: Record<string, string> } {
  const status = stdout.match(/^HTTP\/\S+ (\d{3})/);
  if (!status) return { body: stdout };
  const end = stdout.match(/\r?\n\r?\n/);
  const head = end ? stdout.slice(0, end.index) : stdout;
  const headers: Record<string, string> = {};
  for (const line of head.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(":");
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { body: end ? stdout.slice(end.index! + end[0].length) : "", status: Number(status[1]), headers };
}

/** The signed-in GitHub CLI of this server's user. No token of our own. Every
 * `gh api` call asks for the response headers, so a refusal says how long to wait. */
export function spawnGh(bin = "gh"): GhRunner {
  return (input) => new Promise((resolve) => {
    const args = input[0] === "api" ? ["api", "--include", ...input.slice(1)] : input;
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: GhResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const child = spawn(bin, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1", CLICOLOR: "0" },
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, code: null, stderr: `gh ${args[0]} timed out after ${GH_TIMEOUT_MS / 1_000} s` });
    }, GH_TIMEOUT_MS);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { if (stderr.length < 16_384) stderr += chunk; });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({ ok: false, code: null, stderr: error.message, missing: error.code === "ENOENT" });
    });
    child.on("close", (code) => {
      const { body, ...response } = splitIncluded(stdout);
      finish(code === 0 ? { ok: true, stdout: body, ...response } : { ok: false, code, stderr: stderr.trim(), ...response });
    });
  });
}

export type GhFailure = "missing" | "signed_out" | "rate_limited" | "not_found" | "failed";

/** What GitHub's response headers said about a refused call. */
export interface RateLimit {
  /** The refused call without its query, e.g. `gh api search/issues`. */
  call?: string;
  status?: number;
  /** `retry-after`, in seconds. */
  retryAfter?: number;
  /** `x-ratelimit-resource`, e.g. `core` or `search`. */
  resource?: string;
  /** `x-ratelimit-remaining`. */
  remaining?: number;
  /** `x-ratelimit-reset`, in UTC epoch seconds. */
  reset?: number;
  /** The response's `date`, in epoch milliseconds. */
  date?: number;
}

export function rateLimitOf(result: GhResult): RateLimit {
  const headers = result.headers ?? {};
  const whole = (name: string) => (/^\d+$/.test(headers[name] ?? "") ? Number(headers[name]) : undefined);
  const date = Date.parse(headers.date ?? "");
  const limit: RateLimit = {
    status: result.status, retryAfter: whole("retry-after"), resource: headers["x-ratelimit-resource"] || undefined,
    remaining: whole("x-ratelimit-remaining"), reset: whole("x-ratelimit-reset"), date: Number.isFinite(date) ? date : undefined,
  };
  return Object.fromEntries(Object.entries(limit).filter(([, value]) => value !== undefined)) as RateLimit;
}

/** How long GitHub asked a refused call to wait, if it said
 * (https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit):
 * `retry-after` seconds, or with no requests remaining until `x-ratelimit-reset`. */
export function statedWaitMs(limit: RateLimit, now: number): number | undefined {
  if (limit.retryAfter !== undefined) return limit.retryAfter * 1_000;
  if (limit.remaining === 0 && limit.reset !== undefined) return Math.max(0, limit.reset * 1_000 - (limit.date ?? now));
  return undefined;
}

export class GhError extends Error {
  readonly kind: GhFailure;
  readonly limit?: RateLimit;
  constructor(kind: GhFailure, message: string, limit?: RateLimit) {
    super(message);
    this.kind = kind;
    if (limit) this.limit = limit;
  }
}

/** The `gh api` failure for a path, with what GitHub said about a rate limit. Never the query: it names accounts. */
export function ghFailure(path: string, result: Extract<GhResult, { ok: false }>): GhError {
  const kind = classify(result);
  const call = `gh api ${path.split("?")[0]}`;
  return new GhError(kind, `${call}: ${result.stderr.split("\n")[0] || `exit ${result.code}`}`, kind === "rate_limited" ? { call, ...rateLimitOf(result) } : undefined);
}

/** Of the rate-limit refusals among `errors`, the one GitHub asked to wait longest for; a stated time beats none. */
export function longestRefusal(errors: readonly unknown[], now: number): RateLimit | undefined {
  const refusals = errors.filter((error): error is GhError => error instanceof GhError && error.kind === "rate_limited").map((error) => error.limit ?? {});
  return refusals.sort((a, b) => (statedWaitMs(b, now) ?? -1) - (statedWaitMs(a, now) ?? -1))[0];
}

export function classify(result: Extract<GhResult, { ok: false }>): GhFailure {
  if (result.missing) return "missing";
  const text = result.stderr.toLowerCase();
  if (text.includes("rate limit") || text.includes("http 429") || text.includes("abuse detection")) return "rate_limited";
  if ((result.status === 403 || result.status === 429) && (result.headers?.["retry-after"] || result.headers?.["x-ratelimit-remaining"] === "0")) return "rate_limited";
  if (text.includes("gh auth login") || text.includes("http 401") || text.includes("not logged in") || text.includes("bad credentials")) return "signed_out";
  if (text.includes("http 404")) return "not_found";
  return "failed";
}

/** A plain-text API response (a job log) through the same `gh`. A log carries
 * terminal colour codes, which `gh api` refuses to print unless
 * `--allow-escape-sequences` allows it; a `gh` without that flag is asked
 * again without it. */
export async function ghText(gh: GhRunner, path: string): Promise<string> {
  let result = await gh(["api", "--allow-escape-sequences", path]);
  if (!result.ok && result.stderr.includes("unknown flag: --allow-escape-sequences")) result = await gh(["api", path]);
  if (!result.ok) throw ghFailure(path, result);
  return result.stdout;
}
