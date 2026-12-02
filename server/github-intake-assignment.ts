// Lazurio MausBot GitHub intake: what an assignment of a pull request to the
// account hands over, decided from GitHub's records alone. The intake
// (server/github-intake.ts) asks GitHub and delivers; the contract is
// docs/lazurio-github-intake.md and server/github-intake.test.ts.
import type { z } from "zod";

import { headVerdicts, type eventsSchema, type login, type ReviewReads } from "./github-intake-review.ts";

type GithubUser = z.output<typeof login>;
type AssignmentEvent = z.output<typeof eventsSchema>[number];
const same = (a: string | undefined | null, b: string): boolean => (a ?? "").toLowerCase() === b.toLowerCase();

/** The account's latest assignment or unassignment event. */
export const latestAssignment = (events: readonly AssignmentEvent[], account: string): AssignmentEvent | undefined =>
  events.filter((entry) => ["assigned", "unassigned"].includes(entry.event) && same(entry.assignee?.login, account)).at(-1);

/** Why the current assignment is no publication mandate, or nothing when it
 * is one: a verifiable event with immutable identities, after activation,
 * not self-assigned, from a live writer. REST issue events name the
 * initiator `assigner`; their `actor` may be the recipient. */
export async function assignmentRefusal(input: {
  event: AssignmentEvent | undefined; assignees: readonly GithubUser[]; account: string; accountId: number | undefined;
  activatedAt: number; canWrite: (login: string, id: number) => Promise<boolean>;
}): Promise<string | undefined> {
  const { event, account, accountId } = input;
  if (!event?.id || event.event !== "assigned" || !event.assigner?.id || event.assignee?.id !== accountId ||
    !input.assignees.some((user) => same(user.login, account) && user.id === accountId)) {
    return "The current assignment has no verifiable GitHub event and immutable actor/recipient identities";
  }
  if (!(Date.parse(event.created_at) > input.activatedAt)) {
    return "The assignment is from before assignment handoff activation; reassign to explicitly hand it over";
  }
  if (event.assigner.id === accountId || same(event.assigner.login, account)) return "Self-assignment does not create a publication mandate";
  if (!await input.canWrite(event.assigner.login, event.assigner.id)) return "The assignment actor no longer has the verified write, maintain or admin role";
  return undefined;
}

/** An independent approval of the exact head, submitted after it last
 * changed: the account's, or one by an account of GitHub type User (never a
 * bot; unknown fails closed) with live write other than the author's, and no
 * standing request for changes. Type User does not prove a person, so the
 * account's own pull request is never completed on any approval. */
export async function independentlyApproved(read: ReviewReads, input: {
  head: string; author: string; account: string; accountId: number | undefined; canWrite: (login: string, id?: number) => Promise<boolean>;
}): Promise<boolean> {
  const verdicts = await headVerdicts(read, input.head, input.author);
  if (verdicts.rejected) return false;
  for (const user of verdicts.approvers) {
    if (same(user.login, input.account) ? user.id === undefined || user.id === input.accountId : user.type === "User" && await input.canWrite(user.login, user.id)) return true;
  }
  return false;
}

/** The handoff that covers the head: the one keyed by event and head, or one
 * keyed by the event alone whose record names this head. */
export function handoffOf<T extends { outcome: string; headSha?: string }>(byHead: T | undefined, byEvent: T | undefined, head: string, handedOver: readonly string[]): T | undefined {
  if (byHead) return byHead;
  return byEvent?.headSha === head && handedOver.includes(byEvent.outcome) ? byEvent : undefined;
}

/** The assignment as a completion task carries it. */
export const assignmentFacts = (event: AssignmentEvent, account: string, accountId: number) => ({
  event_id: event.id!, actor: event.assigner!.login, actor_id: event.assigner!.id!, assignee: account, assignee_id: accountId, created_at: event.created_at,
});

/** A comment the intake posts once under `key`, found again by its first words. */
export interface Notice { key: string; lead: string; body: string; what: string }

/** First words of the one comment for an assignment the intake did not take
 * over, so an earlier copy is found and never posted twice. */
const refusedLead = (eventId: number | string): string => `The assignment of this pull request (event ${eventId}) was not taken over`;

/** The one comment for an assignment the intake refused, with the reason and
 * what hands the pull request over. */
function refusedNotice(eventId: number | string, reason: string, persona: string): string {
  return [
    `${refusedLead(eventId)}: ${reason.replace(/\.$/, "")}.`,
    "",
    "To hand it over, a person with write access to this repository assigns it again.",
    "",
    `— ${persona}`,
  ].join("\n");
}

const completionLead = (head: string): string => `The completion handed over by assignment for head ${head} ended without a merge or a handover`;

/** The one comment per head for a completion run that ended while the pull
 * request stayed open and assigned. */
function completionNotice(head: string, persona: string, escalate?: string): string {
  const responsible = escalate ? `@${escalate}, the person responsible for ${persona},` : `the person responsible for ${persona}`;
  return [
    `${completionLead(head)}, and the pull request is still assigned to ${persona}.`,
    "",
    `To hand it over again, remove the assignment and assign it again, or ask ${responsible} to look at the run.`,
    "",
    `— ${persona}`,
  ].join("\n");
}

const ownLead = (head: string): string => `Head ${head} of this pull request is not completed by its assignment`;

/** The one comment per head for a pull request authored by the account and
 * assigned to it: the account never approves or completes its own change. */
function ownNotice(head: string, persona: string): string {
  return [
    `${ownLead(head)}: ${persona} authored it, never approves or completes its own change, and cannot verify that another approval comes from a person.`,
    "",
    "A person with write access reviews and merges it, or assigns it to another person.",
    "",
    `— ${persona}`,
  ].join("\n");
}

/** The one comment for an assignment event the intake refused. */
export const refusedAssignment = (repo: string, number: number, eventId: number | string, reason: string, persona: string): Notice => ({
  key: `assignment-notice:${repo}#${number}:${eventId}`, lead: refusedLead(eventId), body: refusedNotice(eventId, reason, persona),
  what: "its assignment was not taken over",
});

/** The one comment per head for a completion that ended without a result. */
export const endedCompletion = (repo: string, number: number, head: string, persona: string, escalate?: string): Notice => ({
  key: `completion-notice:${repo}#${number}@${head}`, lead: completionLead(head), body: completionNotice(head, persona, escalate),
  what: "its completion ended without a result",
});

/** The one comment per head for the account's own assigned pull request. */
export const ownPullRequest = (repo: string, number: number, head: string, persona: string): Notice => ({
  key: `own-notice:${repo}#${number}@${head}`, lead: ownLead(head), body: ownNotice(head, persona),
  what: "the account's own pull request is completed by a person",
});
