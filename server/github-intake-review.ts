// Lazurio MausBot GitHub intake: which review of a pull request's exact head
// the account still owes, decided from GitHub's records alone. The intake
// (server/github-intake.ts) asks GitHub and delivers; the contract is
// docs/lazurio-github-intake.md and server/github-intake.test.ts.
import { createHash } from "node:crypto";
import { z } from "zod";

import type { JsonValue } from "./schema.ts";

export const login = z.object({ login: z.string(), id: z.number().int().positive().optional(), type: z.string().optional() });
export const reviewsSchema = z.array(z.object({
  user: login.nullable().optional(),
  commit_id: z.string().nullable().optional(),
  state: z.string(),
  submitted_at: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  html_url: z.string().optional(),
}));
export const eventsSchema = z.array(z.object({
  id: z.number().int().positive().optional(),
  event: z.string(),
  actor: login.nullable().optional(),
  assigner: login.nullable().optional(),
  assignee: login.nullable().optional(),
  requested_reviewer: login.nullable().optional(),
  review_requester: login.nullable().optional(),
  created_at: z.string(),
}));
export const commitSchema = z.object({ commit: z.object({ committer: z.object({ date: z.string().optional() }).nullable().optional() }) });

type GithubUser = z.output<typeof login>;
export type GithubReview = z.output<typeof reviewsSchema>[number];
type GithubIssueEvent = z.output<typeof eventsSchema>[number];
type IsAccount = (user: GithubUser | null | undefined) => boolean;

/** The account's last verdict on the head, and whether it was submitted after
 * the head last changed. GitHub carries an APPROVED onto a new head whose diff
 * did not change (a base merge, a content-identical rebase) and keeps its old
 * `submitted_at`, so `commit_id` alone does not show what was reviewed. */
export interface HeadVerdict { state: string; submittedAt: string; current: boolean }

/** An explicit request for the account that is still pending on GitHub,
 * identified by its immutable `review_requested` event. */
export interface ReviewRequest { eventId: number; at: number; createdAt: string; requester: string }

/** What the intake reads about one pull request; each read is made only when
 * the decision needs it. */
export interface ReviewReads {
  reviews(): Promise<GithubReview[]>;
  events(): Promise<GithubIssueEvent[]>;
  committerDate(): Promise<string | undefined>;
}

/** The first line of the COMMENTED review in which the account found nothing
 * blocking on this head and leaves the approval to an Owner. */
export const ownerApprovalMarker = (head: string): string => `<!-- lazurio-review: owner-approval head=${head} -->`;

const OWNER_APPROVAL = "OWNER_APPROVAL_NEEDED";

/** Whether a finished review leaves the approval of this head to an Owner.
 * It is never an approval: `headVerdicts` does not read it. */
export function leavesApprovalToOwner(review: GithubReview, head: string): boolean {
  const [first, ...report] = (review.body ?? "").split(/\r?\n/);
  return review.state === "COMMENTED" && review.commit_id === head && first === ownerApprovalMarker(head) && report.some((line) => line.trim());
}

/** The account's verdict on the head and its pending request. A review
 * counts only with the account's id once it is known; an event or a requested
 * reviewer may name the account without one. */
async function readReviewState(
  read: ReviewReads, head: string, account: { login: string; id?: number }, requestedReviewers: readonly GithubUser[],
): Promise<{ verdict?: HeadVerdict; request?: ReviewRequest }> {
  const named = (user: GithubUser | null | undefined) => Boolean(user) && user!.login.toLowerCase() === account.login.toLowerCase();
  const isAccount: IsAccount = (user) => named(user) && (account.id === undefined || user?.id === undefined || user.id === account.id);
  const reviews = (await read.reviews()).map((review) => leavesApprovalToOwner(review, head) ? { ...review, state: OWNER_APPROVAL } : review);
  const onHead = lastVerdictOnHead(reviews, head, (user) => named(user) && (account.id === undefined || user?.id === account.id));
  const pending = requestedReviewers.some(isAccount);
  if (!onHead && !pending) return {};
  const events = await read.events();
  const request = pending ? pendingRequest(events, isAccount) : undefined;
  if (!onHead) return { request };
  return { request, verdict: judgeVerdict(onHead, headChangedAt(await read.committerDate(), events)) };
}

/** The account's last APPROVED, CHANGES_REQUESTED or OWNER_APPROVAL on the
 * head; a later DISMISSED withdraws it. GitHub lists reviews in submission order. */
function lastVerdictOnHead(reviews: readonly GithubReview[], head: string, isReviewer: IsAccount): GithubReview | undefined {
  const last = reviews.filter((review) => isReviewer(review.user) && review.commit_id === head &&
    ["APPROVED", "CHANGES_REQUESTED", OWNER_APPROVAL, "DISMISSED"].includes(review.state)).at(-1);
  return last && last.state !== "DISMISSED" ? last : undefined;
}

/** The latest request naming the account, unless a later removal withdrew
 * it. Issue events are in the order of their ids. A request through a team
 * names no account and keeps the head's own obligation. */
function pendingRequest(events: readonly GithubIssueEvent[], isAccount: IsAccount): ReviewRequest | undefined {
  const latest = events.filter((event) => ["review_requested", "review_request_removed"].includes(event.event) &&
    event.id && isAccount(event.requested_reviewer)).at(-1);
  const at = Date.parse(latest?.created_at ?? "");
  if (latest?.event !== "review_requested" || !Number.isFinite(at)) return undefined;
  return { eventId: latest.id!, at, createdAt: latest.created_at, requester: latest.review_requester?.login ?? latest.actor?.login ?? "" };
}

/** When the head last changed: its committer date, or a later force push,
 * which GitHub timestamps itself (a committer date can be set back). An
 * unknown date counts as never settled, so a verdict never passes on a guess. */
function headChangedAt(committerDate: string | undefined, events: readonly GithubIssueEvent[]): number {
  const committed = Date.parse(committerDate ?? "");
  const pushed = events.filter((event) => event.event === "head_ref_force_pushed").map((event) => Date.parse(event.created_at)).filter(Number.isFinite);
  return Math.max(Number.isFinite(committed) ? committed : Number.POSITIVE_INFINITY, ...pushed);
}

function judgeVerdict(review: GithubReview, changedAt: number): HeadVerdict {
  const submitted = Date.parse(review.submitted_at ?? "");
  return { state: review.state, submittedAt: review.submitted_at ?? "", current: Number.isFinite(submitted) && submitted > changedAt };
}

/** The verdicts that decide whether an assigned pull request may be
 * completed, from everyone but the author. A request for changes stands
 * across commits until its reviewer approves or it is dismissed, so each
 * reviewer's latest APPROVED or CHANGES_REQUESTED on any commit decides
 * `rejected`. `approvers` are those with an APPROVED on this exact head,
 * submitted after the head last changed. The caller checks who they are. */
export async function headVerdicts(read: ReviewReads, head: string, author: string): Promise<{ approvers: GithubUser[]; rejected: boolean }> {
  const byReviewer = new Map<string, GithubReview[]>();
  for (const review of await read.reviews()) {
    const key = review.user?.login.toLowerCase();
    if (key && key !== author.toLowerCase()) byReviewer.set(key, [...(byReviewer.get(key) ?? []), review]);
  }
  const reviews = [...byReviewer.values()];
  if (reviews.some((list) => list.filter((review) => ["APPROVED", "CHANGES_REQUESTED"].includes(review.state)).at(-1)?.state === "CHANGES_REQUESTED")) {
    return { approvers: [], rejected: true };
  }
  const onHead = reviews.map((list) => lastVerdictOnHead(list, head, () => true)).filter((review): review is GithubReview => review?.state === "APPROVED");
  if (!onHead.length) return { approvers: [], rejected: false };
  const changedAt = headChangedAt(await read.committerDate(), await read.events());
  return { approvers: onHead.filter((review) => judgeVerdict(review, changedAt).current).map((review) => review.user!), rejected: false };
}

/** A native run's status while it still holds the pull request. */
export const ACTIVE_RUN: readonly string[] = ["queued", "running", "waiting"];

const ATTEMPT = /~attempt:(\d+)$/;
/** 1 for the first delivery of an obligation, n for its key `<key>~attempt:<n>`. */
export const attemptOf = (key: string): number => Number(ATTEMPT.exec(key)?.[1] ?? 1);
export const obligationOf = (key: string): string => key.replace(ATTEMPT, "");
export const attemptKey = (obligation: string, attempt: number): string =>
  attempt > 1 ? `${obligationOf(obligation)}~attempt:${attempt}` : obligationOf(obligation);

/** The webhook delivery id of an intake key: the key itself, hashed when long. */
export function deliveryIdFor(key: string): string {
  const id = `gh:${key}`;
  return id.length <= 200 ? id : `gh:${createHash("sha256").update(key).digest("hex")}`;
}

/** Whether a native run's delivery id may be work on this pull request. A
 * deployment approval is work on none; any other id that names no pull
 * request (a hashed key, or none) may be any of them. */
export function deliveryConcerns(deliveryId: string | undefined, repository: string, number: number): boolean {
  if (deliveryId?.startsWith("gh:deployment:")) return false;
  const match = /^gh:(?:review|qa|own|assignment|publish):(.+)#(\d+)[@:]/.exec(deliveryId ?? "");
  if (!match) return true;
  return match[1].toLowerCase() === repository.toLowerCase() && Number(match[2]) === number;
}

/** A head-only delivery from before reviews recorded their obligation answers
 * a request only when made this long after it: GitHub's request time has
 * one-second resolution and this Environment's clock may differ from GitHub's.
 * Closer, the request is delivered, at the cost of at most one more review. */
export const LEGACY_COVER_MARGIN_MS = 60_000;

interface DeliveryRecord {
  key: string; at: number; kind: string; outcome: string; repository: string; number: number; headSha?: string; obligation?: "head" | "request";
}

/** The review a delivery hands over; its key is the obligation's, before any `~attempt:<n>`. */
export interface ReviewDelivery {
  key: string; reason: string; requester: string;
  record: { obligation: "head" | "request"; requestEventId?: number }; extras: Record<string, JsonValue>;
}

interface QaComment {
  user?: GithubUser | null; body?: string | null; created_at: string;
}

async function qaState(read: ReviewReads, comments: () => Promise<QaComment[]>, head: string,
  account: { login: string; id?: number }, requested: readonly GithubUser[],
): Promise<{ verdict?: HeadVerdict; request?: ReviewRequest; forcePushId?: number }> {
  const named = (user?: GithubUser | null) => user?.login.toLowerCase() === account.login.toLowerCase() && (user.id === undefined || user.id === account.id);
  const events = await read.events();
  const forcePushId = events.findLast((event) => event.event === "head_ref_force_pushed")?.id;
  const request = requested.some(named) ? pendingRequest(events, named) : undefined;
  const reports = (await comments()).filter((comment) => named(comment.user) && account.id && comment.user?.id === account.id);
  for (const comment of reports.reverse()) {
    const lines = (comment.body ?? "").split(/\r?\n/);
    const marked = lines[0] === `<!-- lazurio-review: blocked head=${head} -->`;
    if (marked) lines.shift();
    const match = /^QA: (PASS|FAIL|BLOCKED|N\/A) ([0-9a-f]{40})$/.exec(lines.shift()?.trim() ?? "");
    if (match?.[2] !== head || (marked && match[1] !== "BLOCKED") || !lines.some((line) => line.trim() && !line.startsWith("Agent: "))) continue;
    const submittedAt = comment.created_at;
    const current = Date.parse(submittedAt) > Math.max(headChangedAt(await read.committerDate(), events), request?.at ?? 0);
    return { request, forcePushId, verdict: { state: `QA: ${match[1]}`, submittedAt, current } };
  }
  return { request, forcePushId };
}

export type ReviewPlan<T> =
  | { action: "answered"; reason: string }
  | { action: "covered"; record: T; delivery: ReviewDelivery }
  | ({ action: "deliver" } & ReviewDelivery);

/** Nothing while a current verdict is newer than any pending request (GitHub
 * timestamps have one-second resolution, so a request in the verdict's second
 * does not reopen it). Otherwise one review, keyed by the request that asks
 * for it or, without one, by the head, unless a delivery already covers it:
 * one with that key or one of its later attempts; without a request, any
 * delivery of the head; for a request, also a head-only delivery recorded
 * before obligations were (`LEGACY_COVER_MARGIN_MS`). A delivery for another
 * request never covers it. */
export async function reviewPlan<T extends DeliveryRecord>(read: ReviewReads, input: {
  repository: string; number: number; head: string; author: string; roles: ReadonlySet<string>;
  qaComments?: () => Promise<QaComment[]>;
  account: { login: string; id?: number }; requestedReviewers: readonly GithubUser[]; records: readonly T[];
}): Promise<ReviewPlan<T>> {
  const { repository, number, head } = input;
  const requested = input.roles.has("requested") ? input.requestedReviewers : [];
  const state = input.qaComments
    ? await qaState(read, input.qaComments, head, input.account, requested)
    : await readReviewState(read, head, input.account, requested);
  const { verdict, request } = state;
  if (verdict?.current && !(request && request.at > Date.parse(verdict.submittedAt))) {
    return { action: "answered", reason: `${verdict.state} already on this head` };
  }
  const push = "forcePushId" in state && state.forcePushId ? `~push:${state.forcePushId}` : "";
  const headKey = `${input.qaComments ? "qa" : "review"}:${repository}#${number}@${head}${push}`;
  const key = request ? `${headKey}~request:${request.eventId}` : headKey;
  const record = [...input.records].reverse().find((entry) => entry.kind === "review" &&
    entry.key.startsWith("qa:") === Boolean(input.qaComments) &&
    (!push || obligationOf(entry.key).split("~request:")[0].endsWith(push)) &&
    ["delivered", "duplicate", "needs_recovery"].includes(entry.outcome) &&
    entry.repository.toLowerCase() === repository.toLowerCase() && entry.number === number && entry.headSha === head &&
    (obligationOf(entry.key) === key || !request ||
      (entry.key === headKey && entry.obligation === undefined && entry.at >= request.at + LEGACY_COVER_MARGIN_MS)));
  const reason = verdict?.current ? "review_rerequested"
    : input.roles.has("requested") ? "review_requested" : input.roles.has("reviewed") ? "reviewed_before"
      : input.roles.has("assignment_review") ? "assignment_review" : "organization_scope";
  const delivery: ReviewDelivery = {
    key, reason, requester: request?.requester || input.author,
    record: request ? { obligation: "request", requestEventId: request.eventId } : { obligation: "head" },
    extras: {
      ...(request ? { request: { event_id: request.eventId, requester: request.requester, created_at: request.createdAt } } : {}),
      ...(verdict ? { last_verdict: { state: verdict.state, submitted_at: verdict.submittedAt, after_head_change: verdict.current } } : {}),
    },
  };
  return record ? { action: "covered", record, delivery } : { action: "deliver", ...delivery };
}
