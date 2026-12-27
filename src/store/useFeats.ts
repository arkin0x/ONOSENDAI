/**
 * useFeats.ts - FEATS on this device: each identity's own numbers and the tiers it has earned (lib/feats/feats.ts), the
 * rows under FEATS in the Bag's BADGES (hud/FeatsPanel.tsx), and their share of the dot on the Bag's BADGES button.
 *
 * NO AWARD, NO CLAIM. No issuer and no event of FEATS' own: a claim needs a badge key only the owner can make. Six
 * feats read MINING's numbers, which already follow a player between devices; the others keep their own numbers here,
 * per identity on this device.
 *
 * BETWEEN DEVICES those numbers ride in MINING's sealed record (lib/feats/feats.ts ridersOf; store/miningStats.ts
 * onMiningWrite): put in only when that record is written for something counted anyway, so never a write or a
 * signature of their own, and read back from it by the higher value at every check (another device's bests; its
 * counts of charges gone off and chunks swept added to this device's own).
 *
 * KEPT PER IDENTITY IN INDEXEDDB as the ladder is (store/useLadder.ts): one record per pubkey,
 * `onosendai:feats:<pubkey>`, through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES). So it survives a reload and
 * a derez (the same identity goes on), and switching identity reads that identity's own record and deletes nothing. A
 * record another tab wrote is merged in, never written over: each number by the higher value, never the sum
 * (mergeFeats), and before an event is counted the stored record is read again, so two tabs count on from one number.
 *
 * ONCE PER EVENT, NEVER PER FRAME. This record's counters move only when MINING counts the thing itself
 * (store/miningStats.ts onMining: a survey, a charge gone off, a chunk mined out), so never during a tutorial run. The
 * high marks (blocks carried and the chain's length) are read when what they read changes.
 *
 * WHERE DEMOLITION STARTS. Charges that went off were never counted before, only charges placed (MINING's `charges`).
 * Until the first one goes off on this device DEMOLITION reads the charges placed, so nobody starts at zero. When
 * the first goes off the start is fixed, once, at the charges placed ON THIS DEVICE before it, less any still burning
 * (each is counted as it goes off), and from then on the count is that start plus each charge that goes off here,
 * plus the charges the player's other devices placed. A device's start is its own charges only, so two devices
 * never count the same charge.
 *
 * WHERE HOARD STARTS. At what is carried at the first check; from then on the most ever carried at one time.
 *
 * QUIET. A tier earned puts the dot on the Bag's BADGES button and nothing else: no toast, nothing near the reticle.
 * An identity's first check counts every tier its lifetime numbers already reach, all at once, behind that one dot.
 */

import { create } from 'zustand'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '../lib/events'
import { kvGet, kvSet } from '../lib/kvStore'
import {
  FEATS, NO_FEATS, adoptRiders, onDevice, afterBlast, afterSurvey, afterSweep, elsewhereOf, evaluateFeats, mergeFeats, readFeats, ridersOf, withMarks, writeFeats,
  type Feat, type FeatFacts, type FeatProgress,
} from '../lib/feats/feats'
import { RARE_BAND } from '../lib/feats/ground'
import { longestStreak, totalsOf as miningTotals } from '../lib/miningRecord'
import { heldOf, totalsOf as inventoryTotals } from '../lib/inventoryRecord'
import { distanceOf, taggedIds, validPrefixLength } from '../lib/countingRules'
import { realCoresOf } from '../lib/terrain/terrainDb'
import { SINGULARITY_CORE } from '../lib/ladder/rungs'
import { useCyberspace } from './useCyberspace'
import { localFor, miningRecordFor, onMining, onMiningWrite, useMiningStats, type MiningEvent, type MiningHeard } from './miningStats'
import { inventoryRecordFor, useInventorySync } from './inventorySync'
import { terrainSession, useTerrain } from './useTerrain'

/** The record's prefix; the pubkey follows. */
export const FEATS_PREFIX = 'onosendai:feats:'

interface FeatsState {
  /** Whose this is: the identity on screen at the last check. */
  owner: string
  progress: FeatProgress
  /** What the feats' numbers were read from at the last check. */
  facts: FeatFacts
}

const factsOf = (p: FeatProgress, stats: Readonly<Record<string, number>> = {}, streak = 0, rareKinds = 0): FeatFacts => ({ n: p.n, begun: p.begun, stats, streak, rareKinds })

export const useFeats = create<FeatsState>(() => ({ owner: '', progress: NO_FEATS, facts: factsOf(NO_FEATS) }))

/** Each identity's record as this tab knows it. */
const memory = new Map<string, FeatProgress>()
/** Each identity's record as this tab last stored it: a high mark is stored again once it has risen enough (worthSaving). */
const stored = new Map<string, FeatProgress>()

const nowS = (): number => Math.floor(Date.now() / 1000)

/** `pubkey`'s record: as this tab knows it, else as stored. */
export function featsFor(pubkey: string): FeatProgress {
  if (!pubkey) return NO_FEATS
  const had = memory.get(pubkey)
  if (had) return had
  const read = readFeats(kvGet(FEATS_PREFIX + pubkey))
  memory.set(pubkey, read)
  stored.set(pubkey, read)
  return read
}

/** `pubkey`'s record with what another tab stored since. */
function latest(pubkey: string): FeatProgress {
  return mergeFeats(featsFor(pubkey), readFeats(kvGet(FEATS_PREFIX + pubkey)), featsFor(pubkey).dev)
}

/** Keep `pubkey`'s record, merged with what another tab stored since. */
function save(pubkey: string, p: FeatProgress): FeatProgress {
  const next = mergeFeats(p, readFeats(kvGet(FEATS_PREFIX + pubkey)), p.dev)
  memory.set(pubkey, next)
  try { kvSet(FEATS_PREFIX + pubkey, writeFeats(next)); stored.set(pubkey, next) } catch { /* refused: kept in this tab's memory */ }
  return next
}

/**
 * Whether a high mark has risen enough since it was stored to store it again: by a hundredth, or 16. A block mined or
 * a hop made raises a mark by one or two, and the whole record is not written for each; what is not yet stored is
 * stored when the page is hidden (flushFeats), when a tier is earned, and with the next counted event.
 */
function worthSaving(p: FeatProgress, was: FeatProgress): boolean {
  const far = (a: number, b: number): boolean => a - b >= Math.max(16, b / 100)
  return far(p.n.hoard, was.n.hoard) || far(p.n.chain, was.n.chain)
}

/**
 * The tiers another device of `pubkey`'s earned, and when it last saw BADGES (the player record): each tier by its
 * earliest time, the look by the latest. The numbers themselves ride in MINING's record as before.
 */
export function adoptFeats(pubkey: string, other: Pick<FeatProgress, 'earned' | 'seen'>): void {
  if (!pubkey) return
  const p = featsFor(pubkey)
  const next = save(pubkey, mergeFeats(p, { ...NO_FEATS, earned: other.earned, seen: other.seen }, p.dev))
  if (useFeats.getState().owner === pubkey) useFeats.setState({ progress: next })
}

/** Store what this tab holds and has not stored yet. */
export function flushFeats(): void {
  for (const [pk, p] of memory) if (stored.get(pk) !== p) save(pk, p)
}

/** A chunk's name in the record: a short hash of it with the identity, never the coordinate itself. */
export function sweptHash(pubkey: string, chunk: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(`feats:${pubkey}:${chunk}`))).slice(0, 12)
}

/** Blocks `me` carries now, every kind together: the bag as it is when TERRAIN is this identity's (a preview's test cores never), else the inventory record. */
export function carriedNow(me: string): number {
  const inv = terrainSession && terrainSession.owner === me ? useTerrain.getState().inventory : null
  let n = 0
  if (inv) {
    for (const [k, c] of Object.entries(inv.counts)) n += Math.max(0, Number(k) === SINGULARITY_CORE ? realCoresOf(inv) : c)
    return n
  }
  const totals = inventoryTotals(inventoryRecordFor(me))
  for (const k of Object.keys(totals)) if (/^\d+$/.test(k)) n += heldOf(totals, k)
  return n
}

/** The chain last measured, and what it came to: measured again only when the chain itself has changed. */
let measured: { events: unknown; gibsons: number } | null = null

/** Gibsons along `me`'s chain as this device holds it, along its valid part; a tutorial's moves never count. */
export function chainNow(me: string): number {
  const cs = useCyberspace.getState()
  if (cs.identity.pubkey !== me) return 0
  if (measured && measured.events === cs.events) return measured.gibsons
  const chain = cs.actions()
  const gibsons = chain.length < 2 ? 0 : distanceOf(chain, validPrefixLength(chain), taggedIds(cs.events))
  measured = { events: cs.events, gibsons }
  return gibsons
}

/** What the feats' numbers are read from for `me`, over `p`. Synchronous, from records already in memory. */
export function gatherFeatFacts(me: string, p: FeatProgress): FeatFacts {
  const rec = miningRecordFor(me)
  const { c, k } = miningTotals(rec)
  let rareKinds = 0
  for (const id of RARE_BAND) if ((k[id] ?? 0) > 0) rareKinds++
  const own = ownDevice(me)
  return { ...factsOf(p, c, longestStreak(rec), rareKinds), placedHere: rec.devices[own]?.c.charges ?? 0, elsewhere: elsewhereOf(rec.devices, own) }
}

/** This device's id in `me`'s MINING record, or '' before it has one. Never makes one. */
function ownDevice(me: string): string {
  const id = localFor(me, undefined, false).device
  return miningRecordFor(me).devices[id] ? id : ''
}

/** `p` with what MINING's record holds of FEATS read in by the higher value (another device's bests, this device's own counts). */
function withRecord(me: string, p: FeatProgress): FeatProgress {
  const rec = miningRecordFor(me)
  const own = ownDevice(me)
  return adoptRiders(onDevice(p, own), rec.best, own ? rec.devices[own].c : {})
}

/** The table in use (tests hand their own). */
let feats: readonly Feat[] = FEATS
export const featTable = (): readonly Feat[] => feats

/** Check the identity on screen now: read the high marks, count every tier reached, keep it. */
export function checkFeats(): void {
  const me = useCyberspace.getState().identity.pubkey
  if (!me) { if (useFeats.getState().owner) useFeats.setState({ owner: '', progress: NO_FEATS, facts: factsOf(NO_FEATS) }); return }
  const before = featsFor(me)
  const adopted = withRecord(me, before)
  const marked = withMarks(adopted, { carried: carriedNow(me), chain: chainNow(me) })
  const { progress, fresh } = evaluateFeats(feats, marked, gatherFeatFacts(me, marked), nowS())
  let kept = progress
  // Kept at once: a tier earned, and what another device brought (not this device's to lose). A high mark of its own
  // waits until it has risen enough.
  if (fresh.length > 0 || adopted !== before || (progress !== before && worthSaving(progress, stored.get(me) ?? NO_FEATS))) kept = save(me, progress)
  else if (progress !== before) memory.set(me, progress)
  const was = useFeats.getState()
  if (was.owner !== me || was.progress !== kept) useFeats.setState({ owner: me, progress: kept, facts: gatherFeatFacts(me, kept) })
  else {
    // MINING's numbers may have moved with this record unchanged: the rows read them.
    const facts = gatherFeatFacts(me, kept)
    if (!sameFacts(facts, was.facts)) useFeats.setState({ facts })
  }
}

function sameFacts(a: FeatFacts, b: FeatFacts): boolean {
  if (a.n !== b.n || a.begun !== b.begun || a.streak !== b.streak || a.rareKinds !== b.rareKinds || a.placedHere !== b.placedHere || a.elsewhere?.blasts !== b.elsewhere?.blasts || a.elsewhere?.sweeps !== b.elsewhere?.sweeps) return false
  for (const f of feats) if (f.value(a) !== f.value(b)) return false
  return true
}

/** One counted thing, for the identity it was counted for (store/miningStats.ts onMining): this record's counters. */
export function hearMining(ev: MiningEvent, me: string, heard: MiningHeard): void {
  if (ev.type !== 'survey' && ev.type !== 'detonate' && ev.type !== 'sweep') return
  const base = withRecord(me, latest(me))
  const next = ev.type === 'survey' ? afterSurvey(base, ev.rare ?? 0, heard.fresh === true, Date.now())
    : ev.type === 'detonate' ? afterBlast(base, miningRecordFor(me).devices[ownDevice(me)]?.c.charges ?? 0, ev.burning ?? 0)
      : afterSweep(base, sweptHash(me, ev.chunk))
  if (next !== base) save(me, next)
  else memory.set(me, base)
  soon()
}

/** BADGES was seen in the Bag: the tiers earned until now are no longer new. */
export function markFeatsSeen(): void {
  const me = useCyberspace.getState().identity.pubkey
  if (!me) return
  const p = featsFor(me)
  const newest = Math.max(0, ...Object.values(p.earned))
  if (p.seen >= newest) return
  const next = save(me, { ...p, seen: nowS() })
  if (useFeats.getState().owner === me) useFeats.setState({ progress: next })
}

let started = false
let queued = false
let unhear: (() => void) | null = null
let unride: (() => void) | null = null

/** One check for every change in the same turn. */
function soon(): void {
  if (queued) return
  queued = true
  queueMicrotask(() => { queued = false; checkFeats() })
}

/** Watch everything a feat reads. */
export function startFeats(): void {
  if (started) return
  started = true
  unhear = onMining(hearMining)
  // Between devices: FEATS' numbers ride in MINING's record whenever it is written anyway (lib/feats/feats.ts ridersOf).
  unride = onMiningWrite((me, device) => {
    // The counts go under `device`: a record that was another id's starts its own counts again first (onDevice).
    const had = featsFor(me)
    const p = onDevice(had, device)
    return ridersOf(p === had ? had : save(me, p))
  })
  useCyberspace.subscribe((s, p) => { if (s.identity.pubkey !== p.identity.pubkey || s.events !== p.events) soon() })
  useMiningStats.subscribe((s, p) => { if (s.flips !== p.flips) soon() })
  useInventorySync.subscribe((s, p) => { if (s.flips !== p.flips) soon() })
  useTerrain.subscribe((s, p) => { if (s.inventory !== p.inventory) soon() })
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    // Another tab's record: read again, merged at the next save.
    window.addEventListener('storage', (e: StorageEvent) => {
      if (!e.key?.startsWith(FEATS_PREFIX)) return
      const pk = e.key.slice(FEATS_PREFIX.length)
      const next = mergeFeats(memory.get(pk) ?? NO_FEATS, readFeats(kvGet(e.key)))
      memory.set(pk, next)
      if (useFeats.getState().owner === pk) soon()
    })
    // What a high mark gained since it was last stored is stored as the page goes.
    window.addEventListener('pagehide', flushFeats)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushFeats() })
  }
  checkFeats()
}

/** Tests: forget this page's memory and use `table` (the real table when none). */
export function resetFeatsForTest(table: readonly Feat[] = FEATS): void {
  memory.clear()
  stored.clear()
  feats = table
  queued = false
  measured = null
  unhear?.()
  unhear = null
  unride?.()
  unride = null
  started = false
  useFeats.setState({ owner: '', progress: NO_FEATS, facts: factsOf(NO_FEATS) })
}
