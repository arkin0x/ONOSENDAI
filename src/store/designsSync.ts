/**
 * designsSync.ts - your own blueprint designs on every device signed in as you (owner, 2027-01-01: "I have 3 blueprints
 * I designed, but I designed them on another device I think, but they don't show up under 'My Designs' even though the
 * author is 'by you'"; 2026-12-27: "no more shipping without sync").
 *
 * Two halves, because a design is two things:
 *
 * - ITS RECORD (kind 33343), public, signed by you, on the relays once it is sealed LIVE (lib/blueprint/make.ts). Every
 *   record you signed is read from the relays and kept in MY DESIGNS (store/useBlueprints.ts adoptOwn): on load, when
 *   LIVE comes on, when the tab comes back, and now and then while it is shown. A design held already (made here, or
 *   found in the world) is never listed twice, and one you deleted on this device stays deleted here.
 * - WHAT ONLY THE MAKER HOLDS: the whole arrangement and its key. One private record (lib/selfRecord.ts, `d` =
 *   `onosendai/designs/<i>`, sealed to yourself), read and written by store/selfRecordSync.ts as the player record is.
 *   A design of yours held without them (from the relays, or found) gets them and reads as one made here: every block
 *   in its picture and in EXAMINE.
 *
 * | Section | What | Kept here in | Merge |
 * |---|---|---|---|
 * | `bd` | by lookup: the record id (`i`), the arrangement's cells (`c`, base64 of 16-bit cells) and box (`s`), the key (`k`, hex), whether the record went to the relays (`p`), the prize's kind (`q`) | store/useBlueprints.ts cards made | one design, one arrangement: a fixed order picks the entry, `p` true if either says so |
 *
 * Its own record, not a section of the player record: a big design's arrangement is kilobytes, and a player with very
 * many of them fills this record alone, never the CODEX and badges beside it.
 *
 * NOT CARRIED: a design sealed LOCAL has no record on the relays, so another device lists nothing for it (its
 * arrangement rides along, for the day it is published). ARCHIVE and DELETE stay on the device they were done on. The
 * record itself is never in here (a record is up to 96 KB).
 *
 * PRIVATE. Sealed to you: no lookup, key or block is in a tag or in plain text. Nothing is written for a LOCAL
 * identity, a tutorial run or a signer without NIP-44, and nothing is read from the relays while the app is LOCAL.
 */

import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../lib/events'
import { hexToBytes } from '../lib/events'
import { canonical, type SectionRule, type SelfRecord } from '../lib/selfRecord'
import { BLUEPRINT_RECORD_KIND, BLUEPRINT_RELAY_READY, MAX_SIDE, fromBase64, lookupOf } from '../lib/blueprint/format'
import type { BlueprintCard, OwnSecret } from '../lib/blueprint/blueprintDb'
import { createSelfSync, setSelfDeps, READ_EVERY_MS, type SelfSync } from './selfRecordSync'
import { LIVE_SELF_DEPS } from './playerSyncLive'
import { useBlueprints } from './useBlueprints'
import { useCyberspace } from './useCyberspace'

export const DESIGNS_D_PREFIX = 'onosendai/designs/'

/** One design as the record carries it. Never a field named `x` (BUILDER-RULES, record-fields-carry). */
export interface DesignMark {
  /** The record's id when it was sealed. */
  i: string
  /** The arrangement's cells, base64 of 16-bit cells in scan order (lib/blueprint/make.ts makerSecret). */
  c: string
  /** Its box, X, Y, Z. */
  s: [number, number, number]
  /** The key, hex. */
  k: string
  /** Whether a relay took the record when it was sealed. */
  p?: boolean
  /** The prize's kind. */
  q?: NonNullable<BlueprintCard['prizeKind']>
}

const HEX64 = /^[0-9a-f]{64}$/
const PRIZE_KINDS: ReadonlyArray<NonNullable<BlueprintCard['prizeKind']>> = ['sno', 'tool', 'item', 'block']
/** The longest cells text: a full 16 x 16 x 16 box, two bytes a cell, in base64. */
const CELLS_MAX_CHARS = Math.ceil((MAX_SIDE ** 3 * 2) / 3) * 4

/** A carried design, or null: its shape, and cells that fill its box. */
export function readDesignMark(v: unknown): DesignMark | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.i !== 'string' || !HEX64.test(o.i) || typeof o.k !== 'string' || !HEX64.test(o.k)) return null
  if (typeof o.c !== 'string' || o.c.length === 0 || o.c.length > CELLS_MAX_CHARS) return null
  const s = o.s
  if (!Array.isArray(s) || s.length !== 3 || !s.every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE)) return null
  const bytes = fromBase64(o.c)
  if (!bytes || bytes.length !== s[0] * s[1] * s[2] * 2) return null
  const mark: DesignMark = { i: o.i, c: o.c, s: [s[0], s[1], s[2]], k: o.k }
  if (typeof o.p === 'boolean') mark.p = o.p
  if (typeof o.q === 'string' && (PRIZE_KINDS as readonly string[]).includes(o.q)) mark.q = o.q as DesignMark['q']
  return mark
}

const withoutP = (m: DesignMark): string => canonical({ ...m, p: undefined })

/** Two entries for one design as one: the one whose text (leaving out `p`) sorts first, published if either was. */
export function mergeDesignMarks(a: DesignMark, b: DesignMark): DesignMark {
  const base = withoutP(a) <= withoutP(b) ? a : b
  const p = a.p === true || b.p === true ? true : a.p === false || b.p === false ? false : undefined
  const out: DesignMark = { i: base.i, c: base.c, s: base.s, k: base.k }
  if (p !== undefined) out.p = p
  if (base.q) out.q = base.q
  return out
}

export const DESIGN_RULES = { bd: { valid: readDesignMark, merge: mergeDesignMarks } satisfies SectionRule<DesignMark> }

/** A design's entry from a card made here. */
function markOf(card: BlueprintCard): DesignMark | null {
  if (!card.secret) return null
  return readDesignMark({ i: card.record.id, c: card.secret.cells, s: card.secret.size, k: card.secret.key, p: card.published, q: card.prizeKind })
}

/** Per identity, what the relay's copy carried, by lookup (checked: the key makes the lookup). */
const carried = new Map<string, Map<string, DesignMark>>()
const carriedFor = (me: string): Map<string, DesignMark> => {
  let m = carried.get(me)
  if (!m) { m = new Map(); carried.set(me, m) }
  return m
}

/** The secrets as the store takes them. */
function secretsFor(me: string): Map<string, OwnSecret> {
  const out = new Map<string, OwnSecret>()
  for (const [lookup, m] of carriedFor(me)) {
    out.set(lookup, { secret: { cells: m.c, key: m.k, size: [...m.s] as [number, number, number] }, ...(m.p !== undefined ? { published: m.p } : {}), ...(m.q ? { prizeKind: m.q } : {}) })
  }
  return out
}

/** What this device holds for `me`, as the record: every design made here with its arrangement, and what came from elsewhere. */
export function designsLocal(me: string): SelfRecord {
  const bd: Record<string, unknown> = {}
  for (const [lookup, m] of carriedFor(me)) bd[lookup] = m
  const s = useBlueprints.getState()
  if (s.owner === me && s.loadedFor === me) {
    for (const c of s.cards) {
      if (c.source !== 'made' || c.record.pubkey !== me) continue
      const m = markOf(c)
      if (m) bd[c.lookup] = bd[c.lookup] ? mergeDesignMarks(bd[c.lookup] as DesignMark, m) : m
    }
  }
  return Object.keys(bd).length > 0 ? { bd } : {}
}

/** The relay's copy: each design's arrangement kept for this identity, and given to its card (or to one read from the relays). */
export async function designsAdoptNow(me: string, remote: SelfRecord): Promise<void> {
  const into = carriedFor(me)
  let fresh = false
  for (const [lookup, raw] of Object.entries(remote.bd ?? {})) {
    const m = readDesignMark(raw)
    if (!m || !HEX64.test(lookup)) continue
    const had = into.get(lookup)
    if (had && canonical(had) === canonical(mergeDesignMarks(had, m))) continue
    // A key that does not make its lookup is not this design's.
    try { if (await lookupOf(hexToBytes(m.k)) !== lookup) continue } catch { continue }
    into.set(lookup, had ? mergeDesignMarks(had, m) : m)
    fresh = true
  }
  if (!fresh) return
  useBlueprints.getState().adoptOwn(me, [], secretsFor(me))
  // A design carried that is not held here: its record is asked for.
  const held = new Set(useBlueprints.getState().cards.filter((c) => c.record.pubkey === me).map((c) => c.lookup))
  if ([...into.keys()].some((l) => !held.has(l))) void readOwnDesigns(me, true)
}

export function designsAdopt(me: string, remote: SelfRecord): void { void designsAdoptNow(me, remote) }

// -- your records on the relays ------------------------------------------------------

export interface DesignsDeps {
  query: (filter: Filter) => Promise<NostrEvent[]>
  live: () => boolean
  now: () => number
}
let deps: DesignsDeps = { query: async () => [], live: () => false, now: () => Date.now() }
export function setDesignsDeps(d: Partial<DesignsDeps>): void { deps = { ...deps, ...d } }

/** How many records are asked for at once: far more designs than anyone has made. */
const RECORDS_LIMIT = 500
/** Not asked again sooner than this, unless something asks for it. */
const READ_FLOOR_MS = 60_000
const lastRead = new Map<string, number>()
const reading = new Map<string, Promise<number>>()

/**
 * Read every blueprint record you signed from the relays and keep the ones not held here in MY DESIGNS. Only once this
 * identity's cards have been read from the device, only LIVE, and only as blueprints go to the relays. How many cards
 * changed.
 */
export function readOwnDesigns(me: string, force = false): Promise<number> {
  if (!me || !BLUEPRINT_RELAY_READY || !deps.live()) return Promise.resolve(0)
  const s = useBlueprints.getState()
  if (s.owner !== me || s.loadedFor !== me) return Promise.resolve(0)
  const going = reading.get(me)
  if (going) return going
  if (!force && deps.now() - (lastRead.get(me) ?? 0) < READ_FLOOR_MS) return Promise.resolve(0)
  lastRead.set(me, deps.now())
  const run = (async () => {
    let events: NostrEvent[]
    try { events = await deps.query({ kinds: [BLUEPRINT_RECORD_KIND], authors: [me], limit: RECORDS_LIMIT }) } catch { return 0 }
    if (useCyberspace.getState().identity.pubkey !== me) return 0
    return useBlueprints.getState().adoptOwn(me, events.filter((e) => e.pubkey === me && e.kind === BLUEPRINT_RECORD_KIND), secretsFor(me))
  })().finally(() => reading.delete(me))
  reading.set(me, run)
  return run
}

export const designsSync: SelfSync = createSelfSync({ name: 'designs', prefix: DESIGNS_D_PREFIX, rules: DESIGN_RULES, local: designsLocal, adopt: designsAdopt })

/** Which designs made here have their arrangement, and whether each went out: what the record is made from. */
const madeKey = (me: string, cards: readonly BlueprintCard[]): string =>
  cards.filter((c) => c.source === 'made' && c.secret && c.record.pubkey === me).map((c) => `${c.lookup}:${c.published ?? ''}`).sort().join(',')

let started = false

/** Keep your designs on every device while the app is open. Started once from App. */
export function startDesignsSync(): void {
  if (started) return
  started = true
  setSelfDeps(LIVE_SELF_DEPS)
  const live = (): boolean => useCyberspace.getState().live
  setDesignsDeps({ live, query: async (filter) => (await import('../lib/relay')).query(filter) })
  const sync = designsSync
  const me = (): string => useCyberspace.getState().identity.pubkey
  let made = ''
  useBlueprints.subscribe((s, p) => {
    // This identity's cards read from the device: what came from elsewhere is laid in, and the relays are asked.
    if (s.loadedFor && s.loadedFor !== p.loadedFor && s.loadedFor === me()) {
      s.adoptOwn(s.loadedFor, [], secretsFor(s.loadedFor))
      void readOwnDesigns(s.loadedFor, true)
      void sync.sync(true)
    }
    if (s.cards !== p.cards && s.loadedFor === me()) {
      const now = madeKey(s.loadedFor, s.cards)
      if (now !== made) { made = now; sync.changed() }
    }
  })
  useCyberspace.subscribe((s, prev) => {
    if (s.identity.pubkey !== prev.identity.pubkey) sync.identityChanged()
    else if (s.live && !prev.live) { void sync.sync(true); void readOwnDesigns(s.identity.pubkey, true) }
  })
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') sync.hide()
      else { sync.read(); void readOwnDesigns(me()) }
    })
  }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => sync.hide())
  setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
    sync.read()
    void readOwnDesigns(me())
  }, READ_EVERY_MS)
  sync.identityChanged()
  const s = useBlueprints.getState()
  if (s.loadedFor && s.loadedFor === me()) void readOwnDesigns(s.loadedFor, true)
}
