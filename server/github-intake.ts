// Lazurio MausBot GitHub intake: model-free polling of GitHub for real work.
//
// Plain code asks GitHub, through the Environment's signed-in `gh` CLI (the
// same user as this server), which pull requests need the account: a review
// request (or a new head on a pull request it reviewed before, or with
// `scope: organization` any ready pull request in a repository it can push
// to), and an explicit publication instruction on a pull request assigned to
// it. A model is woken only for such an event: the event is handed to one
// bot through a managed webhook, i.e. the same queued executor, dedupe,
// limits, attempt log and UNTRUSTED event wrapping as an HTTP webhook
// delivery (server/webhooks.ts). Idle polls never start a turn.
//
// Contract: server/github-intake.test.ts and docs/lazurio-github-intake.md.
// Off unless OMB_GITHUB_INTAKE=1; upstream behaviour is otherwise unchanged.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { ghFailure, GhError, ghText, longestRefusal, statedWaitMs, type GhRunner, type RateLimit } from "./github-intake-gh.ts";
import { pollDelayMs, refusalLine, spacedSearches } from "./github-intake-pace.ts";
import { INTAKE_DEFAULTS, repoPatternRegex, type GithubIntakeConfig } from "./github-intake-config.ts";
import { approvalPayload, approvalRecord, deploymentDecision, deploymentFacts, deploymentReads, pendingApprovals, runPull } from "./github-intake-deployments.ts";
import { hasPublishMarker, PUBLISH_MARKER } from "./github-intake-marker.ts";
import { INTAKE_WEBHOOK_PROMPT, SHIPPED_INTAKE_WEBHOOK_PROMPTS } from "./github-intake-prompts.ts";
import { afterStop, answeredKey, approvalLead, approvalNotice, attemptCategories, completionLead, completionNotice, headSince, notesFloorOf, oldestOwed, previousAttempt, recoveryLead, recoveryNotice, refusedLead, refusedNotice, retryAt, runStanding, teamNotes, type AttemptFloor, type ProgressAt, type RunReceipt, type TeamNotes, type WorkLive } from "./github-intake-recovery.ts";
import { ACTIVE_RUN, attemptKey, attemptOf, commitSchema, deliveryConcerns, deliveryIdFor, eventsSchema, headVerdicts, login, reviewPlan, reviewsSchema, type ReviewDelivery } from "./github-intake-review.ts";
import type { JsonValue } from "./schema.ts";
import type { WebhookEvent, WebhookManager, WebhookReceiveResult, WebhookTrigger } from "./webhooks.ts";

export { githubIntakeConfigFromEnv, type GithubIntakeConfig } from "./github-intake-config.ts";
export { hasPublishMarker, PUBLISH_MARKER };

export const INTAKE_WEBHOOK_NAME = "GitHub intake";
export const INTAKE_EVENT_TYPES = ["github.review", "github.publish", "github.deployment"] as const;
/** Unfinished runs the intake webhook may hold; the leader distributes them. */
export const INTAKE_MAX_PENDING_RUNS = 6;

const GH_CONCURRENCY = 4;
const SEARCH_PAGES = 3;
const LIST_PAGES = 10;
const REPO_REFRESH_MS = 15 * 60_000;
const MAX_RECORDS = 10_000;
const RECORD_TTL_MS = 180 * 24 * 60 * 60_000;
const RECENT = 50;
const USER_AGENT = "Lazurio MausBot GitHub intake";
/** Part of every settled signature, so a version whose judgement differs judges every pull request once again. */
const DECISIONS = 2;

// ── GitHub response shapes (only the fields the intake reads) ─────────────

const userSchema = login;
const searchSchema = z.object({
  items: z.array(z.object({
    number: z.number().int().positive(),
    repository_url: z.string(),
    updated_at: z.string(),
    draft: z.boolean().optional(),
  })),
});
const repoListSchema = z.array(z.object({
  full_name: z.string(),
  archived: z.boolean().optional(),
  owner: z.object({ login: z.string(), type: z.string().optional() }),
  permissions: z.object({ push: z.boolean().optional() }).optional(),
}));
const pullSchema = z.object({
  number: z.number().int(),
  title: z.string().optional().default(""),
  html_url: z.string(),
  state: z.string(),
  draft: z.boolean().optional().default(false),
  user: login.nullable().optional(),
  head: z.object({ sha: z.string() }),
  base: z.object({ ref: z.string() }).optional(),
  assignees: z.array(login).nullable().optional(),
  requested_reviewers: z.array(login).nullable().optional(),
});
const commentsSchema = z.array(z.object({
  id: z.number().int(),
  user: login.nullable().optional(),
  body: z.string().nullable().optional(),
  created_at: z.string(),
  html_url: z.string().optional(),
}));
const postedSchema = z.object({ html_url: z.string().optional() });
const permissionSchema = z.object({ permission: z.string().optional(), role_name: z.string().optional(), user: login.optional() });

// ── durable state ─────────────────────────────────────────────────────────

export type IntakeKind = "review" | "publish" | "deployment";
export const INTAKE_OUTCOMES = ["delivered", "duplicate", "already_reviewed", "needs_human_approval", "ignored", "needs_recovery", "notified", "approved", "rejected", "ended"] as const;
export type IntakeOutcome = (typeof INTAKE_OUTCOMES)[number];
const HANDED_OVER: readonly IntakeOutcome[] = ["delivered", "duplicate", "needs_recovery"];

export interface IntakeRecord {
  key: string;
  at: number;
  kind: IntakeKind;
  outcome: IntakeOutcome;
  repository: string;
  /** The pull request; for a deployment, the workflow run id. */
  number: number;
  headSha?: string;
  requester?: string;
  /** What a review answers: the head, or the GitHub `review_requested` event `requestEventId`. */
  obligation?: "head" | "request";
  requestEventId?: number;
  runId?: string;
  reason?: string;
  /** For a review attempt: the highest issue comment id when it was handed over (`AttemptFloor`). */
  notesFloor?: number;
}

const recordSchema = z.object({
  key: z.string().min(1),
  at: z.number().finite().nonnegative(),
  kind: z.enum(["review", "publish", "deployment"]),
  outcome: z.enum(INTAKE_OUTCOMES),
  repository: z.string(),
  number: z.number().int(),
  headSha: z.string().optional(),
  requester: z.string().optional(),
  obligation: z.enum(["head", "request"]).optional(),
  requestEventId: z.number().int().positive().optional(),
  runId: z.string().optional(),
  reason: z.string().optional(),
  notesFloor: z.number().int().nonnegative().optional(),
});
const stateSchema = z.object({
  version: z.literal(1),
  webhookId: z.string().optional(),
  assignmentActivatedAt: z.number().finite().nonnegative().optional(),
  records: z.array(recordSchema),
  /** `owner/repo#n` → the search `updated_at` and roles last fully handled. */
  settled: z.record(z.string(), z.string()),
});
type IntakeState = z.output<typeof stateSchema>;

// ── status ────────────────────────────────────────────────────────────────

export type IntakeHealth =
  | "starting"
  | "needs_recovery"
  | "ok"
  | "gh_missing"
  | "gh_signed_out"
  | "no_target"
  | "paused"
  | "queue_full"
  | "rate_limited"
  | "error";

export interface GithubIntakeStatus {
  enabled: true;
  state: IntakeHealth;
  login?: string;
  bot?: { id: string; name: string };
  /** The name the intake's own comments name and sign with: `OMB_GITHUB_INTAKE_PERSONA`, else the target bot's name once it is found. */
  persona?: string;
  webhookId?: string;
  scope: GithubIntakeConfig["scope"];
  owners: string[];
  exclude: string[];
  intervalSeconds: number;
  publishMarker: string;
  assignmentHandoff: boolean;
  assignmentActivatedAt?: number;
  lastPollAt?: number;
  lastSuccessAt?: number;
  nextPollInMs: number;
  lastError?: string;
  /** The latest call GitHub refused with a rate limit: what its headers said, when, and how long the intake then waited. */
  lastRateLimit?: RateLimit & { at: number; waitMs: number };
  /** Open pull requests in `needs_recovery`, as of the last poll that read them. */
  needsRecovery: number;
  /** Review attempts that ran for each `owner/repo#n` in `needs_recovery`. */
  attempts: Record<string, number>;
  /** Minutes since the oldest open review obligation was first handed over, as of the last poll; null when none is open. */
  oldestOwed: number | null;
  /** Run attempts that waited for this account's deployment approval, by their latest outcome. */
  deployments: Partial<Record<IntakeOutcome, number>>;
  recent: IntakeRecord[];
}

export interface PollSummary {
  state: IntakeHealth;
  candidates: number;
  delivered: number;
}

type Webhooks = Pick<WebhookManager, "list" | "create" | "update" | "deliverTrusted">;

export interface GithubIntakeOptions {
  config: GithubIntakeConfig;
  gh: GhRunner;
  /** Durable dedupe state, `<data>/github-intake.json`. */
  file: string;
  webhooks: Webhooks;
  bots: () => ReadonlyArray<{ id: string; name: string }>;
  now?: () => number;
  log?: (line: string) => void;
  /** Wraps each delivery and state write (the server's maintenance claim).
   * Throwing defers the work to the next poll. */
  guard?: <T>(work: () => T) => T;
  concurrency?: number;
  /** Read the existing native execution receipt; absence is never proof of completion. */
  runState?: (runId: string) => RunReceipt | null;
  /** The server's native runs, so work in flight is found even when the intake's own records are lost. */
  runs?: () => ReadonlyArray<RunReceipt & { id: string; webhookId?: string; deliveryId?: string }>;
  /** Stops a native run past its limit and every piece of work its conversation handed out; without it a run is never cut short. */
  cancelRun?: (runId: string, reason: string) => void;
  /** The latest sign of progress of a run's conversation and the work it handed out; unknown means only the hard cap stops a run. */
  progressAt?: ProgressAt;
  /** Whether work a run's conversation handed out is still live: until it ends, the run holds its pull request. */
  workLive?: WorkLive;
  /** A number in [0, 1) that spreads every wait, and the sleep a poll waits between its searches with. */
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

type Role = "requested" | "reviewed" | "organization" | "assigned";

interface Candidate {
  repo: string;
  number: number;
  updatedAt: string;
  roles: Set<Role>;
}

type Deferred = { state: IntakeHealth; message: string; pullRequest?: string; attempts?: number };

const sameLogin = (a: string | undefined | null, b: string) => Boolean(a) && a!.toLowerCase() === b.toLowerCase();
const repoKey = (repo: string, number: number) => `${repo.toLowerCase()}#${number}`;

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

export class GithubIntake {
  private readonly options: GithubIntakeOptions;
  private readonly config: GithubIntakeConfig;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly guard: <T>(work: () => T) => T;
  private readonly excluded: RegExp[];
  private state: IntakeState;
  private accountId?: number;
  private running: Promise<PollSummary> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private failures = 0;
  private active = 0;
  private waiting: Array<() => void> = [];
  private repos: { at: number; list: z.output<typeof repoListSchema> } | null = null;
  private current: {
    state: IntakeHealth;
    login?: string;
    bot?: { id: string; name: string };
    lastPollAt?: number;
    lastSuccessAt?: number;
    lastError?: string;
    nextPollInMs?: number;
    rateLimit?: RateLimit & { at: number; waitMs: number };
    needsRecovery: number;
    attempts: Record<string, number>;
    oldestOwed: number | null;
  } = { state: "starting", needsRecovery: 0, attempts: {}, oldestOwed: null };
  /** The account's notes read once per ended review run. */
  private readonly notes = new Map<string, TeamNotes>();
  /** Progress signals live in memory, so none before this start counts as idleness. */
  private readonly startedAt: number;
  private readonly stoppedRuns = new Set<string>();

  constructor(options: GithubIntakeOptions) {
    this.options = options;
    this.config = options.config;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.log(line));
    this.guard = options.guard ?? ((work) => work());
    this.excluded = this.config.exclude.map(repoPatternRegex);
    this.startedAt = this.now();
    this.state = this.load();
    if (this.config.assignmentHandoff && this.state.assignmentActivatedAt === undefined) {
      this.state.assignmentActivatedAt = this.now();
      this.state.settled = {};
      this.persist();
    }
  }

  // ── lifecycle ──────────────────────────────────────────────────────────

  /** Poll now, then keep polling at the interval (longer while backing off). */
  start(initialDelayMs = 5_000): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.log(`[github-intake] on: ${this.config.scope} scope for bot "${this.config.bot}", every ${this.config.intervalMs / 1_000} s`);
    this.schedule(initialDelayMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.pollOnce();
    }, delayMs);
    this.timer.unref?.();
  }

  status(): GithubIntakeStatus {
    const recent = [...this.state.records].sort((a, b) => b.at - a.at).slice(0, RECENT);
    const persona = this.config.persona ?? this.current.bot?.name.trim();
    return {
      enabled: true,
      state: this.current.state,
      ...(this.current.login ? { login: this.current.login } : {}),
      ...(this.current.bot ? { bot: { ...this.current.bot } } : {}),
      ...(persona ? { persona } : {}),
      ...(this.state.webhookId ? { webhookId: this.state.webhookId } : {}),
      scope: this.config.scope,
      owners: [...this.config.owners],
      exclude: [...this.config.exclude],
      intervalSeconds: this.config.intervalMs / 1_000,
      publishMarker: PUBLISH_MARKER,
      assignmentHandoff: this.config.assignmentHandoff === true,
      ...(this.state.assignmentActivatedAt !== undefined ? { assignmentActivatedAt: this.state.assignmentActivatedAt } : {}),
      ...(this.current.lastPollAt ? { lastPollAt: this.current.lastPollAt } : {}),
      ...(this.current.lastSuccessAt ? { lastSuccessAt: this.current.lastSuccessAt } : {}),
      nextPollInMs: this.current.nextPollInMs ?? this.config.intervalMs,
      ...(this.current.lastError ? { lastError: this.current.lastError } : {}),
      ...(this.current.rateLimit ? { lastRateLimit: { ...this.current.rateLimit } } : {}),
      needsRecovery: this.current.needsRecovery,
      attempts: { ...this.current.attempts },
      oldestOwed: this.current.oldestOwed,
      deployments: this.deploymentCounts(),
      recent,
    };
  }

  /** One poll. Concurrent callers share the poll in flight. Every poll, a manual one too, sets the timer to the wait it chose. */
  pollOnce(): Promise<PollSummary> {
    if (!this.running) {
      this.running = this.poll().finally(() => { this.running = null; this.schedule(this.current.nextPollInMs ?? this.config.intervalMs); });
    }
    return this.running;
  }

  // ── one poll ───────────────────────────────────────────────────────────

  private async poll(): Promise<PollSummary> {
    const summary: PollSummary = { state: "ok", candidates: 0, delivered: 0 };
    this.current.lastPollAt = this.now();
    const previous = this.current.state;
    // Back off on a rate limit, and on a failure before any pull request
    // could be looked at; a single pull request failing does not slow the rest.
    const finish = (state: IntakeHealth, error?: string, backoff = state === "rate_limited", refusal?: RateLimit) => {
      summary.state = state;
      this.current.state = state;
      if (error) this.current.lastError = error;
      else delete this.current.lastError;
      this.failures = backoff ? this.failures + 1 : 0;
      const waitMs = this.current.nextPollInMs = pollDelayMs(this.config.intervalMs, this.failures, refusal && statedWaitMs(refusal, this.now()), this.options.random ?? Math.random);
      if (refusal) this.current.rateLimit = { ...refusal, at: this.now(), waitMs };
      if (state === "ok") this.current.lastSuccessAt = this.now();
      if (state !== previous || (error && state !== "ok")) {
        this.log(`[github-intake] ${state}${refusal ? `: ${refusalLine(refusal, waitMs)}` : ""}${error ? `: ${error}` : ""}`);
      }
      return summary;
    };

    let account: string;
    try {
      const user = await this.api("user", userSchema);
      account = user.login;
      this.accountId = user.id;
      if (this.config.assignmentHandoff && !user.id) return finish("error", "GitHub did not identify the assignment recipient by immutable account id");
    } catch (error) {
      if (error instanceof GhError && error.kind === "missing") return finish("gh_missing", "the gh CLI is not installed or not on PATH");
      if (error instanceof GhError && error.kind === "signed_out") return finish("gh_signed_out", "gh is not signed in; run `gh auth login` as this server's user");
      return this.failed(finish, error);
    }
    this.current.login = account;

    const bot = this.target();
    if ("problem" in bot) return finish("no_target", bot.problem);
    this.current.bot = { id: bot.id, name: bot.name };

    // The deployments are read beside the pull request searches, not after their pauses; a failed search fails the poll afterwards.
    const errors: unknown[] = [];
    const deferred: Deferred[] = [];
    const approving = this.config.deployments?.length ? this.approvals(account, bot, summary, deferred, errors).catch((error: unknown) => { errors.push(error); }) : undefined;
    const candidates = await this.candidates(account).catch((error: unknown) => { errors.push(error); return null; });
    summary.candidates = candidates?.length ?? 0;

    const settled = new Map<string, string>();
    await Promise.all([approving, ...(candidates ?? []).map(async (candidate) => {
      const signature = `${DECISIONS}|${candidate.updatedAt}|${[...candidate.roles].sort().join(",")}|`;
      const key = repoKey(candidate.repo, candidate.number);
      const prior = this.state.settled[key];
      const resettleMs = (this.config.resettleMinutes ?? INTAKE_DEFAULTS.resettleMinutes) * 60_000;
      if (prior?.startsWith(signature) && this.now() - Number(prior.slice(signature.length)) < resettleMs && !this.needsReconciliation(candidate)) {
        settled.set(key, prior);
        return;
      }
      try {
        const done = await this.handle(candidate, account, bot, summary, deferred);
        if (done) settled.set(key, `${signature}${this.now()}`);
      } catch (error) {
        errors.push(error);
      }
    })]);

    // Keep only the pull requests this poll still saw: closed ones drop out.
    if (candidates) this.state.settled = Object.fromEntries(settled);
    const recovering = deferred.filter((entry) => entry.state === "needs_recovery");
    this.current.needsRecovery = new Set(recovering.map((entry) => entry.pullRequest)).size;
    this.current.attempts = Object.fromEntries(recovering.map((entry) => [entry.pullRequest!, entry.attempts ?? 1]));
    if (candidates) this.current.oldestOwed = oldestOwed(this.state.records, candidates, this.now());
    this.persist();

    // Every problem of the poll is in its message, so none masks another.
    const message = [...deferred.map((entry) => entry.message), ...errors.map(errorText)].join("; ");
    const refusal = longestRefusal(errors, this.now());
    if (refusal) return finish("rate_limited", message, true, refusal);
    if (!candidates) return finish("error", message, true);
    if (deferred.length) return finish(deferred[0].state, message);
    if (errors.length) return finish("error", message);
    return finish("ok");
  }

  private failed(finish: (state: IntakeHealth, error?: string, backoff?: boolean, refusal?: RateLimit) => PollSummary, error: unknown): PollSummary {
    if (error instanceof GhError && error.kind === "rate_limited") return finish("rate_limited", errorText(error), true, error.limit ?? {});
    return finish("error", errorText(error), true);
  }

  private target(): { id: string; name: string } | { problem: string } {
    const wanted = this.config.bot;
    const bots = this.options.bots();
    const byId = bots.find((bot) => bot.id === wanted);
    if (byId) return byId;
    const named = bots.filter((bot) => bot.name.trim().toLowerCase() === wanted.toLowerCase());
    if (named.length === 1) return named[0];
    return {
      problem: named.length
        ? `${named.length} bots are named "${wanted}"; set OMB_GITHUB_INTAKE_BOT to one bot's id`
        : `no bot has the id or name "${wanted}" (OMB_GITHUB_INTAKE_BOT)`,
    };
  }

  // ── finding candidates ─────────────────────────────────────────────────

  private async candidates(account: string): Promise<Candidate[]> {
    const spaced = spacedSearches((this.config.searchGapSeconds ?? INTAKE_DEFAULTS.searchGapSeconds) * 1_000, { now: this.now, sleep: this.options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))), random: this.options.random ?? Math.random });
    const found = new Map<string, Candidate>();
    const add = (items: z.output<typeof searchSchema>["items"], role: Role, allow?: (repo: string) => boolean) => {
      for (const item of items) {
        const match = item.repository_url.match(/\/repos\/([^/]+\/[^/]+)$/);
        if (!match) continue;
        const repo = match[1];
        if (!this.ownerAllowed(repo)) continue;
        if (allow && !allow(repo)) continue;
        const key = repoKey(repo, item.number);
        const candidate = found.get(key) ?? { repo, number: item.number, updatedAt: item.updated_at, roles: new Set() };
        candidate.roles.add(role);
        found.set(key, candidate);
      }
    };

    add(await this.search(`is:pr is:open archived:false review-requested:${account}`, spaced), "requested");
    add(await this.search(`is:pr is:open archived:false draft:false reviewed-by:${account}`, spaced), "reviewed");
    add(await this.search(`is:pr is:open archived:false assignee:${account}`, spaced), "assigned");

    if (this.config.scope === "organization") {
      const pushable = new Map<string, { owner: string; type: string }>();
      for (const repo of await this.pushableRepos()) {
        if (repo.archived || !repo.permissions?.push) continue;
        if (!this.ownerAllowed(repo.full_name) || this.isExcluded(repo.full_name)) continue;
        pushable.set(repo.full_name.toLowerCase(), { owner: repo.owner.login, type: repo.owner.type ?? "User" });
      }
      const owners = new Map<string, string>();
      for (const { owner, type } of pushable.values()) owners.set(owner.toLowerCase(), `${type === "Organization" ? "org" : "user"}:${owner}`);
      for (const qualifier of owners.values()) {
        add(await this.search(`is:pr is:open archived:false draft:false ${qualifier}`, spaced), "organization", (repo) => pushable.has(repo.toLowerCase()));
      }
    }
    return [...found.values()];
  }

  private ownerAllowed(repo: string): boolean {
    if (!this.config.owners.length) return true;
    return this.config.owners.includes(repo.split("/")[0].toLowerCase());
  }

  private isExcluded(repo: string): boolean {
    return this.excluded.some((pattern) => pattern.test(repo));
  }

  private async search(query: string, spaced: ReturnType<typeof spacedSearches>): Promise<z.output<typeof searchSchema>["items"]> {
    const items: z.output<typeof searchSchema>["items"] = [];
    for (let page = 1; page <= SEARCH_PAGES; page++) {
      const result = await spaced(() => this.api(`search/issues?q=${encodeURIComponent(query)}&per_page=100&page=${page}`, searchSchema));
      items.push(...result.items);
      if (result.items.length < 100) break;
    }
    return items;
  }

  private async pushableRepos(): Promise<z.output<typeof repoListSchema>> {
    if (this.repos && this.now() - this.repos.at < REPO_REFRESH_MS) return this.repos.list;
    const repos = await this.pages("user/repos?affiliation=owner,collaborator,organization_member", repoListSchema);
    this.repos = { at: this.now(), list: repos };
    return repos;
  }

  // ── one pull request ───────────────────────────────────────────────────

  /** True when everything this pull request asked for is handled. */
  private async handle(candidate: Candidate, account: string, bot: { id: string; name: string }, summary: PollSummary, deferred: Deferred[]): Promise<boolean> {
    const { repo, number } = candidate;
    const pr = await this.api(`repos/${repo}/pulls/${number}`, pullSchema);
    if (pr.state !== "open") return true;
    const head = pr.head.sha;
    const author = pr.user?.login ?? "";
    const assigned = (pr.assignees ?? []).some((user) => sameLogin(user.login, account));
    let roles: ReadonlySet<string> = candidate.roles;
    if (!pr.draft && assigned && this.config.assignmentHandoff) {
      const handoff = await this.assignment(repo, number, pr, account, bot, summary, deferred);
      // One completion owner: a review the assignment still needs goes first, then its completion.
      if (handoff === "review") roles = new Set([...candidate.roles, "assignment_review"]);
      else if (handoff !== null) return handoff;
    }
    let done = true;

    if (roles.has("requested") || roles.has("reviewed") || roles.has("organization") || roles.has("assignment_review")) {
      if (sameLogin(author, account)) {
        const ownKey = `own:${repo}#${number}@${head}`;
        if (!this.hasRecord(ownKey)) {
          this.record({ key: ownKey, kind: "review", outcome: "needs_human_approval", repository: repo, number, headSha: head, reason: "authored by this account; a person approves it" });
          this.log(`[github-intake] ${repo}#${number} at ${head.slice(0, 12)} is this account's own pull request: it needs human approval`);
        }
      } else if (!pr.draft) {
        let read: Promise<z.output<typeof reviewsSchema>> | undefined;
        const reviews = () => (read ??= this.pages(`repos/${repo}/pulls/${number}/reviews`, reviewsSchema));
        const plan = await reviewPlan({
          reviews,
          events: () => this.pages(`repos/${repo}/issues/${number}/events`, eventsSchema),
          committerDate: async () => (await this.api(`repos/${repo}/commits/${head}`, commitSchema)).commit.committer?.date,
        }, { repository: repo, number, head, author, roles, records: this.state.records,
          account: { login: account, id: this.accountId }, requestedReviewers: pr.requested_reviewers ?? [],
        });
        if (plan.action === "answered") {
          this.recordOnce({ key: answeredKey(this.state.records, repo, number, head), kind: "review", outcome: "already_reviewed", repository: repo, number, headSha: head, reason: plan.reason });
        } else if (plan.action === "covered") {
          const receipt = this.receipt(plan.record.runId);
          if (this.options.runState && !ACTIVE_RUN.includes(receipt?.status ?? "")) {
            done = await this.afterAttempt({ ...plan, receipt, pr, account, bot, summary, deferred, reviews });
          }
        } else if (this.hasActiveRun(repo, number)) {
          done = false; // one review at a time: earlier work on this pull request finishes first
        } else {
          done = this.deliver(bot, deferred, summary, {
            key: plan.key, kind: "review", repository: repo, number, headSha: head, requester: plan.requester, ...plan.record, notesFloor: await this.notesFloor(repo),
            payload: { ...this.payload("review", plan.reason, account, repo, pr, plan.requester), ...plan.extras },
          }) && done;
        }
      }
    }

    if (candidate.roles.has("assigned") && !pr.draft && (pr.assignees ?? []).some((assignee) => sameLogin(assignee.login, account))) {
      done = (await this.publications(repo, number, pr, account, bot, summary, deferred)) && done;
    }
    return done;
  }

  /** Native work of this pull request in flight: by the intake's records, or by its webhook's runs when the records are lost. */
  private hasActiveRun(repo: string, number: number): boolean {
    const hook = this.findWebhook();
    return this.state.records.some((record) => record.repository.toLowerCase() === repo.toLowerCase() && record.number === number &&
      ACTIVE_RUN.includes(this.receipt(record.runId)?.status ?? "")) ||
      Boolean(hook && this.options.runs?.().some((run) => run.webhookId === hook.id && deliveryConcerns(run.deliveryId, repo, number) && ACTIVE_RUN.includes(this.receipt(run.id, run)?.status ?? "")));
  }

  /** A native run's receipt as it holds the pull request (`runStanding`); one past its limits is stopped with its delegated work first. */
  private receipt(runId: string | undefined, known?: RunReceipt): RunReceipt | null {
    const run = known ?? (runId ? this.options.runState?.(runId) ?? null : null);
    if (!runId || !run) return run;
    const { run: standing, stop } = runStanding(run, this.now(), {
      idleMs: (this.config.runIdleMinutes ?? INTAKE_DEFAULTS.runIdleMinutes) * 60_000, maxMs: (this.config.runMaxMinutes ?? INTAKE_DEFAULTS.runMaxMinutes) * 60_000,
    }, { workLive: this.options.workLive, progressAt: this.options.progressAt, since: this.startedAt });
    if (!stop || !this.options.cancelRun) return standing;
    this.options.cancelRun(runId, stop);
    if (!this.stoppedRuns.has(runId)) this.log(`[github-intake] stopped run ${runId} and the work it handed out: ${stop}`);
    this.stoppedRuns.add(runId);
    return afterStop(run, stop, this.now(), this.options.workLive);
  }

  /** A review attempt ended without a verdict on the head. The run's own
   * blocked comment escalates at once; otherwise the next attempt goes out
   * after its backoff, with what the last one left, and only the last attempt
   * escalates. */
  private async afterAttempt(work: {
    record: IntakeRecord; delivery: ReviewDelivery; receipt: RunReceipt | null; pr: z.output<typeof pullSchema>; account: string;
    bot: { id: string; name: string }; summary: PollSummary; deferred: Deferred[]; reviews: () => Promise<z.output<typeof reviewsSchema>>;
  }): Promise<boolean> {
    const { record, delivery, receipt, pr, account, bot } = work;
    const { repository: repo, number } = record;
    const head = pr.head.sha;
    const attempt = attemptOf(record.key);
    const attempts = Math.max(attempt, this.config.reviewAttempts ?? INTAKE_DEFAULTS.reviewAttempts);
    const delivered = this.state.records.find((entry) => entry.key === record.key) ?? record;
    const notes = this.notes.get(`${record.key}|${record.runId}`) ?? await this.readNotes(work, { notesFloor: delivered.notesFloor, deliveredAt: delivered.at });
    const { blocked } = notes;
    if (!blocked && attempt < attempts) {
      if (this.now() < retryAt(attempt + 1, receipt, delivered.at) || this.hasActiveRun(repo, number)) return false;
      return this.deliver(bot, work.deferred, work.summary, {
        ...delivery.record, key: attemptKey(delivery.key, attempt + 1), kind: "review", repository: repo, number, headSha: head, requester: delivery.requester, notesFloor: await this.notesFloor(repo),
        payload: { ...this.payload("review", delivery.reason, account, repo, pr, delivery.requester), ...delivery.extras,
          attempt: { number: attempt + 1, of: attempts }, previous_attempt: previousAttempt(attempt, record.runId, receipt, notes.progress) },
      });
    }
    const categories = attemptCategories(attempt, Boolean(blocked), (n) => this.latestRecord(attemptKey(delivery.key, n)), this.options.runState);
    this.recovery(record, work.deferred, `Native review run ${receipt?.status ?? "unavailable"} (${categories.at(-1)}) after ${attempt} of ${attempts} attempts; no current-head GitHub verdict. Inspect worker/delegation receipts before recovering this review.`, attempt);
    await this.tellRecovery(repo, number, head, account, recoveryNotice(head, this.config.persona ?? bot.name.trim(), categories, { escalate: this.config.escalate, blocked, earlierBlocked: notes.earlierBlocked }));
    return true;
  }

  /** The account's comments and review bodies since the head was first handed over; one read per ended run. */
  private async readNotes(work: { record: IntakeRecord; pr: z.output<typeof pullSchema>; account: string; reviews: () => Promise<z.output<typeof reviewsSchema>> }, attempt: AttemptFloor): Promise<TeamNotes> {
    const { record, pr, account } = work;
    const since = headSince(this.state.records, record, pr.head.sha);
    const comments = await this.pages(`repos/${record.repository}/issues/${record.number}/comments?since=${new Date(since).toISOString()}`, commentsSchema);
    const notes = teamNotes({
      comments: comments.map((comment) => ({ ...comment, at: comment.created_at })), reviews: (await work.reviews()).map((review) => ({ ...review, at: review.submitted_at })),
    }, account, pr.head.sha, since, recoveryLead(pr.head.sha), attempt);
    if (this.notes.size >= 1_000) this.notes.clear();
    this.notes.set(`${record.key}|${record.runId}`, notes);
    return notes;
  }

  /** Read before every review attempt is handed over; a failed read hands nothing over in this poll. */
  private readonly notesFloor = async (repo: string) => notesFloorOf(await this.api(`repos/${repo}/issues/comments?sort=created&direction=desc&per_page=10`, commentsSchema));

  /** Waiting deployments this account may approve, each attempt handed over
   * once with its facts, and how each handed-over attempt ended (server/github-intake-deployments.ts). */
  private async approvals(account: string, bot: { id: string }, summary: PollSummary, deferred: Deferred[], errors: unknown[]): Promise<void> {
    const api = <T>(path: string, schema: z.ZodType<T>) => this.api(path, schema);
    const reads = deploymentReads(api, (path) => this.limited(() => ghText(this.options.gh, path)));
    const scan = await pendingApprovals(reads, this.config.deployments ?? [], this.accountId, errors);
    for (const approval of scan.approvals) {
      const base = approvalRecord(approval);
      const prior = this.latestRecord(approval.key);
      if (approval.own) {
        this.recordOnce({ ...base, outcome: "ignored", reason: "started by this account, which never approves its own run" });
      } else if (prior && HANDED_OVER.includes(prior.outcome)) {
        const receipt = this.receipt(prior.runId);
        if (this.options.runState && !ACTIVE_RUN.includes(receipt?.status ?? "")) {
          this.recovery(prior, deferred, `Native approval run ${receipt?.status ?? "unavailable"}; the deployment still waits for this account. Check the GitHub run and native receipts before handing it over again.`);
        }
      } else {
        const facts = await deploymentFacts(reads, approval).catch((error: unknown) => { errors.push(error); });
        if (facts) this.deliver(bot, deferred, summary, { ...base, payload: approvalPayload(approval, account, facts, await runPull(api, approval, errors)) });
      }
    }
    for (const record of this.latestDeployments()) {
      if (!HANDED_OVER.includes(record.outcome) || !scan.read.has(record.repository) || scan.waiting.has(record.key)) continue;
      const decision = await deploymentDecision(reads, record).catch((error: unknown) => { errors.push(error); });
      if (decision) this.record({ ...record, ...decision });
    }
  }

  private latestDeployments(): IntakeRecord[] {
    return [...new Map(this.state.records.filter((record) => record.kind === "deployment").map((record) => [record.key, record])).values()];
  }

  private deploymentCounts(): Partial<Record<IntakeOutcome, number>> {
    const counts: Partial<Record<IntakeOutcome, number>> = {};
    for (const record of this.latestDeployments()) counts[record.outcome] = (counts[record.outcome] ?? 0) + 1;
    return counts;
  }

  /** Assignment itself is the scoped handoff; only new, attributable events
   * qualify. A head without an independent approval gets its review first
   * ("review"); the completion follows from the same assignment once the
   * head is approved. A refused assignment returns null after one comment. */
  private async assignment(
    repo: string, number: number, pr: z.output<typeof pullSchema>, account: string,
    bot: { id: string; name: string }, summary: PollSummary, deferred: Deferred[],
  ): Promise<boolean | null | "review"> {
    const events = await this.pages(`repos/${repo}/issues/${number}/events`, eventsSchema, true);
    const event = events.filter((entry) => ["assigned", "unassigned"].includes(entry.event) &&
      sameLogin(entry.assignee?.login, account)).at(-1);
    const eventKey = `assignment:${repo}#${number}:${event?.id ?? "unverified"}`;
    const head = pr.head.sha;
    // REST issue events use assigner for the initiator; actor may be the recipient.
    const requester = event?.assigner?.login ?? "";
    const base = { key: eventKey, kind: "publish" as const, repository: repo, number, headSha: head, requester };
    const persona = this.config.persona ?? bot.name.trim();
    let refusal: string | undefined;
    if (!event?.id || event.event !== "assigned" || !event.assigner?.id || event.assignee?.id !== this.accountId ||
      !(pr.assignees ?? []).some((user) => sameLogin(user.login, account) && user.id === this.accountId)) {
      refusal = "The current assignment has no verifiable GitHub event and immutable actor/recipient identities";
    } else if (!(Date.parse(event.created_at) > (this.state.assignmentActivatedAt ?? this.now()))) {
      refusal = "The assignment is from before assignment handoff activation; reassign to explicitly hand it over";
    } else if (event.assigner.id === this.accountId || sameLogin(requester, account)) {
      refusal = "Self-assignment does not create a publication mandate";
    } else if (!await this.canWrite(repo, requester, event.assigner.id)) {
      refusal = "The assignment actor no longer has the verified write, maintain or admin role";
    }
    if (refusal) {
      this.recordOnce({ ...base, outcome: "ignored", reason: refusal });
      const id = event?.id ?? "unverified";
      await this.tellOnce(repo, number, head, account, {
        key: `assignment-notice:${repo}#${number}:${id}`, kind: "publish", lead: refusedLead(id),
        body: refusedNotice(id, refusal, persona), what: "its assignment was not taken over",
      });
      return null;
    }
    // A handoff is keyed by its assignment and the head it completes; one keyed
    // by the assignment alone covers the head it names.
    const key = `${eventKey}@${head}`;
    const legacy = this.latestRecord(eventKey);
    const prior = this.latestRecord(key) ?? (legacy?.headSha === head && HANDED_OVER.includes(legacy.outcome) ? legacy : undefined);
    if (prior && HANDED_OVER.includes(prior.outcome)) {
      const receipt = this.receipt(prior.runId);
      if (this.options.runState && !["queued", "running", "waiting"].includes(receipt?.status ?? "")) {
        this.recovery(prior, deferred, `Native handoff run ${receipt?.status ?? "unavailable"}; PR is still open and assigned. Verify native workers and the current mandate; do not replay publication as a review.`);
        await this.tellOnce(repo, number, head, account, {
          key: `completion-notice:${repo}#${number}@${head}`, kind: "publish", lead: completionLead(head),
          body: completionNotice(head, persona, this.config.escalate), what: "its completion ended without a result",
        });
      }
      return true;
    }
    if (!await this.approvedHead(repo, number, pr, account)) {
      if (!sameLogin(pr.user?.login, account)) return "review";
      await this.tellOnce(repo, number, head, account, {
        key: `approval-notice:${repo}#${number}@${head}`, kind: "publish", lead: approvalLead(head),
        body: approvalNotice(head, persona), what: "its head waits for a person's approval",
      });
      return true;
    }
    // Assignment can arrive after a review was already handed to a worker.
    // Wait for existing native work instead of starting a concurrent publisher.
    if (this.hasActiveRun(repo, number)) return false;
    return this.deliver(bot, deferred, summary, {
      ...base, key,
      payload: {
        ...this.payload("publish", "assignment_handoff", account, repo, pr, requester),
        assignment: {
          event_id: event!.id!, actor: requester, actor_id: event!.assigner!.id!,
          assignee: account, assignee_id: this.accountId!, created_at: event!.created_at,
        },
      },
    });
  }

  private needsReconciliation(candidate: Candidate): boolean {
    if (this.config.assignmentHandoff && candidate.roles.has("assigned")) return true;
    if (!this.options.runState) return false;
    const latest = [...this.state.records].reverse().find((record) =>
      record.repository.toLowerCase() === candidate.repo.toLowerCase() && record.number === candidate.number && record.kind === "review" && record.outcome !== "notified");
    if (!latest || !HANDED_OVER.includes(latest.outcome)) return false;
    return !ACTIVE_RUN.includes(this.receipt(latest.runId)?.status ?? "");
  }

  private recovery(prior: IntakeRecord, deferred: Deferred[], reason: string, attempts?: number): void {
    this.recordOnce({ ...prior, outcome: "needs_recovery", reason });
    deferred.push({ state: "needs_recovery", message: `${prior.repository}#${prior.number}: ${reason}`, pullRequest: repoKey(prior.repository, prior.number), attempts });
  }

  /** An independent approval of the exact head, submitted after it last
   * changed: this account's, or a live writer's other than the author's, and
   * no current request for changes. */
  private async approvedHead(repo: string, number: number, pr: z.output<typeof pullSchema>, account: string): Promise<boolean> {
    const head = pr.head.sha;
    const verdicts = await headVerdicts({
      reviews: () => this.pages(`repos/${repo}/pulls/${number}/reviews`, reviewsSchema),
      events: () => this.pages(`repos/${repo}/issues/${number}/events`, eventsSchema),
      committerDate: async () => (await this.api(`repos/${repo}/commits/${head}`, commitSchema)).commit.committer?.date,
    }, head, pr.user?.login ?? "");
    if (verdicts.rejected) return false;
    for (const user of verdicts.approvers) {
      if (sameLogin(user.login, account)) {
        if (user.id === undefined || user.id === this.accountId) return true;
      } else if (await this.canWrite(repo, user.login, user.id)) {
        return true;
      }
    }
    return false;
  }

  /** One conversation comment per head. The record is pruned with age and
   * lost with the state file, so the account's own earlier comment on the
   * pull request counts too, and a conversation too long to read completely
   * gets none. A failed post is tried again on a later poll; a rate limit also makes the poll wait. */
  private async tellRecovery(repo: string, number: number, head: string, account: string, notice: string): Promise<void> {
    await this.tellOnce(repo, number, head, account, {
      key: `recovery-notice:${repo}#${number}@${head}`, kind: "review", lead: recoveryLead(head), body: notice,
      what: "its review run ended without a verdict",
    });
  }

  /** One conversation comment for `key`, found again by its first words. */
  private async tellOnce(repo: string, number: number, head: string, account: string, notice: { key: string; kind: IntakeKind; lead: string; body: string; what: string }): Promise<void> {
    if (this.hasRecord(notice.key)) return;
    const path = `repos/${repo}/issues/${number}/comments`;
    let url: string | undefined;
    try {
      const earlier = (await this.pages(path, commentsSchema, true)).find((comment) =>
        sameLogin(comment.user?.login, account) && (comment.body ?? "").startsWith(notice.lead));
      url = earlier ? earlier.html_url : (await this.post(path, postedSchema, { body: notice.body })).html_url;
      if (!earlier) this.log(`[github-intake] ${repo}#${number} at ${head.slice(0, 12)}: told the pull request that ${notice.what}`);
    } catch (error) {
      this.log(`[github-intake] ${repo}#${number} at ${head.slice(0, 12)}: could not tell the pull request that ${notice.what}, trying again next poll: ${errorText(error)}`);
      if (error instanceof GhError && error.kind === "rate_limited") throw error;
      return;
    }
    this.record({ key: notice.key, kind: notice.kind, outcome: "notified", repository: repo, number, headSha: head, reason: `told the pull request that ${notice.what}${url ? `: ${url}` : ""}` });
  }

  private async publications(
    repo: string, number: number, pr: z.output<typeof pullSchema>, account: string,
    bot: { id: string }, summary: PollSummary, deferred: Deferred[],
  ): Promise<boolean> {
    const comments = await this.pages(`repos/${repo}/issues/${number}/comments`, commentsSchema);
    const instructions = comments.filter((comment) =>
      hasPublishMarker(comment.body ?? "") &&
      !sameLogin(comment.user?.login, account) &&
      !this.hasRecord(`publish:${repo}#${number}:${comment.id}`));
    if (!instructions.length) return true;

    // An instruction counts only after the latest assignment to this account,
    // which only the complete event history establishes: past the verification
    // bound this throws, and the pull request waits instead of trusting an
    // older assignment (the same rule as the assignment handoff).
    const events = await this.pages(`repos/${repo}/issues/${number}/events`, eventsSchema, true);
    const assignedAt = events
      .filter((event) => event.event === "assigned" && sameLogin(event.assignee?.login, account))
      .map((event) => Date.parse(event.created_at))
      .filter(Number.isFinite)
      .reduce((latest, at) => Math.max(latest, at), Number.NEGATIVE_INFINITY);

    let done = true;
    const writers = new Map<string, boolean>();
    for (const comment of instructions) {
      const key = `publish:${repo}#${number}:${comment.id}`;
      const requester = comment.user?.login ?? "";
      const base = { key, kind: "publish" as const, repository: repo, number, headSha: pr.head.sha, requester };
      // GitHub timestamps have one-second resolution: a comment in the same
      // second as the assignment cannot be ordered after it, so it fails closed.
      if (!(Date.parse(comment.created_at) > assignedAt)) {
        this.record({ ...base, outcome: "ignored", reason: "the instruction is older than the assignment to this account" });
        this.log(`[github-intake] ${repo}#${number}: ignored a publish instruction by ${requester} from before the assignment`);
        continue;
      }
      let writer = writers.get(requester.toLowerCase());
      if (writer === undefined) {
        writer = requester ? await this.canWrite(repo, requester) : false;
        writers.set(requester.toLowerCase(), writer);
      }
      if (!writer) {
        this.record({ ...base, outcome: "ignored", reason: "the author has no write, maintain or admin role on the repository" });
        this.log(`[github-intake] ${repo}#${number}: ignored a publish instruction by ${requester || "an unknown user"}, who cannot write to the repository`);
        continue;
      }
      done = this.deliver(bot, deferred, summary, {
        ...base,
        payload: {
          ...this.payload("publish", "publish_instruction", account, repo, pr, requester),
          instruction: {
            comment_id: comment.id,
            ...(comment.html_url ? { url: comment.html_url } : {}),
            author: requester,
            created_at: comment.created_at,
            marker: PUBLISH_MARKER,
          },
        },
      }) && done;
    }
    return done;
  }

  private async canWrite(repo: string, user: string, expectedId?: number): Promise<boolean> {
    try {
      const permission = await this.api(`repos/${repo}/collaborators/${encodeURIComponent(user)}/permission`, permissionSchema);
      if (expectedId !== undefined && permission.user?.id !== expectedId) return false;
      return ["admin", "maintain", "write"].includes(permission.role_name ?? "") || ["admin", "write"].includes(permission.permission ?? "");
    } catch (error) {
      if (error instanceof GhError && error.kind === "not_found") return false;
      throw error;
    }
  }

  private payload(kind: IntakeKind, reason: string, account: string, repo: string, pr: z.output<typeof pullSchema>, requester: string): Record<string, JsonValue> {
    return {
      source: "lazurio-github-intake",
      kind,
      reason,
      account,
      repository: repo,
      number: pr.number,
      url: pr.html_url,
      head_sha: pr.head.sha,
      ...(pr.base?.ref ? { base_ref: pr.base.ref } : {}),
      title: pr.title.slice(0, 300),
      author: pr.user?.login ?? "",
      requester,
    };
  }

  // ── delivery ───────────────────────────────────────────────────────────

  private deliver(
    bot: { id: string },
    deferred: Deferred[],
    summary: PollSummary,
    work: { key: string; kind: IntakeKind; repository: string; number: number; headSha: string; requester: string; obligation?: "head" | "request"; requestEventId?: number; notesFloor?: number; payload: Record<string, JsonValue> },
  ): boolean {
    // After one refusal this poll stops trying: one refused attempt per poll,
    // never one per pull request.
    if (deferred.some((entry) => entry.state !== "needs_recovery")) return false;
    let result: WebhookReceiveResult | null;
    try {
      result = this.guard(() => {
        const hook = this.webhook(bot.id);
        if (!hook.enabled) throw Object.assign(new Error(`the "${hook.name}" webhook is paused`), { status: 409 });
        const event: WebhookEvent = {
          payload: work.payload,
          contentType: "application/json",
          eventName: `github.${work.kind}`,
          userAgent: USER_AGENT,
          deliveryId: deliveryIdFor(work.key),
        };
        return this.options.webhooks.deliverTrusted(hook.id, event);
      });
    } catch (error) {
      const status = (error as { status?: unknown })?.status;
      deferred.push({
        state: status === 409 ? "paused" : status === 429 ? "queue_full" : "error",
        message: errorText(error),
      });
      return false;
    }
    if (!result) {
      deferred.push({ state: "error", message: "the intake webhook disappeared during delivery" });
      return false;
    }
    const outcome: IntakeOutcome = result.duplicate ? "duplicate" : "delivered";
    this.record({
      key: work.key, kind: work.kind, outcome, repository: work.repository, number: work.number,
      headSha: work.headSha, requester: work.requester, ...(work.obligation ? { obligation: work.obligation } : {}), ...(work.requestEventId ? { requestEventId: work.requestEventId } : {}), ...(result.runId ? { runId: result.runId } : {}), ...(work.notesFloor !== undefined ? { notesFloor: work.notesFloor } : {}),
    });
    if (!result.duplicate) summary.delivered++;
    this.log(`[github-intake] ${work.kind} ${work.repository}#${work.number} at ${work.headSha.slice(0, 12)} ${outcome === "delivered" ? `handed to the bot (run ${result.runId ?? "?"})` : "was already handed over"}`);
    return true;
  }

  /** The managed webhook of the intake: found by its record, or by name and
   * event types when the record was lost; created on first use; moved when
   * the target bot changes. */
  private findWebhook(): WebhookTrigger | undefined {
    const hooks = this.options.webhooks.list();
    return hooks.find((candidate) => candidate.id === this.state.webhookId)
      ?? hooks.find((candidate) => candidate.name === INTAKE_WEBHOOK_NAME && candidate.eventTypes?.includes("github.review"));
  }

  private webhook(botId: string): WebhookTrigger {
    let hook = this.findWebhook();
    if (!hook) {
      hook = this.options.webhooks.create({
        name: INTAKE_WEBHOOK_NAME,
        prompt: INTAKE_WEBHOOK_PROMPT,
        botId,
        eventTypes: [...INTAKE_EVENT_TYPES],
        maxPendingRuns: INTAKE_MAX_PENDING_RUNS,
      }).webhook;
      this.log(`[github-intake] created the "${INTAKE_WEBHOOK_NAME}" webhook for bot ${botId}`);
    } else if (hook.botId !== botId) {
      // A hook left with an earlier target moves to the new one, switched on again.
      hook = this.options.webhooks.update(hook.id, { botId, enabled: true }) ?? hook;
      this.log(`[github-intake] moved the "${INTAKE_WEBHOOK_NAME}" webhook to bot ${botId}`);
    }
    // Upgrade only the shipped instructions; preserve operator-authored custom text.
    if (!INTAKE_EVENT_TYPES.every((type) => hook!.eventTypes?.includes(type))) {
      hook = this.options.webhooks.update(hook.id, { eventTypes: [...new Set([...(hook.eventTypes ?? []), ...INTAKE_EVENT_TYPES])] }) ?? hook;
    }
    if (SHIPPED_INTAKE_WEBHOOK_PROMPTS.includes(hook.prompt)) {
      hook = this.options.webhooks.update(hook.id, { prompt: INTAKE_WEBHOOK_PROMPT }) ?? hook;
    }
    if (this.state.webhookId !== hook.id) {
      this.state.webhookId = hook.id;
      this.persist();
    }
    return hook;
  }

  // ── records and persistence ────────────────────────────────────────────

  private latestRecord(key: string): IntakeRecord | undefined {
    return [...this.state.records].reverse().find((record) => record.key === key);
  }

  private recordOnce(entry: Omit<IntakeRecord, "at">): void {
    const prior = this.latestRecord(entry.key);
    if (prior?.outcome === entry.outcome && prior?.reason === entry.reason && prior?.runId === entry.runId) return;
    this.record(entry);
  }

  private hasRecord(key: string): boolean {
    return this.state.records.some((record) => record.key === key);
  }

  private record(entry: Omit<IntakeRecord, "at">): void {
    this.state.records.push({ ...entry, at: this.now() });
    this.persist();
  }

  private load(): IntakeState {
    try {
      const parsed = stateSchema.safeParse(JSON.parse(readFileSync(this.options.file, "utf8")));
      if (parsed.success) return parsed.data;
      this.log(`[github-intake] ignoring an unreadable ${this.options.file}; webhook receipts still prevent duplicate runs`);
    } catch {
      // No file yet.
    }
    return { version: 1, records: [], settled: {} };
  }

  /** Writes the state under the guard. While a backup or restore owns the
   * quiet workspace the guard refuses, the file stays untouched and the state
   * waits in memory for the next write; a failing write still throws. */
  private persist(): void {
    const cutoff = this.now() - RECORD_TTL_MS;
    this.state.records = this.state.records.filter((record) => record.at >= cutoff).slice(-MAX_RECORDS);
    let writing = false;
    try {
      this.guard(() => {
        writing = true;
        mkdirSync(dirname(this.options.file), { recursive: true });
        writeFileAtomic(this.options.file, JSON.stringify(this.state, null, 2), { mode: 0o600 });
      });
    } catch (error) {
      if (writing) throw error;
    }
  }

  // ── gh plumbing ────────────────────────────────────────────────────────

  private async pages<T>(path: string, schema: z.ZodType<T[]>, requireComplete = false): Promise<T[]> {
    const items: T[] = [];
    const joiner = path.includes("?") ? "&" : "?";
    for (let page = 1; page <= LIST_PAGES; page++) {
      const batch = await this.api(`${path}${joiner}per_page=100&page=${page}`, schema);
      items.push(...batch);
      if (batch.length < 100) break;
      if (requireComplete && page === LIST_PAGES) throw new GhError("failed", `The GitHub history of ${path} exceeds the verification bound of ${LIST_PAGES * 100} entries`);
    }
    return items;
  }

  private post<T>(path: string, schema: z.ZodType<T>, fields: Record<string, string>): Promise<T> {
    return this.api(path, schema, ["--method", "POST", ...Object.entries(fields).flatMap(([name, value]) => ["-f", `${name}=${value}`])]);
  }

  private async api<T>(path: string, schema: z.ZodType<T>, flags: readonly string[] = []): Promise<T> {
    const result = await this.limited(() => this.options.gh(["api", ...flags, path]));
    if (!result.ok) throw ghFailure(path, result);
    let value: unknown;
    try {
      value = JSON.parse(result.stdout);
    } catch {
      throw new GhError("failed", `gh api ${path.split("?")[0]}: the response is not JSON`);
    }
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new GhError("failed", `gh api ${path.split("?")[0]}: unexpected response`);
    return parsed.data;
  }

  private async limited<T>(work: () => Promise<T>): Promise<T> {
    while (this.active >= Math.max(1, this.options.concurrency ?? GH_CONCURRENCY)) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await work();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}
