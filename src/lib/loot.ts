/**
 * loot.ts — every bag on the relay, as a seeker sees it.
 *
 * A LootItem is the public face of a kind:33330 envelope: who hid it, the
 * region height it can be found from (the height hint, spec §8.6), when, how
 * much is inside, and the riddle if the hider wrote one into the content field
 * (cyberspace-cli's --hint does this, and so does ONOSENDAI's deploy bar).
 * Where it is stays hidden unless the hider published a hint (spec §7.7): the
 * lookup id reveals nothing (spec §7.2). A sector hint names the sector, which
 * the row shows; the height may be withheld too, since `H` is optional (§8.6).
 */

import type { NostrEvent } from './events'
import { ciphertextOf, heightHint, HIDDEN_KIND } from './hidden'
import { parseHint, SECTOR_HEIGHT, type HintBox } from './hint'
import { formatCellSize } from 'sno-core/scale'

export interface LootItem {
  /** The envelope's event id; changes when the hider rewrites the bag. */
  bagId: string
  /** The bag's stable identity: author plus lookup id (kind 33330 is addressable). */
  key: string
  author: string
  lookupId: string
  /**
   * The height hint: the region height the bag is discoverable from, or null
   * when the hider did not publish it (`H` is optional, spec §8.6).
   */
  height: number | null
  createdAt: number
  /** Approximate size of the hidden payload, in bytes. */
  bytes: number
  /** The hider's plaintext riddle from the content field, trimmed; empty when none. */
  riddle: string
  /**
   * The sector the hider's hint names, as its `S` value "sx-sy-sz" (spec §7.7,
   * §10), or null when the bag carries no well-formed hint that fixes all
   * three axes. Sector tags that disagree with the hint are ignored (§7.7), so
   * this is computed from the hint, never read off `S`.
   */
  sector: string | null
  /** The hider's hint box (spec §7.7), or null when the bag carries no well-formed one. */
  hint: HintBox | null
}

const LOOKUP_ID = /^[0-9a-f]{64}$/

/**
 * Bytes behind an encoded ciphertext: hex is two chars a byte, base64 four
 * chars per three. A base64 string made only of hex-alphabet characters reads
 * as hex; random ciphertext of any real length never does, so the estimate is
 * honest where it matters and this is only ever a size for a row.
 */
export function payloadBytes(ciphertext: string): number {
  const s = ciphertext.trim()
  if (!s) return 0
  if (/^[0-9a-f]+$/i.test(s) && s.length % 2 === 0) return s.length / 2
  const padding = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((s.length * 3) / 4) - padding)
}

/** A kind:33330 event as a LootItem, or null when it is not a well-formed bag. */
export function summarizeBag(ev: NostrEvent): LootItem | null {
  if (ev.kind !== HIDDEN_KIND) return null
  const ciphertext = ciphertextOf(ev)
  if (!ciphertext) return null
  const lookupId = ev.tags.find((t) => t[0] === 'd')?.[1]?.toLowerCase()
  if (!lookupId || !LOOKUP_ID.test(lookupId)) return null
  return {
    bagId: ev.id,
    key: `${ev.pubkey}:${lookupId}`,
    author: ev.pubkey,
    lookupId,
    height: heightHint(ev),
    createdAt: ev.created_at,
    bytes: payloadBytes(ciphertext),
    riddle: ev.content.trim().replace(/\s+/g, ' '),
    sector: hintedSector(ev.tags, heightHint(ev) ?? 0),
    hint: parseHint(ev.tags, heightHint(ev) ?? 0),
  }
}

/**
 * The search a hint box asks of a seeker, as a power of two: one region key
 * per candidate region of the bag's height inside the box, summed over the
 * three axes (spec §7.7 "Why the hint is a knob"). An axis at 85 is open and
 * counts the whole axis.
 */
export function hintSearchExponent(hint: HintBox, bagHeight: number): number {
  return hint.heights.reduce((sum, h) => sum + Math.max(0, h - bagHeight), 0)
}

/** A hint box in words: a cube when the heights agree, a box otherwise, an open axis named. */
export function hintBoxLabel(hint: HintBox): string {
  const [hx, hy, hz] = hint.heights
  if (hx === hy && hy === hz) return hx === 85 ? 'all of cyberspace' : `a cube 2^${hx} gibsons on a side`
  const side = (h: number): string => (h === 85 ? 'open' : `2^${h}`)
  return `a box of ${side(hx)} by ${side(hy)} by ${side(hz)} gibsons`
}

/** The sector a well-formed hint fixes on all three axes, as "sx-sy-sz", or null (spec §7.7, §10). */
export function hintedSector(tags: string[][], bagHeight: number): string | null {
  const hint = parseHint(tags, bagHeight)
  if (!hint || hint.heights.some((h) => h > SECTOR_HEIGHT)) return null
  return [hint.base.x, hint.base.y, hint.base.z].map((v) => (v >> BigInt(SECTOR_HEIGHT)).toString()).join('-')
}

/**
 * Merge new items into a list: one entry per bag key, the newest version wins
 * (a rewritten bag replaces its older self), newest first.
 */
export function mergeLoot(prev: LootItem[], incoming: LootItem[]): LootItem[] {
  const byKey = new Map<string, LootItem>()
  for (const it of [...prev, ...incoming]) {
    const have = byKey.get(it.key)
    if (!have || it.createdAt > have.createdAt || (it.createdAt === have.createdAt && it.bagId < have.bagId)) byKey.set(it.key, it)
  }
  return [...byKey.values()].sort((a, b) => b.createdAt - a.createdAt || a.key.localeCompare(b.key))
}

/**
 * The region a bag is encrypted to, as a size: a single gibson at height 0,
 * else the side of the aligned cube. Deliberately not "within X": on someone
 * else's bag that reads as a distance from the viewer, and where the bag is
 * stays hidden until its hider adds a hint. Null is a bag whose hider kept
 * the height to themselves.
 */
export function regionLabel(height: number | null): string {
  if (height === null) return 'height not published'
  return height === 0 ? 'single gibson' : `${formatCellSize(height)} cube`
}

/** A payload size for a row: bytes below a kilobyte, one decimal of KB above. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/** What a paged read came to (readPages). */
export interface PagedRead {
  events: NostrEvent[]
  /** The trouble of the first page not answered, if any: what came before it is kept. */
  trouble: 'auth' | 'unreachable' | null
  /** Every page answered and the last one short of `page`: nothing older is left out. */
  complete: boolean
  /** Stopped by trouble: the `until` of the page not answered, so a later read can go on from it. */
  next?: number
  /** The pages answered. */
  pages: number
}

/**
 * A list read past one page (owner, 2026-12-10, of the bag lists' whole read: "just do the later step now or we'll
 * forget and never do it"). One read of `page` events stopped at the newest `page`: past it, what was left out was not
 * known, so the list was never whole. Here a full page is followed by the next, older one, until a page comes back
 * short: then the read is complete. It stops short, not complete, at `maxPages`, at a page not answered (its trouble
 * and its `until` given, what came before kept), or at a full page that adds nothing new.
 *
 * `ask` reads several relays and merges their answers (queryChecked), so a page can hold more than `page` events,
 * and one relay can send a full page while another sends a short one reaching further back (review of #1290). The
 * next page starts at the second of the page's `page`-th newest event, inclusive (the rest of that second comes too;
 * repeats are dropped by id): a relay that sent a full page sent `page` events at or after its own oldest second, so
 * this is never below it, and nothing it holds is skipped. A merged page short of `page` means every relay's was.
 */
export async function readPages<F extends { limit?: number; until?: number }>(
  ask: (filter: F) => Promise<{ events: NostrEvent[]; trouble: 'auth' | 'unreachable' | null }>,
  filter: F,
  page: number,
  maxPages: number,
  opts?: {
    /**
     * One event kept per key, the newest (created_at, then the lower id): an addressable read's author (and `d`),
     * so a flood of old versions is never held. Repeats are still told apart by id for the stop rule.
     */
    oneEach?: (e: NostrEvent) => string
    /** Asked before each page: false stops the read where it is (not complete), e.g. a room left. */
    alive?: () => boolean
  },
): Promise<PagedRead> {
  const byId = new Map<string, NostrEvent>()
  const byKey = new Map<string, NostrEvent>()
  const seen = new Set<string>()
  const keep = (e: NostrEvent): void => {
    if (!opts?.oneEach) { byId.set(e.id, e); return }
    const k = opts.oneEach(e)
    const had = byKey.get(k)
    if (!had || e.created_at > had.created_at || (e.created_at === had.created_at && e.id < had.id)) byKey.set(k, e)
  }
  const kept = (): NostrEvent[] => [...(opts?.oneEach ? byKey : byId).values()]
  let until: number | undefined = filter.until
  for (let n = 0; n < maxPages; n++) {
    if (opts?.alive && !opts.alive()) return { events: kept(), trouble: null, complete: false, pages: n }
    const { events, trouble } = await ask({ ...filter, limit: page, ...(until === undefined ? {} : { until }) })
    if (trouble) return { events: kept(), trouble, complete: false, pages: n, ...(until === undefined ? {} : { next: until }) }
    let added = 0
    for (const e of events) if (!seen.has(e.id)) { seen.add(e.id); keep(e); added++ }
    if (events.length < page) return { events: kept(), trouble: null, complete: true, pages: n + 1 }
    const next = events.map((e) => e.created_at).sort((a, b) => b - a)[page - 1]
    // A full page ending in the very second it started from (its oldest the previous page's oldest): asking that
    // second again brings the same page, so the next one starts a second earlier rather than stopping. Events in that
    // one second beyond a full page are missed: paging by `until` counts whole seconds, and the spec has no finer
    // cursor (a gap raised on the spec).
    if (until !== undefined && next === until) { until -= 1; continue }
    if (added === 0) return { events: kept(), trouble: null, complete: false, pages: n + 1 }
    until = next
  }
  return { events: kept(), trouble: null, complete: false, pages: maxPages }
}
