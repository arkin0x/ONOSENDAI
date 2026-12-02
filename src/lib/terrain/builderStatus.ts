/**
 * builderStatus.ts - whether some of an author's builder keys are valid
 * (DECK-0009 §4.4), asked of one relay through `ask`. Kept apart from the
 * relay so tests hand it a relay that behaves like the real one.
 */

import { builderKeyValid } from './blockLayer'
import type { KeyStatus } from './layerReader'
import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../events'

const ACTION = 3333
/** The block layer's kind (lib/terrain/blockLayer.ts LAYER_KIND; a literal, as ACTION is). */
const LAYER = 33339
/** Pages of an author's movement actions read to find where a key is named. */
export const NAMING_PAGES = 20
export const NAMING_PAGE = 500

/** One relay's answer: its events, or the trouble that kept it from answering. */
export type AskRelay = (filter: Filter) => Promise<{ events: NostrEvent[]; trouble: unknown }>

/** Pages read back from a key's hint (KeyStatusMore `hints`), and their size: a naming close before the key's first layer is found in one or two. */
export const HINT_PAGES = 4
export const HINT_PAGE = 250
/** How far after its hint a key's naming is still looked for (s): a writer may name a key just after it first builds (§4.2). */
export const HINT_AFTER_S = 10 * 60

/** Pages of a key's own layers read to find its oldest (each layer is one chunk; most keys have far fewer). */
export const LAYER_PAGES = 3
export const LAYER_PAGE = 100

/**
 * When a builder key's oldest layer on the relay was published (unix s),
 * null when it has none there, 'trouble' when the relay could not say. A
 * layer is signed by the key itself, so this is one question by `authors`.
 * Layers are a few KB each as built (the owner's 144 came to under 1 MB), so
 * a page is small; at the most (LAYER_MAX_BYTES each, lib/terrain/blockLayer)
 * a page could be 24 MB, which is why it is read only for keys not yet named
 * and, on TV, not again for ten minutes when it finds nothing
 * (store/useTvTerrain.ts DEEP_UNKNOWN_MS).
 */
async function oldestLayerOf(ask: AskRelay, k: string): Promise<number | null | 'trouble'> {
  let oldest: number | null = null
  let until: number | undefined
  for (let page = 0; page < LAYER_PAGES; page++) {
    const got = await ask({ kinds: [LAYER], authors: [k], limit: LAYER_PAGE, ...(until !== undefined ? { until } : {}) })
    if (got.trouble) return oldest ?? 'trouble'
    const mine = got.events.filter((e) => e.pubkey === k && e.kind === LAYER)
    if (mine.length === 0) break
    const m = Math.min(...mine.map((e) => e.created_at))
    oldest = oldest === null ? m : Math.min(oldest, m)
    if (got.events.length < LAYER_PAGE) break
    until = m - 1
  }
  return oldest
}

/** What a caller knows besides the keys, and what it is told back. */
export interface KeyStatusMore {
  /**
   * Where to look first, per key: a time it was in use (unix s), such as the
   * earliest `created_at` among the layers it signed that the caller has
   * seen. A device names its key before it publishes a layer with it
   * (ONOSENDAI holds its layers until the naming is on the relay), so the
   * naming is just before that. The author's actions are read back from
   * there first. Only where to look: a key is valid only on a naming found
   * there, by the author's own signature, and the retirements (§4.4).
   */
  hints?: ReadonlyMap<string, number>
  /**
   * Look for each key's naming where it was first used (its oldest layer,
   * and `hints`) before the pages from the newest. See keyStatusOn for what
   * this gives up. Off by default.
   */
  nearFirstUse?: boolean
  /** Filled with the keys left unknown because the author's history runs past the pages read (not a failed read): asking again soon finds nothing new. */
  exhausted?: Set<string>
}

/**
 * Retirements first; then the author's actions just before where the key
 * was in use, when the caller asks for it (KeyStatusMore `nearFirstUse`:
 * the key's oldest layer on the relay, and the caller's hints); then the
 * author's movement actions, newest first, until each key's newest naming is found or
 * there are none left. A key never named is void; a read that fails, or a
 * history longer than the pages read, leaves it unknown (asked again later).
 *
 * The hint is there because the pages from the newest end: the owner's key
 * named on 2026-11-25 lay 19,446 actions back a week later, past the 10,000
 * the pages read, so none of its 80 layers counted on Cyberspace TV and no
 * TERRAIN shot of those builds ever played (2026-12-02). From the key's
 * oldest layer the naming was 441 actions back: one or two pages.
 *
 * Only on request, as a key found named there is valid on the retirements
 * the R index gives: one retired without its R tag (against §4.3) is found
 * only in the pages from the newest, and the in-game viewer still reads
 * those (store/terrainShareLive.ts asks again every ten minutes for that
 * reason). Cyberspace TV asks for it: without it, it showed no one's builds.
 *
 * The retirements are asked with two `#R` filters, one for the keys and one
 * for `all`, never one filter holding both (§4.3 writes them as one): the
 * canonical relay keeps a 64-hex tag value as 32 bytes and a short word as
 * text, and one filter mixing the two is refused ("could not query events")
 * when a key comes first (and may not match the keys when `all` does).
 * Refused, every key stayed unknown, so no one else's layer was ever drawn
 * (2026-11-25).
 *
 * `named` holds when each key's newest naming was found before, by
 * `${author}|${key}` (a naming never changes once on the relay): a key named
 * after every `all` is valid on the retirements alone, so its author's
 * movement actions are read once, not on every check. Namings found here are
 * added to it.
 */
export async function keyStatusOn(ask: AskRelay, author: string, keys: string[], verify: (e: NostrEvent) => boolean, named?: Map<string, number>, more: KeyStatusMore = {}): Promise<Map<string, KeyStatus>> {
  const out = new Map<string, KeyStatus>()
  const own = (es: NostrEvent[]): NostrEvent[] => es.filter((e) => e.pubkey === author && e.kind === ACTION && verify(e))
  const hex = keys.filter((k) => /^[0-9a-f]{64}$/.test(k))
  const retirements: NostrEvent[] = []
  for (const values of [hex, ['all']]) {
    if (values.length === 0) continue
    const r = await ask({ kinds: [ACTION], authors: [author], '#R': values })
    if (r.trouble) return out
    retirements.push(...own(r.events))
  }
  const seen: NostrEvent[] = [...retirements]
  let lastAll: number | null = null
  for (const e of retirements) if (e.tags.some((t) => t[0] === 'builder-retire' && t[1] === 'all')) lastAll = Math.max(lastAll ?? 0, e.created_at)
  let left = keys.filter((k) => {
    if (retirements.some((e) => e.tags.some((t) => t[0] === 'builder-retire' && t[1] === k))) { out.set(k, 'void'); return false }
    const at = named?.get(`${author}|${k}`)
    if (at !== undefined && (lastAll === null || at > lastAll)) { out.set(k, 'valid'); return false }
    return true
  })
  // Where the key was in use: the actions just before it, read back a few
  // pages. First from its oldest layer on the relay (a key's layers are found
  // by its own pubkey, one small question), then from the caller's hint. A
  // naming found there makes the key valid when it is later than every `all`
  // retirement (all of which are in hand, by the R index); one found before
  // an `all` says nothing about a later naming, so that key is left to the
  // pages from the newest below. Two lists, so an old naming found here
  // never stands in for the newest one there.
  if (more.nearFirstUse && left.length) {
    const near: NostrEvent[] = [...retirements]
    const nearIds = new Set(near.map((e) => e.id))
    const points = new Map<string, number[]>()
    for (const k of left) {
      // A key that is not 64-hex signs no layer, and the relay may refuse it as an author.
      const oldest = hex.includes(k) ? await oldestLayerOf(ask, k) : null
      if (oldest === 'trouble') return out
      const hint = more.hints?.get(k)
      // The earlier first: it is the nearer the naming.
      points.set(k, [...new Set([oldest, hint].filter((t): t is number => typeof t === 'number'))].sort((a, b) => a - b))
    }
    for (const k of [...left]) {
      for (const point of points.get(k) ?? []) {
        if (!left.includes(k)) break
        let until = point + HINT_AFTER_S
        for (let page = 0; page < HINT_PAGES && left.includes(k); page++) {
          const got = await ask({ kinds: [ACTION], authors: [author], limit: HINT_PAGE, until })
          if (got.trouble) return out
          const fresh = got.events.filter((e) => !nearIds.has(e.id))
          for (const e of fresh) nearIds.add(e.id)
          near.push(...own(fresh))
          left = left.filter((k2) => {
            const namings = near.filter((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k2))
            if (namings.length === 0 || !builderKeyValid(k2, near)) return true
            const at = Math.max(...namings.map((e) => e.created_at))
            named?.set(`${author}|${k2}`, Math.max(named.get(`${author}|${k2}`) ?? 0, at))
            out.set(k2, 'valid')
            return false
          })
          if (fresh.length === 0) break
          until = Math.min(...got.events.map((e) => e.created_at))
        }
      }
    }
  }
  let until: number | undefined
  const ids = new Set(seen.map((e) => e.id))
  for (let page = 0; page < NAMING_PAGES && left.length; page++) {
    const got = await ask({ kinds: [ACTION], authors: [author], limit: NAMING_PAGE, ...(until !== undefined ? { until } : {}) })
    if (got.trouble) return out
    // A page may end inside a second: the next asks from that second again, and what was seen is skipped.
    const fresh = got.events.filter((e) => !ids.has(e.id))
    for (const e of fresh) ids.add(e.id)
    seen.push(...own(fresh))
    // Newest first: the first naming found is a key's newest.
    left = left.filter((k) => {
      const namings = seen.filter((e) => e.tags.some((t) => t[0] === 'builder' && t[1] === k))
      if (namings.length === 0) return true
      named?.set(`${author}|${k}`, Math.max(...namings.map((e) => e.created_at)))
      out.set(k, builderKeyValid(k, seen) ? 'valid' : 'void')
      return false
    })
    // Nothing new: there are no more actions, so a key not named by now never was.
    if (fresh.length === 0) { for (const k of left) out.set(k, 'void'); return out }
    until = Math.min(...got.events.map((e) => e.created_at))
  }
  // Past the pages with keys still not found: unknown, and a read again now would read the same pages.
  for (const k of left) more.exhausted?.add(k)
  return out
}
