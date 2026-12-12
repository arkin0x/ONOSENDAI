/**
 * readRetry.ts - asking again for a bag or region read that a relay did not answer in time, while
 * the player stays put (owner item #46, 2026-12-10).
 *
 * The Cyber City at block 500,000 is one bag on the canonical relay alone, with 107 pieces inline
 * and 390 hidden objects by reference. A first visit sometimes showed nothing, or only the inline
 * pieces, until a reload: the relay sent the bag and its EOSE 10 s after the REQ, behind a busy
 * socket and a busy page, past the 8 s limit; a scan asked only once per smallest cube crossed, so
 * a view that stays put (the tutorial card, a /C/ link, VIEW) never asked again.
 *
 * Now a read that was not whole is asked again after READ_RETRY_MS (three tries in about 30 s,
 * counting each try's own 8 s wait), then after READ_RETRY_SLOW_MS (1, 2 and 5 minutes), then not
 * until the view moves. Only the canonical relay is asked again: its answer alone decides whether
 * a read was whole (hooks/useDiscovery.ts).
 * What a slow relay sends after a try's deadline is used when it lands (relay.ts LateWindow), and
 * the next try waits at least as long as that window, so one slow answer is not downloaded twice.
 * A handful of REQs a try, at most one try every few seconds: far inside the relay's read limits
 * (grain: REQ 20 a second per connection, burst 80; nothing here publishes).
 */

import type { RelayAnswer } from './relayOutcome'

/** The waits before the second, third and fourth tries, after a try that was not whole. */
export const READ_RETRY_MS = [4_000, 8_000, 15_000] as const

/**
 * The waits before the slow tries after those, while the view stays where it is; then no more
 * until the view moves (a new scan). A relay that is down, refuses this visit, or waits on a
 * stalled signer is not asked every minute for good (review of #1222).
 */
export const READ_RETRY_SLOW_MS = [60_000, 120_000, 300_000] as const

/** How long the last try listens for a late answer, there being no next try to wait for. */
export const LAST_LATE_MS = 30_000

/** The wait before the next try after `failures` tries in a row that were not whole (1 for the first); null: no more tries. */
export function retryDelay(failures: number): number | null {
  if (failures < 1) return 0
  return READ_RETRY_MS[failures - 1] ?? READ_RETRY_SLOW_MS[failures - 1 - READ_RETRY_MS.length] ?? null
}

/**
 * How long a try that ran out of time listens on for its relay's late answer: until the next try
 * would start, so the late answer and the next try never both download the same bag.
 */
export function lateWindowFor(failures: number): number {
  return retryDelay(failures + 1) ?? LAST_LATE_MS
}

/**
 * A read's answers with one relay's late answer in place of the one it gave in time: every event
 * either brought (the late one has all the relay sent, the in-time ones among them), and the late
 * outcome, which is `answered` when its EOSE came. Answers from other relays stay as they were.
 */
export function withLate(answers: readonly RelayAnswer[], late: RelayAnswer): RelayAnswer[] {
  // A scan's answers may hold one relay twice (a question shared with an earlier scan, lib/regionAsks.ts):
  // the late one stands in for that relay's first answer that was not whole, and no other.
  let at = answers.findIndex((a) => a.url === late.url && a.outcome !== 'answered')
  if (at < 0) at = answers.findIndex((a) => a.url === late.url)
  if (at < 0) return [...answers, late]
  const seen = new Set(late.events.map((e) => e.id))
  const was = answers[at]
  return answers.map((a, i) => (i === at ? { ...late, events: [...late.events, ...was.events.filter((e) => !seen.has(e.id))] } : a))
}

/**
 * A read's answers with a relay asked again in place of every answer it gave before (a retry asks the
 * canonical relay alone): the new outcome, every event any of them brought. The other relays' answers
 * stay as they were.
 */
export function inPlaceOf(answers: readonly RelayAnswer[], fresh: RelayAnswer): RelayAnswer[] {
  const seen = new Set(fresh.events.map((e) => e.id))
  const before = answers.filter((a) => a.url === fresh.url).flatMap((a) => a.events).filter((e) => !seen.has(e.id) && !!seen.add(e.id))
  return [...answers.filter((a) => a.url !== fresh.url), { ...fresh, events: [...fresh.events, ...before] }]
}
