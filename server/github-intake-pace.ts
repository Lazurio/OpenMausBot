// Lazurio MausBot GitHub intake: how long to wait before the next poll.
//
// Every wait carries random spread, so two intakes under one GitHub account
// that were refused in the same second drift apart instead of asking again
// together. A time GitHub stated is a floor (spread only lengthens it); the
// intake's own growing guess is a ceiling (spread only shortens it).
import type { RateLimit } from "./github-intake-gh.ts";

/** Spread, as a share of the interval or of the guessed wait. */
export const PACE_SPREAD = 0.2;
/** The longest wait the intake guesses when GitHub states none. */
export const PACE_CAP_MS = 5 * 60_000;
/** GitHub: without a stated time, wait at least a minute after a refusal
 * (https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit). */
export const PACE_MIN_REFUSAL_MS = 60_000;
/** A stated time is obeyed up to the hourly window of GitHub's primary rate limit. */
export const PACE_MAX_STATED_MS = 60 * 60_000;
const PACE_MIN_STATED_MS = 5_000;

/**
 * @param failures consecutive polls that backed off; 0 is the normal cadence
 * @param statedMs how long GitHub asked to wait, when it said
 * @param random a number in [0, 1)
 */
export function pollDelayMs(intervalMs: number, failures: number, statedMs: number | undefined, random: () => number): number {
  if (statedMs !== undefined) {
    const stated = Math.min(PACE_MAX_STATED_MS, Math.max(PACE_MIN_STATED_MS, statedMs));
    return Math.round(stated + random() * PACE_SPREAD * intervalMs);
  }
  if (!failures) return Math.round(intervalMs * (1 + PACE_SPREAD * (2 * random() - 1)));
  const guess = Math.min(PACE_CAP_MS, intervalMs * 2 ** failures);
  return Math.round(Math.max(PACE_MIN_REFUSAL_MS, guess * (1 - PACE_SPREAD * random())));
}

/** One log line of a refusal: the call, every header value GitHub sent or `-`, and the wait chosen. Never the query or a token. */
export function refusalLine(limit: RateLimit, waitMs: number): string {
  const value = (v: string | number | undefined) => (v === undefined ? "-" : String(v));
  const reset = limit.reset === undefined ? "-" : new Date(limit.reset * 1_000).toISOString();
  return `${value(limit.call)} http=${value(limit.status)} retry-after=${value(limit.retryAfter)} resource=${value(limit.resource)} remaining=${value(limit.remaining)} reset=${reset} wait=${Math.round(waitMs / 1_000)}s`;
}

/** GitHub refused `search/issues` with a secondary rate limit after about 15 s of
 * full-page searches in a row, and let the same searches through 10 s apart
 * (measured 2026-12-02; the limits are not published). */
export const PACE_SEARCH_GAP_SPREAD = 0.2;

/** The searches of one poll, each started at least `gapMs` (plus up to 20 % spread) after the previous one ended. */
export function spacedSearches(gapMs: number, clock: { now: () => number; sleep: (ms: number) => Promise<void>; random: () => number }) {
  let endedAt = Number.NEGATIVE_INFINITY;
  return async <T>(search: () => Promise<T>): Promise<T> => {
    const wait = endedAt + gapMs * (1 + PACE_SEARCH_GAP_SPREAD * clock.random()) - clock.now();
    if (wait > 0) await clock.sleep(Math.round(wait));
    try {
      return await search();
    } finally {
      endedAt = clock.now();
    }
  };
}
