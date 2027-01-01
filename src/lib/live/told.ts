/** told.ts - what a relay said to a live message, in the four ways that matter to it (lib/live/link.ts). */

/** Taken; its kind is not accepted; too many; or nothing useful came back. */
export type Told = 'ok' | 'unsupported' | 'limited' | 'failed'

/** The words of a refusal. "rate-limited: ..." and grain's "Global event rate limit exceeded" are for now; "not allowed: event kind is not whitelisted" is for good. */
export function refusalOf(words: string): Exclude<Told, 'ok'> {
  if (/rate|limit/i.test(words)) return 'limited'
  return /not allowed|whitelist|blocked|restricted|kind/i.test(words) ? 'unsupported' : 'failed'
}
