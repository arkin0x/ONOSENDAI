/**
 * markerNames.ts - the names of the public tiers where you stand (DECK-0010 §8.19.12): Lattice, Nexus and Sector. A
 * name is a kind 33346 record anyone can find by its lookup (one hash, no key), paid for with a residue name proof.
 * The rules are pure (lib/marker/nameRecord.ts, lib/marker/nameProof.ts); this is where they meet the relays.
 *
 * WHAT IS ASKED. The three regions you stand in and the regions across every face of theirs within 64 gibsons, in one
 * go: your own and your follows' records in full, then each region's strangers paged back, holding at most 256 that
 * pay the price and downloading at most 1,024 (§8.19.12.2). Read again after three minutes, or when you move into
 * another region.
 *
 * WHAT YOU SEE. For each region, the records in the Stack order (yours, your follows', everyone else's; the earliest
 * placed; the lower pubkey; the lower id), muted ones left out first, proofs checked in that order: the first that
 * passes is the name. Only paid failures count toward the cap. A proof's verdict is kept by its verdict key, so an
 * edit of the description costs nothing. Your own record, proved on this device, is taken as passed.
 *
 * YOURS, WHEN A RELAY REFUSES. A record you made is kept on this device (store/markerOwn.ts) until a relay takes it,
 * and it is read here as if a relay had answered with it: you see your own name at once, and a refusal never loses it.
 */

import { create } from 'zustand'
import type { NostrEvent } from '../lib/events'
import type { Position } from '../lib/space'
import {
  FACE_REACH, fetchNameRecords, nameMutesFrom, nearFaceNames, namesWhereStanding, pickName, strangerCheck, verdictKey,
  type NameFilter, type NameRecord, type NameVerdict,
} from '../lib/marker/nameRecord'
import { checkNamePrice, type NameClaim, type NameProofClaim } from '../lib/marker/nameProof'
import type { MarkerMutes } from '../lib/marker/markerEntry'
import type { PublicTier } from '../lib/marker/markerTiers'

/** One region of a public tier as read. */
export interface NameRead {
  tier: PublicTier
  d: string
  /** The region's base, hex (nameRecord.ts regionBaseHex). */
  base: string
  /** The name you see, or null. */
  seen: NameRecord | null
  /** How many standing records stand behind it in the order (the chip's stack mark). */
  others: number
  /** Every record read for it (the signs' owner records are found among these). */
  records: NostrEvent[]
  /** Stopped at the cap with no name verified. */
  capped: boolean
  /** When it was read (ms). */
  at: number
}

interface NamesState {
  /** By lookup d. */
  byD: Readonly<Record<string, NameRead>>
  version: number
}

export const useMarkerNames = create<NamesState>(() => ({ byD: {}, version: 0 }))

export interface NameDeps {
  now: () => number
  me: () => string
  follows: () => ReadonlySet<string>
  mutes: (d: string) => MarkerMutes
  query: (f: NameFilter) => Promise<readonly NostrEvent[]>
  verifySig: (ev: NostrEvent) => boolean
  /** A proof's verdict (Level 1), off the main thread in the app. */
  verify: (claim: NameClaim & NameProofClaim) => Promise<NameVerdict>
  /** Your own records kept on this device, sent or not. */
  own: () => readonly NostrEvent[]
}

let deps: NameDeps | null = null
/** Set what the names reach (store/useMarkers.ts sets the app's; tests their own). */
export function setNameDeps(next: NameDeps | null): void { deps = next }

/** A record whose verdict is known, by verdict key. */
const verdicts = new Map<string, NameVerdict>()
/** Proofs made on this device, by verdict key: taken as passed (§8.19.12.7 trustOwn). */
const trusted = new Set<string>()

/** A proof made here: its record is taken as passed from now on. */
export function trustProof(record: NostrEvent): void {
  const k = verdictKey(record)
  trusted.add(k)
  verdicts.set(k, 'pass')
}

/** A record's verdict when it is known, else null. */
export function verdictNow(record: NostrEvent): NameVerdict | null {
  return verdicts.get(verdictKey(record)) ?? null
}

async function verdictOf(rec: NameRecord): Promise<NameVerdict> {
  const k = verdictKey(rec.event)
  const had = verdicts.get(k)
  if (had) return had
  const d = deps
  if (!d) return 'free-fail'
  let v: NameVerdict
  try { v = await d.verify({ pubkey: rec.owner, tier: rec.tier, baseHex: rec.base, title: rec.title, proof: rec.proof, mn: rec.mn }) } catch { return 'free-fail' }
  verdicts.set(k, v)
  return v
}

/** Check a record's proof now if its verdict is not known (a sign's owner record), then `then`. */
export function verifyLater(record: NostrEvent, rec: NameRecord, then: () => void): void {
  if (verdicts.has(verdictKey(record))) return
  void verdictOf(rec).then(then, () => {})
}

/** A region read longer ago than this is read again. */
export const NAME_FRESH_MS = 3 * 60_000
/** After a read that failed: 10 s, doubling, never over 5 minutes. */
const retryMs = (tries: number): number => Math.min(300_000, 10_000 * 2 ** Math.max(0, tries - 1))
let trouble: { tries: number; at: number } | null = null
let working = false
let dirty = false
const listeners = new Set<() => void>()

/** Hear every change of the names. */
export function onMarkerNames(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function changed(byD: Record<string, NameRead>): void {
  useMarkerNames.setState((s) => ({ byD, version: s.version + 1 }))
  for (const fn of [...listeners]) { try { fn() } catch { /* its own trouble */ } }
}

const dOf = (e: NostrEvent): string | undefined => e.tags.find((t) => t[0] === 'd')?.[1]

/** Forget what was read of the regions (an own record changed, a mute, a new identity): read again on the next check. */
export function readNamesAgain(): void {
  dirty = true
}

/**
 * Read the names of the regions you stand in and those across near faces, where not fresh. One read at a time; what
 * it finds goes into the store region by region.
 */
export async function checkNames(head: Position): Promise<void> {
  const d = deps
  if (!d || working) return
  const now = d.now()
  if (trouble && now - trouble.at < retryMs(trouble.tries)) return
  const regions = [
    ...namesWhereStanding(head).map((r) => ({ tier: r.tier, base: r.base, d: r.d })),
    ...nearFaceNames(head).map((r) => ({ tier: r.tier, base: r.base, d: r.d })),
  ]
  const had = useMarkerNames.getState().byD
  const again = dirty
  dirty = false
  const stale = regions.filter((r) => again || !had[r.d] || now - had[r.d].at > NAME_FRESH_MS)
  if (stale.length === 0) return
  working = true
  try {
    const me = d.me()
    const follows = d.follows()
    const nowS = Math.floor(now / 1000)
    const price = (rec: NameRecord): readonly string[] => checkNamePrice({ pubkey: rec.owner, tier: rec.tier, baseHex: rec.base, title: rec.title, proof: rec.proof, mn: rec.mn })
    const { known, regions: windows } = await fetchNameRecords({
      ds: stale.map((r) => r.d), viewer: me, follows,
      query: d.query,
      check: strangerCheck({ nowS, verifySig: d.verifySig, price }),
    })
    const own = d.own()
    const next: Record<string, NameRead> = { ...useMarkerNames.getState().byD }
    for (const r of stale) {
      const records = [...known.filter((e) => dOf(e) === r.d), ...(windows.get(r.d)?.held ?? []), ...own.filter((e) => dOf(e) === r.d)]
      const picked = await pickName(records, {
        viewer: me, follows, mutes: nameMutesFrom(d.mutes(r.d), r.d), nowS, verifySig: d.verifySig,
        verify: verdictOf, trustOwn: (rec) => trusted.has(verdictKey(rec.event)),
      })
      const others = picked.seen ? picked.order.filter((x) => x.owner !== picked.seen!.owner).length : 0
      next[r.d] = { tier: r.tier, d: r.d, base: r.base, seen: picked.seen, others, records, capped: picked.capped, at: d.now() }
    }
    // Regions far behind you are let go, so the map stays small.
    const keep = new Set(regions.map((r) => r.d))
    for (const k of Object.keys(next)) if (!keep.has(k) && d.now() - next[k].at > NAME_FRESH_MS) delete next[k]
    trouble = null
    changed(next)
  } catch {
    trouble = { tries: (trouble?.tries ?? 0) + 1, at: d.now() }
  } finally {
    working = false
  }
}

/** How near a face its region across is asked for, gibsons (§8.19.12.2). */
export const NAME_FACE_REACH = FACE_REACH

/** For tests: everything forgotten. */
export function resetMarkerNamesForTest(): void {
  verdicts.clear()
  trusted.clear()
  trouble = null
  working = false
  dirty = false
  listeners.clear()
  useMarkerNames.setState({ byD: {}, version: 0 })
}
