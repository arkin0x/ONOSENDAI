/**
 * useQuarry.ts - the Quarry Charge in play (DECK-0010 §8.6; owner,
 * 2026-11-27; lib/terrain/quarry.ts has the rules):
 *
 * - ARMED. PLACE with the charges chosen arms one in the cell PLACE names
 *   (store/useTerrain.ts place, through quarryHooks), on a face or in the air
 *   at the ghost, and takes one from the count. It burns FUSE_MS, blinking
 *   and beeping faster (scene/QuarryFx.tsx draws it and the countdown).
 * - THE BLAST. Then its box is cleared as mining would (useTerrain blast:
 *   your own layer, chunks respected, published like mining), with the
 *   smash's shatter and sound, scaled up. Wherever you are by then (owner,
 *   2026-12-03): reach is measured from where you stood when you armed it,
 *   the chunks it reaches stay loaded while it burns (useTerrain syncOnce),
 *   and one still loading at zero puts the blast off until it is there; it
 *   never vanishes for distance. A charge whose identity or plane is no
 *   longer on screen fizzles, in words: it never clears another identity's
 *   layer.
 * - QUARRY CHARGE+ (owner, 2026-12-24) is a charge of another kind: a box of
 *   14 a side in place of 7, everything else the same.
 * - KEPT. Each charge burning is kept per npub in IndexedDB (terrainDb.ts
 *   addCharge, never published), so a reload mid-fuse lights it again with
 *   the time it had left. Its fuse over, one tab claims it (claimCharge), and
 *   its row goes in the step that stores the blast (chargeSpent): it goes off
 *   exactly once, whichever tab holds it and whenever a page closes.
 * - DROPS. Every block the blast took that mining would have carried floats
 *   in its own cell as a small copy of itself for ten minutes, then
 *   evaporates. They are stored in the step that stores the holes, never one
 *   without the other; a blast of more blocks than DROPS_MOST floats a few
 *   to a drop (lib/terrain/quarry.ts blastDrops). Walking into its cell (the walk's gibson and the cell over
 *   it, along the whole step) collects it, with a soft sound, and so does
 *   coming within 7 gibsons of it: it flies to you (store/quarryHoming.ts;
 *   owner, 2026-11-28). Either way it is carried once (collectDrops). Drops are this
 *   device's alone: never published, never seen by anyone else. They are kept
 *   per npub in IndexedDB (lib/terrain/terrainDb.ts readDrops), so a reload
 *   within the ten minutes finds them with the time they had left; a switch
 *   of identity reads that identity's own and deletes nothing.
 *
 * MINING counts charges placed and blocks quarried (store/miningStats.ts,
 * never during a tutorial run); `tally` keeps this page's own.
 */

import { create } from 'zustand'
import { bagFor, bagOf, underWay, blastReady, fieldLoaded, headNow, offsetOf, syncTerrain, terrainSession, noteBag, putBagRight, storageAnswers, alreadyTaken, whenTaken, useTerrain, type TerrainSession } from './useTerrain'
import { quarryHooks, type ChargePrice } from './quarryHooks'
import { useCyberspace } from './useCyberspace'
import { useSmashFx } from './useSmashFx'
import { addCharge, addDrops, carriedInto, dropRowKey, carryDrops, floatOldReturns, holdReturns, keepReturns, landDrops, letGoDrops, letGoReturns, openTerrainDb, putReturns, readCharges, readDrops, removeDrops, chargeSpent, claimCharge, takeCharge } from '../lib/terrain/terrainDb'
import { FUSE_BEEPS, FUSE_MS, HOME_RADIUS, JOIN_REACH, RESTORE_GRACE_MS, blastCells, blastDrops, blastMiddle, bodyAt, boxOf, cellKey, dropBlocks, dropPlace, exactOffset, homeDistance, joinDrops, joinNear, keptStale, salvagedCells, stepCells, tidyDrops, tidyKeptCharges, type BlastBox, type ChargeKind, type Drop, type KeptCharge, type Spot } from '../lib/terrain/quarry'
import { blastSound, fuseBeeps, pickupSound } from '../lib/blueprint/smashSound'
import { sfx } from '../lib/sfx'
import { RARE_TIERS, rareTierOf } from '../lib/sfxFiles'
import { noteMining } from './miningStats'
import { inventoryRecordFor, untied, type Tied } from './inventorySync'
import { salvageCounting } from '../lib/salvage/salvage'
import { salvageGranted } from '../lib/salvage/salvageGrant'
import { withoutDelta, type InventoryDelta } from '../lib/inventoryRecord'
import { holdName, letGoOf, namesTell } from '../lib/claimRow'
import type { Inventory } from '../lib/terrain/terrainDb'
import type { PutRows, StepRow } from '../lib/terrain/chunkStore'

/** One charge burning: where it stands in cyberspace, whose it is, and when it was placed. */
export interface ArmedCharge {
  id: number
  kind: ChargeKind
  /** Its name across tabs and reloads (the stored row's key: lib/terrain/terrainDb.ts claimCharge). */
  key: string
  owner: string
  plane: number
  x: bigint
  y: bigint
  z: bigint
  /** performance.now() when it was placed. */
  armedAt: number
  /** Date.now() when it was placed. */
  armedWall: number
  /** Where you stood when it was placed: its blast reaches what you could reach from there (DECK-0009 §6.2), wherever you are at its end. */
  from: { x: bigint; y: bigint; z: bigint }
  /**
   * Read back from storage in this tab (a reload, another tab), not armed here: a fizzle here (an identity or plane
   * switch in this tab) leaves its stored copy for the tab that armed it. Only a blast or a stale read takes it.
   */
  restored?: boolean
}

/** The words when a charge's identity or place is gone by its blast. */
export const FIZZLED = 'The charge fizzled: you changed identity or place.'
/** The words when a charge is too far from where you are for its blast to land exactly (a jump of trillions of gibsons). */
export const FIZZLED_FAR = 'The charge fizzled: you went too far from it.'
/** The words when the blocks a charge would clear never load (BLAST_WAIT_MAX_MS). */
export const FIZZLED_UNLOADED = 'The charge fizzled: its blocks never loaded.'
/** The words when a charge kept from earlier ended too long ago to blast now (lib/terrain/quarry.ts KEPT_STALE_MS). */
export const FIZZLED_STALE = 'A charge you left burning went out.'

export interface QuarryState {
  charges: ArmedCharge[]
  /** Whose drops these are (the identity on screen when they were read or made). */
  owner: string
  drops: Drop[]
  /**
   * Picked up, and not in the bag LAND_SHOW_MS later: storage is busy (ten big smashes keep a slow phone's writing for a
   * minute). They float where they were again until they are, so nothing looks lost, and the page closed meanwhile finds
   * them floating there as they were seen. Drawn, and nothing else: they are being picked up already.
   */
  landing: Drop[]
  /** Bumped whenever the drops change, so the scene builds its instances again (and only then). */
  version: number
  /** Charges placed and blocks quarried on this page. */
  tally: { placed: number; quarried: number }
  /** Arm a charge in a cell of the field (cs offsets). True when it was armed. */
  arm: (cell: readonly [number, number, number], price?: ChargePrice, kind?: ChargeKind) => boolean
  /**
   * The blast of a charge, by id (its fuse calls it). Resolves once it blasted, fizzled, was found blasted by another
   * tab, or was put off until the chunks it reaches are loaded (then tried again by itself).
   */
  detonate: (id: number) => Promise<void>
  /** Collect the drops in these cells (cyberspace cells, `x,y,z,plane` keys): carried, and gone. Returns how many. */
  collect: (keys: ReadonlySet<string>) => number
  /**
   * Collect these drops themselves (store/quarryHoming.ts, as each arrives): carried, and gone. Only those still among
   * the drops count, so a drop already taken by the walk is never carried twice. `flying`: one pickup sound at most every
   * PICKUP_GAP_MS, for a stream. Returns how many blocks left the air; they are in the bag once storage says their rows
   * were still there (another tab may have carried them first), a moment later. Each call writes the inventory and lets
   * the drops' rows go in one transaction, never one without the other: mining saves the inventory on its own, so a later write of the drops could leave a
   * crash with a drop both carried and kept. So a stream is batched by its caller (store/quarryHoming.ts BATCH_MS),
   * holding the drops back from memory and storage alike, never by changing memory now and writing later.
   */
  collectDrops: (drops: readonly Drop[], flying?: boolean) => number
  /** Evaporate the drops past their time. */
  prune: (now?: number) => void
  /**
   * Blocks a swarm pod's strike loosened (store/useSwarm.ts), floating where they were for `owner`, exactly as a blast's
   * drops do: kept on this device, never published, collected by walking into them or homing in.
   */
  addLoose: (owner: string, made: readonly Drop[]) => void
}

let nextId = 0
/** Each burning charge's fuse and beeps. */
const fuses = new Map<number, { timer: ReturnType<typeof setTimeout>; stop: () => void }>()
/**
 * Whether each charge burning is kept in storage, by key: true once its row is written (or it was read from one),
 * false when it could not be. A kept charge blasts only once it is claimed (terrainDb.ts claimCharge), so of two tabs
 * holding it exactly one blasts it.
 */
const keeping = new Map<string, Promise<boolean>>()
/** How long a charge whose fuse is over waits before it is tried again, while the chunks its blast reaches load, ms. */
export const BLAST_WAIT_MS = 400
/** How long in all it waits for them before it fizzles (FIZZLED_UNLOADED), ms; the field is asked again this often meanwhile. */
export const BLAST_WAIT_MAX_MS = 30_000
const BLAST_NUDGE_MS = 5_000
/** How many times each charge waiting for its chunks was tried (one every BLAST_WAIT_MS: the timers are its clock). */
const waiting = new Map<number, number>()
/**
 * The keys of charges that ended on this page (blasted, fizzled, gone stale, or found blasted by another tab): a read
 * of storage, now or later, never lights one again here (no countdown for a charge already gone, nor for one this tab
 * let go: a fizzle here leaves the stored copy for the tab that armed it, but this tab is done with it). One
 * whose blast was never stored is taken out of it, and burns again.
 */
const ended = new Set<string>()

/** A charge's name across tabs and reloads. */
function newKey(): string {
  try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID() } catch { /* below */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/** This page among the tabs of this device, for the charges it sets off (terrainDb.ts claimCharge). */
const THIS_TAB = newKey()

/** A charge as its row keeps it (lib/terrain/terrainDb.ts addCharge). */
const keptOf = (c: ArmedCharge): KeptCharge => ({
  key: c.key, x: c.x.toString(), y: c.y.toString(), z: c.z.toString(), plane: c.plane, armedWall: c.armedWall,
  from: { x: c.from.x.toString(), y: c.from.y.toString(), z: c.from.z.toString() },
  ...(c.kind === 'plus' ? { kind: c.kind } : {}),
})

/** A fizzled charge's row let go, through a database of its own (the field it was armed in may be closed by now). */
function forget(owner: string, key: string): void {
  keeping.delete(key)
  void openTerrainDb().then((db) => takeCharge(db, owner, key).finally(() => db.close())).catch(() => { /* none kept */ })
}
let pruneTimer: ReturnType<typeof setTimeout> | undefined

/** A drop's identity: its cell, its kind and when it evaporates. */
const dropId = (d: Drop): string => `${d.key}|${d.id}|${d.expires}`
/**
 * Drops collected on this page, by identity and drop: a read of the stored
 * drops that was under way when one was collected never brings it back
 * (review of #952). Each forgets its drops once they would have evaporated.
 */
const collected = new Map<string, Map<string, number>>()

/** The identity on screen as TERRAIN names it (store/useTerrain.ts syncOnce: '' is 'local'). */
const onScreen = (): string => useCyberspace.getState().identity.pubkey || 'local'

/**
 * A charge's fuse out early: its beeps stop at once, it is gone, and it clears nothing. Its stored copy goes with it
 * when this tab armed it; one only read back here leaves it for the tab that armed it.
 */
function fizzle(c: ArmedCharge): void {
  const fuse = fuses.get(c.id)
  fuses.delete(c.id)
  waiting.delete(c.id)
  ended.add(c.key)
  if (fuse) { clearTimeout(fuse.timer); fuse.stop() }
  // Read back here: its row stays for the tab that armed it (this tab never lights it again: `ended`).
  if (c.restored) keeping.delete(c.key)
  else forget(c.owner, c.key)
}

/** A charge's fuse lit: its blast tried in `wait` ms, its beeps from `beeps` (ms from now). */
function light(c: ArmedCharge, wait: number, beeps: readonly number[]): void {
  fuses.set(c.id, { timer: setTimeout(() => void useQuarry.getState().detonate(c.id), wait), stop: fuseBeeps(beeps) })
}

/**
 * A charge whose fuse is over but whose blast cannot be applied yet (a chunk it reaches is still loading, or was let go
 * before this build kept them): it stays, the field is asked to load them (store/useTerrain.ts syncOnce keeps a
 * burning charge's chunks), and it is tried again shortly. Never deleted for it.
 */
function putOff(c: ArmedCharge): void {
  if (fuses.has(c.id)) return
  const tries = waiting.get(c.id) ?? 0
  // Waited long enough: out, with a word, and its chunks let go (no longer burning: store/useTerrain.ts syncOnce).
  if (tries * BLAST_WAIT_MS >= BLAST_WAIT_MAX_MS) {
    useQuarry.setState({ charges: useQuarry.getState().charges.filter((x) => x.id !== c.id) })
    fizzle(c)
    useTerrain.getState().say(FIZZLED_UNLOADED)
    void syncTerrain()
    return
  }
  // The field asked for its chunks once, then only now and then: they load on their own once wanted.
  if (tries % Math.round(BLAST_NUDGE_MS / BLAST_WAIT_MS) === 0) void syncTerrain()
  waiting.set(c.id, tries + 1)
  fuses.set(c.id, { timer: setTimeout(() => void useQuarry.getState().detonate(c.id), BLAST_WAIT_MS), stop: () => {} })
}

/**
 * What floats for the identities not shown, by identity: the store holds the drops of one at a time. Set aside when
 * another's take their place, back when it is shown again (showDropsOf), and until then as good as floating.
 */
const aside = new Map<string, readonly Drop[]>()
/** Evaporated: gone from view, and in no bag. */
const faded = new WeakSet<Drop>()
/** The drops floating for an identity, shown or not. */
const dropsOf = (owner: string): readonly Drop[] => { const q = useQuarry.getState(); return q.owner === owner ? q.drops : aside.get(owner) ?? [] }
/** The drops floating for an identity from now on, shown or not. */
function setDropsOf(owner: string, drops: readonly Drop[]): void {
  const q = useQuarry.getState()
  if (q.owner === owner) useQuarry.setState({ drops: [...drops], version: q.version + 1 })
  else if (drops.length) aside.set(owner, drops)
  else aside.delete(owner)
}
/** The store holds this identity's drops from here on. */
function showDropsOf(owner: string): void {
  const q = useQuarry.getState()
  if (q.owner === owner) return
  if (q.owner && q.drops.length) aside.set(q.owner, q.drops)
  const now = Date.now(), back = aside.get(owner) ?? []
  aside.delete(owner)
  for (const d of back) if (d.expires <= now) faded.add(d)
  useQuarry.setState({ owner, drops: back.filter((d) => d.expires > now), landing: [], version: q.version + 1 })
  schedulePrune()
}

/** The database a field of this identity keeps its drops in, while it is on screen. */
const dbOf = (owner: string): IDBDatabase | null => (terrainSession?.owner === owner ? terrainSession.db : null)

/** How long a pickup may take to reach the bag before its drops are shown where they were again, ms. */
export const LAND_SHOW_MS = 300
/** The drops the scene draws: those floating, and those picked up that are not in the bag yet. */
export const drawnDrops = (q: Pick<QuarryState, 'drops' | 'landing'>): readonly Drop[] => (q.landing.length ? [...q.drops, ...q.landing] : q.drops)

/**
 * The drops known to have a row in storage. One of these is carried only while its row is there (take): gone, another
 * tab carried it. Any other is this page's alone (no storage here, or a write that failed), carried from memory.
 */
const stored = new WeakSet<Drop>()
const noteStored = (drops: readonly Drop[]): void => { for (const d of drops) { stored.add(d); written.add(d) } }
/** The drops a row was ever asked for, whether it is there yet or not: none of these is carried without asking storage (take). */
const written = new WeakSet<Drop>()
/** Asked for, and the write failed: still to be stored once storage is there (fieldReady, leftDrops). */
const rowLost = new WeakSet<Drop>()
/** Whether a drop floating here has no row and none on its way. */
const rowless = (d: Drop): boolean => !stored.has(d) && (!written.has(d) || rowLost.has(d))

/** Keep new drops, one row each (never published). A failed write keeps them in memory for this page. */
function keepDrops(owner: string, made: readonly Drop[]): void {
  const db = dbOf(owner)
  if (!db || !made.length) return
  for (const d of made) written.add(d)
  void addDrops(db, owner, made).then(() => noteStored(made), () => { /* kept in memory */ })
}

/** A blast's drops whose row was written in the step that took their blocks, so for the blocks this tab was first at alone. */
const rowed = new WeakSet<Drop>()

/**
 * The row of a drop that gets it with its hole: still to come, or never to (its blocks stand, or another tab has them).
 * Never too for any drop taken back while a pickup of it was under way: one that has a row all the same is let go with it.
 * Until it is there the drop is in no stored bag either, so in storage its blocks are always in one place.
 */
const rowOf = new WeakMap<Drop, 'due' | 'never'>()
/** Picked up, and storage has not let it go yet. What becomes of it is settled there (take). */
const picked = new WeakSet<Drop>()

/**
 * A blast's drops written in the very step that stores its holes (useTerrain blast), each for the blocks stored of it:
 * the page closed at any moment, a block stands where it stood or floats. `blocks`: the places of each drop's blocks.
 * Asked again for what an earlier write failed to store.
 */
export function dropRows(owner: string, made: readonly Drop[], blocks: readonly number[][]): PutRows {
  const of = new Map<number, number>()
  blocks.forEach((l, i) => { for (const p of l) of.set(p, i) })
  // Of a preview test drop nothing is kept.
  for (const d of made) if (!d.test) { written.add(d); rowOf.set(d, 'due') }
  return (meta, places) => {
    const n = new Map<number, number>()
    for (const p of places) { const i = of.get(p); if (i !== undefined) n.set(i, (n.get(i) ?? 0) + 1) }
    const now = Date.now()
    const put: Drop[] = []
    for (const [i, count] of n) {
      const d = made[i]
      // One picked up meanwhile gets its row all the same: the pickup takes it from there.
      if (d.test || (d.expires <= now && !picked.has(d))) continue
      const { n: _all, ...one } = d
      meta.put({ key: dropRowKey(owner, d), value: count > 1 ? { ...one, n: count } : one })
      put.push(d)
    }
    return () => { noteStored(put); for (const d of put) { rowed.add(d); rowOf.delete(d) } }
  }
}

/** How long a drop storage would not let go of floats before it can be picked up again, ms: twice as long each time, a minute at most. */
export const REST_MS = 5000
const REST_MOST_MS = 60_000
const resting = new WeakMap<Drop, { until: number; ms: number }>()
const rest = (d: Drop): void => {
  const ms = Math.min((resting.get(d)?.ms ?? REST_MS / 2) * 2, REST_MOST_MS)
  resting.set(d, { until: Date.now() + ms, ms })
}
/** Whether a drop floats on for now after a pickup that storage refused: it neither flies to you nor is picked up. */
export const dropRests = (d: Drop, now: number): boolean => now < (resting.get(d)?.until ?? 0)

/** What waits for a database of its own (withDb), and how many do. */
let turn: Promise<unknown> = Promise.resolve()
let turns = 0
/**
 * `f` with the database of an identity: its field's own, or one opened for this, when its field is closed by now or has
 * none (storage opened too late for it, or could not be read then). Those run one after another, and anything asked
 * while one waits runs after it: a pickup never comes before the write of what it picks up.
 */
export function withDb<T>(owner: string, f: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = dbOf(owner)
  if (db && !turns) return f(db)
  turns++
  const run = turn.then(() => {
    const now = dbOf(owner)
    return now ? f(now) : openTerrainDb().then((own) => { storageAnswers(); return f(own).finally(() => own.close()) })
  }).finally(() => { turns-- })
  turn = run.catch(() => undefined)
  return run
}

/** Drops found in storage for `owner`, put among those floating unless they are there, or were collected here. */
function showDrops(owner: string, found: readonly Drop[]): void {
  const st = useQuarry.getState()
  if (terrainSession?.owner !== owner || st.owner !== owner) return
  noteStored(found)
  const have = new Set(st.drops.map(dropId))
  const gone = collected.get(owner)
  const add = found.filter((d) => !have.has(dropId(d)) && !gone?.has(dropId(d)))
  if (!add.length) return
  useQuarry.setState({ drops: [...st.drops, ...add], version: st.version + 1 })
  schedulePrune()
  collectWhereYouAre(null)
}

/**
 * Drops of blocks another tab of this device had taken first, gone again: that tab has them (useTerrain.ts whenTaken).
 * Picked up already, or joined to another drop, their blocks go out of the bag instead.
 */
export function takeBack(s: TerrainSession, drops: readonly Drop[]): void {
  if (!drops.length) return
  const all = dropsOf(s.owner), floating = new Set(all)
  const here = drops.filter((d) => floating.has(d)), gone = drops.filter((d) => !floating.has(d) && !d.test && !faded.has(d))
  if (here.length) {
    const away = new Set(here)
    setDropsOf(s.owner, all.filter((d) => !away.has(d)))
    forgetDrops(s.owner, here)
  }
  const by = new Map<number, number>()
  // Never stored and not picked up, it only went from view: it is in no bag.
  for (const d of gone) if (!picked.has(d) && !rowOf.has(d)) by.set(d.id, (by.get(d.id) ?? 0) + dropBlocks(d))
  for (const d of drops) if (rowOf.has(d) || picked.has(d)) rowOf.set(d, 'never')
  putBagRight(s, by)
}
/** The same for a blast's, `blocks` the places in `taken` of each one's: one left with some of its blocks floats on for those. `never`: told when none of it was stored, nor will be. */
function takeBackBlast(s: TerrainSession, taken: readonly unknown[], drops: readonly Drop[], blocks: readonly number[][], never?: () => void): void {
  const of = new Map<number, number>(), left = blocks.map((l) => l.length), refused = new Set<number>()
  blocks.forEach((l, i) => { for (const p of l) of.set(p, i) })
  whenTaken(s, taken, (places) => {
    const lost = new Map<number, number>()
    for (const p of places) refused.add(p)
    if (refused.size === taken.length) never?.()
    for (const p of places) { const i = of.get(p); if (i !== undefined) lost.set(i, (lost.get(i) ?? 0) + 1) }
    if (!lost.size) return
    const floating = new Set(dropsOf(s.owner))
    const none: Drop[] = [], owed = new Map<number, number>()
    for (const [i, n] of lost) {
      const d = drops[i]
      left[i] -= n
      if (left[i] <= 0) { none.push(d); continue }
      // Picked up already: with a row it was carried for what the row said, the blocks that were this tab's.
      if (!floating.has(d) && !faded.has(d) && !rowed.has(d) && !picked.has(d)) owed.set(d.id, (owed.get(d.id) ?? 0) + n)
      d.n = left[i]
    }
    putBagRight(s, owed)
    takeBack(s, none)
  })
}
/** The drops a blast or a strike left, `places` where in `taken` each comes from: those another tab was first at taken back. */
export function takeBackTaken(s: TerrainSession, taken: object, drops: readonly Drop[], places: readonly number[]): void {
  whenTaken(s, taken, (no) => takeBack(s, drops.filter((_, i) => no.has(places[i]))))
}

/* ---- What a smash brings back (Salvage: lib/blueprint/smashRun.ts) ---- */

/** A smash's returns waiting for its answer: whose, what, and whether they are written down. */
export interface HeldReturns {
  owner: string
  key: string
  drops: Drop[]
  saved: boolean
  beat: ReturnType<typeof setInterval>
  /** This page holds their name (returnsName), and a free one tells (lib/claimRow.ts). */
  named: boolean
  /** The write that takes the blocks away had them in it (writeHeld), the last time it was tried. */
  put: boolean
  /** Floated, or forgotten: a write of the blocks tried again only now leaves them out. */
  over: boolean
}
/** The returns this page is working out the answer for, by key. */
const answering = new Set<string>()
/** How long returns wait for their answer before another page takes it for never coming (their page closed), ms. */
export const RETURNS_WAIT_MS = 20_000
/** The name a page holds while it works out what becomes of these returns: free, that page is gone and nobody waits for them. */
const returnsName = (key: string): string => `onosendai:returns:${key}`

/**
 * A smash's returns written down before its answer is known: the page closed meanwhile, they float when it opens again.
 * They go into the very write that takes the blocks away (writeHeld), whose end is `stored`; a field that stores no
 * blocks (null) writes them on their own.
 */
export function holdBack(owner: string, drops: Drop[], stored: Promise<void> | null): HeldReturns {
  const key = newKey()
  // However late the answer is, no other page takes them for left while this one waits for it.
  // One at a time: with storage gone each takes longer to give up than the next takes to come, and pickups wait behind them.
  let asking = false
  const beat = setInterval(() => {
    if (asking) return
    asking = true
    void withDb(owner, (db) => keepReturns(db, owner, key, Date.now())).catch(() => { /* asked again */ }).finally(() => { asking = false })
  }, RETURNS_WAIT_MS / 4)
  const held: HeldReturns = { owner, key, drops, saved: false, beat, named: false, put: false, over: false }
  answering.add(held.key)
  void holdName(returnsName(key)).then((ok) => {
    held.named = ok && namesTell()
    // A browser gives the name a moment after the blocks' write as a rule: said there now, never before it is held.
    if (held.named && held.put && !held.over) void withDb(owner, (db) => keepReturns(db, owner, key, Date.now(), true)).catch(() => { /* they wait RETURNS_WAIT_MS */ })
  })
  if (stored) void stored.then(() => { held.saved = held.put })
  else void withDb(owner, (db) => holdReturns(db, owner, held.key, drops, Date.now(), held.named)).then(() => { held.saved = true }, () => { /* in memory only */ })
  return held
}
/** Put them in the write that takes their blocks away, as its turn comes (lib/terrain/chunkStore.ts CellEdit `also`). */
export function writeHeld(meta: IDBObjectStore, held: HeldReturns): void {
  held.put = !held.over
  if (held.put) putReturns(meta, held.owner, held.key, held.drops, Date.now(), held.named)
}
/** Nothing waits for them on this page any more. */
function heldDone(held: HeldReturns): void {
  held.over = true
  answering.delete(held.key)
  letGoOf(returnsName(held.key))
}

/** The answer: it compiled, so nothing comes back. */
export function forgetReturns(held: HeldReturns): void {
  held.over = true
  const done = (): void => { clearInterval(held.beat); heldDone(held) }
  void withDb(held.owner, (db) => letGoReturns(db, held.owner, held.key, held.drops)).then(done, () => {
    // Written down, and storage does not answer now: asked until it does, or they would float after a reload.
    if (held.saved) setTimeout(() => forgetReturns(held), RETURNS_WAIT_MS / 4)
    else done()
  })
}

/** The drops of the field on screen that a smash's blocks join: near its middle, and not about to fly to you. */
function floatingNear(s: TerrainSession, at: Spot): Drop[] {
  const st = useQuarry.getState()
  if (st.owner !== s.owner) return []
  const now = Date.now()
  const o = s.world.origin
  const x = Number(at.x - o.x), y = Number(at.y - o.y), z = Number(at.z - o.z)
  const [bx, by, bz] = offsetOf(s, headNow())
  return st.drops.filter((d) => {
    // One whose hole is not stored yet joins nothing: some of its blocks may still turn out to be another tab's.
    if (d.test || rowOf.has(d) || d.plane !== at.plane || d.expires <= now) return false
    const p = dropPlace(d, o)
    if (Math.abs(p.x - x) > JOIN_REACH || Math.abs(p.y - y) > JOIN_REACH || Math.abs(p.z - z) > JOIN_REACH) return false
    return homeDistance(p.x - bx - 0.5, p.y - by - 1, p.z - bz - 0.5) > HOME_RADIUS + 1
  })
}

/**
 * What a smash round `at` brought back floats, for whoever struck: joined to what floats there (lib/terrain/quarry.ts
 * joinNear), kept as a blast's drops are. Their field gone from the screen (another identity's there, TERRAIN left),
 * they are kept all the same, and float when that identity is next here. `held`: written down until now (holdBack).
 */
export function floatReturns(owner: string, drops: Drop[], at: Spot, held?: HeldReturns): void {
  if (held) clearInterval(held.beat)
  if (!drops.length) return
  const s = terrainSession
  const here = s?.owner === owner
  const { add, joins } = here ? joinNear(drops, floatingNear(s, at)) : { add: drops, joins: [] }
  const joined = joins.map((j) => joinDrops(j.was, j.more, j.expires))
  if (here) {
    showDropsOf(owner)
    const st = useQuarry.getState()
    const was = new Set(joins.map((j) => j.was))
    const others = was.size ? st.drops.filter((d) => !was.has(d)) : st.drops
    useQuarry.setState({ drops: [...others, ...joined, ...add], version: st.version + 1 })
  }
  for (const d of [...add, ...joined]) written.add(d)
  void withDb(owner, (db) => landDrops(db, owner, add, joins, (d) => stored.has(d), held && { key: held.key, saved: () => held.saved })).then(() => {
    noteStored(add); noteStored(joined)
    // Back on screen while they were written: shown now, or read with the rest of its drops.
    if (!here) showDrops(owner, add)
  }, () => {
    // Kept in memory, unless they are still written down as held: those float from there (floatLeftReturns), so not here
    // too, and none of them is carried meanwhile.
    // Not written, and not written down as held either: the field that has storage stores them (fieldReady,
    // leftDrops). One joined to a stored drop floats as that drop again, as its row still has it, and what joined it
    // by itself beside it, to be stored so.
    if (!held?.saved) {
      for (const d of add) rowLost.add(d)
      const apart = new Map<Drop, readonly Drop[]>()
      joins.forEach((j, i) => { if (!stored.has(j.was)) rowLost.add(joined[i]); else apart.set(joined[i], [j.was, ...j.more]) })
      if (apart.size) setDropsOf(owner, dropsOf(owner).flatMap((d) => apart.get(d) ?? [d]))
      // Nor lost with someone else on screen: they float when that identity is back.
      if (!here) setDropsOf(owner, [...dropsOf(owner), ...add])
    }
    if (!held?.saved || !here) return
    noteStored(add); noteStored(joined)
    const mine = new Set([...add, ...joined])
    const now = terrainSession
    if (useQuarry.getState().owner === owner) useQuarry.setState((q) => ({ drops: [...q.drops.filter((d) => !mine.has(d)), ...joins.filter((_, i) => q.drops.includes(joined[i])).map((j) => j.was)], version: q.version + 1 }))
    if (now?.owner === owner && now.db) floatLeftReturns(now, now.db, true)
  }).finally(() => { if (held) heldDone(held) })
  if (!here) return
  schedulePrune()
  collectWhereYouAre(null)
}

/** The next look at returns that still wait (floatLeftReturns): one at a time. */
let nextLook: ReturnType<typeof setTimeout> | undefined
/**
 * Returns whose page closed before the answer: floated, now for those whose page is known to be gone (its name is free)
 * and those kept long enough, later for the rest.
 */
function floatLeftReturns(s: TerrainSession, db: IDBDatabase, show: boolean): void {
  const look = async (left?: ReadonlySet<string>): Promise<void> => {
    const now = Date.now()
    const { drops, next, named } = await floatOldReturns(db, s.owner, now - RETURNS_WAIT_MS, now, answering, left)
    // The first look's are read with the rest of the drops where that read comes after it (fieldReady, below).
    if ((show || left) && drops.length) showDrops(s.owner, drops)
    if (!left && named.length && namesTell()) {
      const free = new Set<string>()
      try {
        for (const key of named) if (!answering.has(key) && await holdName(returnsName(key))) free.add(key)
        if (free.size) { await look(free); return }
      } finally { for (const key of free) letGoOf(returnsName(key)) }
    }
    if (next === null || terrainSession !== s) return
    clearTimeout(nextLook)
    nextLook = setTimeout(() => { if (terrainSession === s && s.db) floatLeftReturns(s, s.db, true) }, Math.max(0, next + RETURNS_WAIT_MS - Date.now()) + 50)
  }
  void look().catch(() => { /* read next time */ })
}
/** A smash another page left was answered (lib/blueprint/smashLeft.ts): what it brings back need not wait for the next look. */
export function floatAnswered(owner: string): void {
  if (terrainSession?.owner === owner && terrainSession.db) floatLeftReturns(terrainSession, terrainSession.db, true)
}

/** Let drops go from storage (evaporated, or found collected), their rows alone. */
function forgetDrops(owner: string, gone: readonly Drop[]): void {
  if (!gone.length) return
  const db = dbOf(owner), go = (d: IDBDatabase): Promise<unknown> => removeDrops(d, owner, gone)
  // Their field has no storage yet, and a smash's returns may have a row all the same (floatReturns).
  if (db) void go(db).catch(() => { /* read and tidied next time */ })
  else if (gone.some((d) => written.has(d))) void withDb(owner, go).catch(() => { /* read and tidied next time */ })
}

/** The next evaporation, timed: one timer for the soonest drop. */
function schedulePrune(): void {
  clearTimeout(pruneTimer)
  const drops = useQuarry.getState().drops
  if (!drops.length) return
  let soonest = Infinity
  for (const d of drops) soonest = Math.min(soonest, d.expires)
  pruneTimer = setTimeout(() => useQuarry.getState().prune(), Math.max(50, soonest - Date.now() + 20))
}

/** The last pickup sound of a stream of flying drops (performance.now()): one at most every PICKUP_GAP_MS. */
let lastPickup = -Infinity
const PICKUP_GAP_MS = 90

/**
 * The blasts whose rare-tier sound has played, by the evaporation time their
 * drops share (one blast makes all its drops in one moment, and storage keeps
 * the time, so it names the blast after a reload too). At most one tier sound
 * a blast: a blast through a Glowcore vein, its drops carried in batches
 * (store/quarryHoming.ts BATCH_MS), sounds one ping, not one a batch.
 */
const blastsHeard = new Set<number>()

/**
 * The tier sound a pickup of `taken` plays, if any, with `left` the drops
 * still floating: for each blast among them not yet heard, the rarest rare
 * drop taken from it, once nothing rarer from it still floats (the rarest
 * collected); of those, the rarest. Every blast that sounded (or was
 * outranked by a rarer one in the same pickup) is marked heard. The rest of
 * the pickup is the plain pickup sound.
 */
function blastTierSound(taken: readonly Drop[], left: readonly Drop[]): number {
  const best = new Map<number, number>()
  for (const d of taken) {
    if (blastsHeard.has(d.expires)) continue
    const tier = rareTierOf(d.id)
    if (tier > (best.get(d.expires) ?? -1)) best.set(d.expires, tier)
  }
  let play = -1
  for (const [blast, tier] of best) {
    if (left.some((d) => d.expires === blast && rareTierOf(d.id) > tier)) continue
    blastsHeard.add(blast)
    play = Math.max(play, tier)
  }
  // Blasts whose drops are all gone are forgotten.
  for (const blast of blastsHeard) if (!left.some((d) => d.expires === blast)) blastsHeard.delete(blast)
  return play
}
/**
 * Carry the drops `match` picks, and let them go, in one step: whatever asks
 * second finds them gone, so each is carried once. Nothing until the field's
 * saved inventory is read: the read would overwrite what was carried, and the
 * drop would stay gone (review of #960).
 */
/** From a pickup storage did not take to the next try, ms. */
const CARRY_AGAIN_MS = 2000
/** How many blocks of each kind some drops hold. */
const blocksOf = (drops: readonly Drop[]): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const d of drops) out[d.id] = (out[d.id] ?? 0) + dropBlocks(d)
  return out
}

function take(match: (d: Drop) => boolean, flying: boolean): number {
  const st = useQuarry.getState()
  const s = terrainSession
  if (!st.drops.length || !s || s.owner !== st.owner || !fieldLoaded(s)) return 0
  const now = Date.now()
  const left: Drop[] = []
  const taken: Drop[] = []
  // A preview test drop is picked up, carrying nothing (lib/terrain/quarry.ts Drop.test).
  const real: Drop[] = []
  for (const d of st.drops) {
    if (d.expires > now && match(d) && !dropRests(d, now)) { if (!d.test) real.push(d); taken.push(d) }
    else left.push(d)
  }
  if (!taken.length) return 0
  if (!real.length) {
    useQuarry.setState({ drops: left, version: st.version + 1 })
    pickupSound()
    return 0
  }
  const n = real.reduce((sum, d) => sum + dropBlocks(d), 0)
  // Those with a row, or one on its way: in the bag only once storage has let it go. With no storage in this field the
  // rest are this page's alone, and go straight in.
  const kept = s.db ? real : real.filter((d) => written.has(d))
  const gone = collected.get(st.owner) ?? new Map<string, number>()
  collected.set(st.owner, gone)
  const noteGone = (drops: readonly Drop[]): void => { for (const d of drops) gone.set(dropId(d), d.expires) }
  // Asked at once, any later read of storage comes after the pickup. Asked in turn (withDb), the next field may be read
  // first, and must still find them: their rows go with the pickup alone.
  const waits = new Set(s.db && !turns ? [] : kept)
  noteGone(taken.filter((d) => !waits.has(d)))
  useQuarry.setState({ drops: left, version: st.version + 1 })
  /** These in the bag: the inventory they leave, as recorded for sync. `rowed`: storage let them go for good, so they are recorded now, whether or not the blocks they came from are stored yet. `tied`: what the count waits for, with storage open. */
  const give = (drops: readonly Drop[], rowed = false, tied?: Tied): Inventory => {
    const got = new Map<number, number>()
    for (const d of drops) got.set(d.id, (got.get(d.id) ?? 0) + dropBlocks(d))
    const before = useTerrain.getState().inventory
    let inv = before
    for (const [id, count] of got) inv = carriedInto(inv, id, count)
    // Recorded for sync as every carry is (store/inventorySync.ts): the counts back as the totals across your devices.
    // Blocks of natural ground count toward the next Salvage recipe, whatever broke them loose (lib/salvage/salvage.ts).
    inv = noteBag(s, before, inv, !rowed, drops.flatMap(salvagedCells), tied)
    useTerrain.setState({ inventory: inv })
    return inv
  }
  // Carried and gone in one transaction (terrainDb.ts carryDrops), so a crash never leaves a drop both, and of two tabs
  // holding it one carries it: the rows of these drops alone, never every drop still floating (with thousands left over,
  // writing them all at every pickup was most of what made the frames drop: owner, 2026-12-03). A stream of flying
  // drops is carried in batches (store/quarryHoming.ts BATCH_MS), so it writes at most once a batch.
  if (kept.length < real.length) give(real.filter((d) => !written.has(d)))
  if (kept.length) {
    let there: Drop[] | null = null
    let into: InventoryDelta | null = null, landed = false
    /** Each as it went into the bag here. */
    const had = new Map<Drop, Drop>()
    const due = (d: Drop): boolean => !!s.db && rowOf.get(d) === 'due'
    // Asked and held back is not carried: said so, or an empty step would count as one that was stored.
    let held = false
    const stop = (): null => { held = true; return null }
    const carried = (): void => { if (held) { held = false; throw new Error('not to be carried yet') } }
    const back = (d: Drop): boolean => rowOf.get(d) === 'never'
    const elsewhere = (d: Drop): boolean => stored.has(d) || back(d)
    for (const d of kept) picked.add(d)
    /** These in the bag now; stored there, and counted, only with their rows gone. */
    const tied: Tied = { waits: () => !landed }
    const hold = (drops: readonly Drop[]): void => {
      give(drops, false, tied)
      // What was picked up, not by how much the bag shows more: overspent across your devices, that is less.
      into = { add: blocksOf(drops), spend: {}, compiler: false }
      ;(s.apart ??= new Set()).add(into)
      ;(s.open ??= new Set()).add(refused)
    }
    const carry = (rows: unknown[]): (() => Inventory) | 'rows' | null => {
      // Its field gone meanwhile (another identity's inventory is on screen): none carried, all still there for next time.
      if (terrainSession !== s) return null
      const rowed = kept.flatMap((d, i) => {
        if (!rows[i]) return []
        noteStored([d])
        const [row] = tidyDrops([rows[i]], now)
        if (!row || back(d)) return []
        had.set(d, row)
        return [row]
      })
      // Never in storage: this page's alone, as safe as the blocks they came from.
      const alone = kept.filter((d, i) => !rows[i] && !elsewhere(d))
      for (const d of alone) had.set(d, { ...d })
      there = [...rowed, ...alone]
      if (!there.length) return kept.some((d, i) => rows[i] && back(d)) ? 'rows' : null
      // A field with no storage never read the inventory kept there: its rows are not this one's to write.
      if (!s.db) {
        give(rowed, true)
        for (const d of alone) rowOf.delete(d)
        if (alone.length) give(alone)
        return 'rows'
      }
      hold(there)
      // The hole of one of them is not stored yet: neither is this, until it is.
      if (kept.some((d, i) => !rows[i] && due(d))) return stop()
      return () => bagFor(s, useTerrain.getState().inventory, undefined, into!)
    }
    // Still not in the bag a moment later: back in view until they are.
    const late = setTimeout(() => {
      const q = useQuarry.getState()
      if (terrainSession === s && q.owner === s.owner) useQuarry.setState({ landing: [...q.landing, ...kept], version: q.version + 1 })
    }, LAND_SHOW_MS)
    // One whose row went meanwhile is in another tab's bag: out of this one again. So is one taken back while the step
    // that carried it was ending; `off`: left out in that step already.
    const settled = (less: readonly Drop[] = [], off?: ReadonlySet<Drop>): void => {
      const theirs = [...less, ...kept.flatMap((d) => (had.has(d) && back(d) && !off?.has(d) ? [had.get(d)!] : []))]
      landed = true
      for (const d of kept) picked.delete(d)
      s.open?.delete(refused)
      if (into) s.apart?.delete(into)
      takeBack(s, theirs)
      untied(st.owner)
    }
    // In the bag, and their rows not gone: until they are, neither the bag's row nor the count has them.
    const last = (): Promise<void> => {
      let theirs: Drop[] = []
      const off = new Set<Drop>()
      return withDb(st.owner, (db) => carryDrops(db, st.owner, kept, (rows) => {
        if (!bagOf(s) || kept.some((d, i) => !rows[i] && due(d))) return stop()
        // A row gone, or never to come, is in another tab's bag; one with fewer blocks than went into this bag, the rest is.
        theirs = kept.flatMap((d, i) => {
          const went = had.get(d)
          if (!went) return []
          const [row] = rows[i] ? tidyDrops([rows[i]], now) : []
          const n = dropBlocks(went) - (rows[i] && !back(d) ? (row ? dropBlocks(row) : 0) : elsewhere(d) ? 0 : dropBlocks(went))
          if (back(d)) off.add(d)
          return n > 0 ? [{ ...went, n }] : []
        })
        return () => withoutDelta(bagFor(s, bagOf(s)!, undefined, into!), { add: blocksOf(theirs), spend: {}, compiler: false })
      })).then(carried).then(() => settled(theirs, off))
    }
    const again = (): void => { setTimeout(() => { if (terrainSession === s) underWay(s, last()).catch(again) }, CARRY_AGAIN_MS) }
    // Its field closed with their rows still there: they were never picked up.
    const never = (): void => {
      tied.never = true
      s.open?.delete(refused)
      if (into) s.apart?.delete(into)
      for (const d of kept) gone.delete(dropId(d))
      // The next field reads those with a row; the rest are this page's alone.
      const alone = kept.filter((d) => !stored.has(d) && !back(d))
      if (alone.length) setDropsOf(st.owner, [...dropsOf(st.owner), ...alone])
    }
    const refused = { last, never }
    void underWay(s, withDb(st.owner, (db) => carryDrops(db, st.owner, kept, carry)).then(carried).then(() => settled(), () => {
      if (into) again()
      if (there || terrainSession !== s) return
      // Refused before their rows were read: the same, their rows still to go.
      if (s.db) { there = kept.filter((d) => !back(d)); for (const d of there) had.set(d, { ...d }); hold(there); again(); return }
      // Storage gone again. One with a row floats on, to be picked up with it; the rest never had one.
      const rowed = kept.filter((d) => stored.has(d) && !back(d))
      const none = kept.filter((d) => !stored.has(d) && !back(d))
      for (const d of none) rowOf.delete(d)
      if (none.length) { there = none; give(none) }
      for (const d of rowed) rest(d)
      if (rowed.length) setDropsOf(st.owner, [...dropsOf(st.owner), ...rowed])
    })).then(() => {
      clearTimeout(late)
      // One whose hole is still to be stored, or taken back, stays marked: it is not in the bag to be taken out.
      if (!into) for (const d of kept) if (!rowOf.has(d)) picked.delete(d)
      if (there?.length) noteGone(kept.filter((d) => waits.has(d) && !useQuarry.getState().drops.includes(d)))
      else if (terrainSession !== s) {
        for (const d of kept) gone.delete(dropId(d))
        // Those that never got a row are this page's alone: they float on in the field that came.
        const alone = there ? [] : kept.filter((d) => waits.has(d) && !stored.has(d) && !back(d))
        if (alone.length) setDropsOf(st.owner, [...dropsOf(st.owner), ...alone])
      }
      const q = useQuarry.getState()
      if (!q.landing.length) return
      const these = new Set(kept)
      const landing = q.landing.filter((d) => !these.has(d))
      if (landing.length === q.landing.length) return
      useQuarry.setState({ landing, version: q.version + 1 })
      // Seen to go only now, so heard now.
      if (there?.length) pickupSound()
    })
  }
  const t = performance.now()
  // A rare block among them (lib/sfxFiles.ts RARE_TIERS): its blast's tier sound in place of the pickup, once a blast
  // (blastTierSound), one sound for the pickup, never both, as mining one (store/useTerrain.ts mine). A stream's gap
  // never holds it back: a rare drop is never lost in the run of pickups round it.
  const tier = blastTierSound(taken, left)
  if (tier >= 0) { lastPickup = t; sfx.play(RARE_TIERS[tier].sound) }
  else if (!flying || t - lastPickup >= PICKUP_GAP_MS) { lastPickup = t; pickupSound() }
  // The evaporation timer stands: carrying drops never brings the soonest one sooner (prune sets it again).
  if (!left.length) clearTimeout(pruneTimer)
  return n
}

/**
 * A blast in a field: the blocks of `box` round `centre` taken as mining would from `from`, with the smash's shatter and
 * sound, and what mining would have carried floating where it was. `spends`: the charge's row, gone in the step that
 * stores it; `never`: told when storage took none of it for good. False where no change is on its way to storage.
 * `stored`: told once, when the first of it is stored (at once where nothing of it goes to storage), and never where none is.
 */
export function blastAt(s: TerrainSession, centre: [number, number, number], box: BlastBox, from: ArmedCharge['from'], spends?: StepRow, never?: () => void, stored?: () => void): boolean {
  // Counted as it is stored, so a charge that burns again (none of its blast stored) is counted once, when it is: the
  // blocks it took, for the identity whose layer it wrote, as a smash counts the blocks it cleared. A field with no
  // storage counts them at once, and a write that comes later counts nothing again.
  const { taken, going } = floatTaken(s, blastCells(centre, box), from, { spends, never, stored, counted: (n) => noteMining({ type: 'blast', blocks: n }, s.owner) })
  // The smash's shatter and sound, scaled to the whole box (store/useSmashFx.ts minRadius).
  const fx = useSmashFx.getState()
  const show = fx.start({ blocks: taken.map((t) => ({ at: t.at, id: t.id })), centre: blastMiddle(centre, box), struck: performance.now(), minRadius: (box.side + 1) / 2 })
  fx.resolve(show, 'match')
  blastSound(taken.length)
  try { navigator.vibrate?.([40, 30, 80]) } catch { /* no buzz here */ }
  const st = useQuarry.getState()
  useQuarry.setState({ tally: { ...st.tally, quarried: st.tally.quarried + taken.length } })
  return going
}

/**
 * Blocks taken as mining would from `from`, and what mining would have carried floating where each was: the charge's
 * drops, stored in the step that stores the holes. The blast above, and a placed block struck loose by the Hammer or
 * the Compiler (owner, 2026-12-26: "the block is supposed to go away and produce a floating block or material just like
 * the quarry charge produces"; looseAt below), are both this, so the drop looks, floats, comes to you and sounds the same.
 * `counted`: told how many blocks each step stored (at once, where nothing of it goes to storage); `stored`: told once,
 * when the first of it is (at once where nothing goes to storage), and never where none is; `spends`, `never`: as blastAt.
 */
function floatTaken(s: TerrainSession, cells: ReadonlyArray<readonly [number, number, number]>, from: ArmedCharge['from'], opts: { spends?: StepRow; never?: () => void; stored?: () => void; counted?: (n: number) => void } = {}): { taken: ReturnType<ReturnType<typeof useTerrain.getState>['blast']>; going: boolean } {
  // Its drops go into storage with its holes: worked out below, before storage asks for them.
  let rows: ReturnType<typeof dropRows> | undefined
  const atOnce = !s.db
  let told = false
  const tell = (): void => { if (!told) { told = true; opts.stored?.() } }
  const taken = useTerrain.getState().blast(cells, from, (meta, places) => {
    const done = rows?.(meta, places)
    if (atOnce) return done
    return () => { done?.(); opts.counted?.(places.length); tell() }
  }, opts.spends)
  // Natural ground counts toward the next Salvage recipe once picked up, whatever broke it loose (owner, 2026-12-25),
  // while there is one to come; the preview's granted Salvage counts for nothing, as with a smash (smashRun.ts).
  const counts = !salvageGranted() && salvageCounting(inventoryRecordFor(s.owner))
  const { drops: made, blocks } = blastDrops(taken.map((t) => ({ at: t.at, carry: t.carry, salvaged: counts && t.natural })), s.world.origin, s.plane, Date.now())
  if (s.db) rows = dropRows(s.owner, made, blocks)
  showDropsOf(s.owner)
  const st = useQuarry.getState()
  useQuarry.setState({ drops: [...st.drops, ...made], version: st.version + 1 })
  const going = !!alreadyTaken(taken)
  if (atOnce || !going) {
    if (taken.length) opts.counted?.(taken.length)
    tell()
  }
  schedulePrune()
  // Standing in the blast: what is round you now is collected at once.
  collectWhereYouAre(null)
  takeBackBlast(s, taken, made, blocks, opts.never)
  return { taken, going }
}

/**
 * A placed block or material struck loose by the Hammer or the Compiler (store/useTerrain.ts mine, at the blow): gone
 * from its cell, floating there as a Quarry Charge's drop does, carried when picked up, with the pickup's sound. How
 * many blocks it took (none where mining could not take it from `from`).
 */
export function looseAt(s: TerrainSession, cell: readonly [number, number, number], from: ArmedCharge['from']): number {
  return floatTaken(s, [cell], from).taken.length
}

/** Charges gone off whose blast is on its way to storage, by key (blastAt `stored`): still to be counted, as those burning are. */
const uncounted = new Map<string, string>()
/** How many more of an identity's charges are still to be counted going off: burning, or gone off and not stored yet. */
function stillToCount(owner: string): number {
  const keys = new Set(useQuarry.getState().charges.filter((c) => c.owner === owner).map((c) => c.key))
  for (const [key, whose] of uncounted) if (whose === owner) keys.add(key)
  return keys.size
}

export const useQuarry = create<QuarryState>((set, get) => ({
  charges: [],
  owner: '',
  drops: [],
  landing: [],
  version: 0,
  tally: { placed: 0, quarried: 0 },

  arm: (cell, price, kind = 'charge') => {
    const s = terrainSession
    if (!s) return false
    const o = s.world.origin
    const head = headNow()
    const charge: ArmedCharge = {
      id: ++nextId, kind, key: newKey(), owner: s.owner, plane: s.plane, x: o.x + BigInt(cell[0]), y: o.y + BigInt(cell[1]), z: o.z + BigInt(cell[2]),
      armedAt: performance.now(), armedWall: Date.now(), from: { x: head.x, y: head.y, z: head.z },
    }
    set({ charges: [...get().charges, charge], tally: { ...get().tally, placed: get().tally.placed + 1 } })
    // MINING (store/miningStats.ts; never during a tutorial run), for the identity that placed it.
    noteMining({ type: 'charge' }, s.owner)
    // Kept, so a reload or another tab finds it burning, and its blast happens exactly once (never published).
    // Its price goes in with it: never one without the other. One that cannot be kept burns in this page alone, and is paid.
    if (s.db && price) (s.apart ??= new Set()).add(price.delta)
    const paid = (kept: boolean): boolean => {
      if (price) { price.stored = true; s.apart?.delete(price.delta); untied(s.owner) }
      return kept
    }
    keeping.set(charge.key, s.db
      ? underWay(s, addCharge(s.db, s.owner, keptOf(charge), price && (() => { const bag = bagOf(s); return bag && bagFor(s, bag, undefined, price.delta) })).then(() => paid(true), () => paid(false)))
      : Promise.resolve(false))
    light(charge, FUSE_MS, FUSE_BEEPS)
    return true
  },

  detonate: async (id) => {
    const charge = get().charges.find((c) => c.id === id)
    const fuse = fuses.get(id)
    fuses.delete(id)
    if (fuse) clearTimeout(fuse.timer)
    if (!charge) return
    // Gone from here, for good: no later read of storage lights it again in this tab.
    const gone = (): void => { ended.add(charge.key); waiting.delete(id); set({ charges: get().charges.filter((c) => c.id !== id) }) }
    const mine = (s: TerrainSession | null): s is TerrainSession => !!s && s.owner === charge.owner && onScreen() === charge.owner && s.plane === charge.plane
    // A tab asleep or throttled past its fuse's end by more than KEPT_STALE_MS (by the wall clock): out with a word,
    // never a late blast (the same rule as a charge read back from storage).
    if (keptStale(charge.armedWall, Date.now())) { fuse?.stop(); goOut(charge); return }
    // The identity on screen at the fuse's end, the field's and the plane: all the charge's, or it fizzles (review of #952).
    if (!mine(terrainSession)) {
      fuse?.stop()
      gone()
      fizzle(charge)
      useTerrain.getState().say(FIZZLED)
      return
    }
    // Wherever you are now: the chunks it reaches are kept loaded while it burns (store/useTerrain.ts syncOnce). One
    // still loading puts the blast off until it is there; it never blasts empty space where blocks stand, and is never
    // deleted for it (owner, 2026-12-03: "It would simply disappear without blowing up").
    // Its offset from the field, worked out in bigint: too far to be a number exactly (a jump of trillions of
    // gibsons) and it fizzles, never blasting where an inexact offset would land it (another chunk's blocks).
    const centreIn = (s: TerrainSession): [number, number, number] | null => {
      const o = s.world.origin
      const x = exactOffset(charge.x, o.x), y = exactOffset(charge.y, o.y), z = exactOffset(charge.z, o.z)
      return x === null || y === null || z === null ? null : [x, y, z]
    }
    const box = boxOf(charge)
    const tooFar = (): void => { fuse?.stop(); gone(); fizzle(charge); useTerrain.getState().say(FIZZLED_FAR) }
    const first = centreIn(terrainSession)
    if (!first) { tooFar(); return }
    if (!blastReady(terrainSession, blastCells(first, box))) { putOff(charge); return }
    // Kept in storage: claimed first, so another tab holding it (one reloaded mid-fuse) leaves it to this one. Its row goes
    // in the step that stores the blast (chargeSpent): the page closed before that, it burns again when it opens.
    const kept = await (keeping.get(charge.key) ?? Promise.resolve(false))
    const held = terrainSession
    if (kept && held?.db && mine(held)) {
      let whose: Awaited<ReturnType<typeof claimCharge>>
      try { whose = await claimCharge(held.db, charge.owner, charge.key, THIS_TAB, Date.now()) } catch { putOff(charge); return }
      // Another tab is at it: asked again shortly, since that tab may go before its blast is stored.
      if (whose === 'theirs') { putOff(charge); return }
      // Another tab blasted it: gone here too, quietly (its blocks are that tab's to show).
      if (whose === 'gone') { keeping.delete(charge.key); gone(); return }
    }
    keeping.delete(charge.key)
    if (!get().charges.some((c) => c.id === id)) return
    gone()
    const s = terrainSession
    const out = (word: string): void => { if (kept) forget(charge.owner, charge.key); useTerrain.getState().say(word) }
    if (!mine(s)) { out(FIZZLED); return }
    const centre = centreIn(s)
    if (!centre) { out(FIZZLED_FAR); return }
    // Reach from where you stood when it was armed, as PLACE asked it then (DECK-0009 §6.2): not from where you are now.
    // One that changed no block has no step to go in: its row goes by itself.
    // A blast never stored (its field closed first) left the row: the charge burns again with the next field of its plane.
    const spends = kept ? chargeSpent(charge.owner, charge.key, THIS_TAB) : undefined
    // It went off, whatever it took (FEATS' DEMOLITION, store/useFeats.ts): heard by MINING's listeners, never counted
    // there. Once its blast is stored: one that burns again is counted when it goes off for good.
    // Back to burning where none of it was stored: counted as burning again once it is read back.
    uncounted.set(charge.key, s.owner)
    const wentOff = (): void => { uncounted.delete(charge.key); noteMining({ type: 'detonate', burning: stillToCount(s.owner) }, s.owner) }
    if (!blastAt(s, centre, box, charge.from, spends, () => { ended.delete(charge.key); uncounted.delete(charge.key) }, wentOff) && kept) forget(charge.owner, charge.key)
  },

  collect: (keys) => (keys.size ? take((d) => keys.has(d.key), false) : 0),

  addLoose: (owner, made) => {
    if (!made.length) return
    showDropsOf(owner)
    const st = get()
    set({ drops: [...st.drops, ...made], version: st.version + 1 })
    // Test drops (the preview WALL's) are never kept on the device; a strike's are kept with its holes.
    keepDrops(owner, made.filter((d) => !d.test && !rowOf.has(d)))
    schedulePrune()
    collectWhereYouAre(null)
  },

  collectDrops: (drops, flying = false) => {
    if (!drops.length) return 0
    if (drops.length === 1) { const one = drops[0]; return take((d) => d === one, flying) }
    const these = new Set(drops)
    return take((d) => these.has(d), flying)
  },

  prune: (now = Date.now()) => {
    const st = get()
    const left = st.drops.filter((d) => d.expires > now)
    if (left.length !== st.drops.length) {
      for (const d of st.drops) if (d.expires <= now) faded.add(d)
      set({ drops: left, version: st.version + 1 })
      forgetDrops(st.owner, st.drops.filter((d) => d.expires <= now))
    }
    schedulePrune()
  },
}))

/** The walk's last cell (cs offsets in that field), so a step collects all it passed through. */
let lastFeet: { field: TerrainSession | null; at: [number, number, number] | null } = { field: null, at: null }

/** Collect what the body passes through, from where it was to where it is (`prev`: null to count only where it stands). */
function collectWhereYouAre(prev: readonly [number, number, number] | null): void {
  const s = terrainSession
  if (!s || s.plane !== useCyberspace.getState().plane) return
  const feet = offsetOf(s, headNow())
  const st = useQuarry.getState()
  if (!st.drops.length || st.owner !== s.owner) return
  const o = s.world.origin
  const keys = new Set<string>()
  for (const c of stepCells(prev, feet)) for (const b of bodyAt(c)) keys.add(cellKey(o.x + BigInt(b[0]), o.y + BigInt(b[1]), o.z + BigInt(b[2]), s.plane))
  st.collect(keys)
}

// Every step, in any mode: what the body passes through is collected.
useCyberspace.subscribe((c, prev) => {
  if (c.cursor === prev.cursor && c.position === prev.position && c.walking === prev.walking) return
  const s = terrainSession
  if (!s) { lastFeet = { field: null, at: null }; return }
  const feet = offsetOf(s, headNow())
  const from = lastFeet.field === s ? lastFeet.at : null
  lastFeet = { field: s, at: feet }
  if (useQuarry.getState().drops.length) collectWhereYouAre(from)
})

// Each field, once what it kept is read: its identity's drops, with the time they have left.
quarryHooks.fieldReady.push((s) => {
  const owner = s.owner
  showDropsOf(owner)
  const mine = useQuarry.getState().drops
  // Those on their way in another field: none is carried there any more, so the read finds them.
  if (useQuarry.getState().landing.length) useQuarry.setState({ landing: [], version: useQuarry.getState().version + 1 })
  const db = s.db
  if (!db) return
  // First, in a transaction before the read's: what a smash was bringing back when its page closed.
  floatLeftReturns(s, db, false)
  void readDrops(db, owner).then((raw) => {
    if (terrainSession !== s || useQuarry.getState().owner !== owner) return
    const now = Date.now()
    // Never one collected on this page, even if the read began before it was (review of #952).
    const gone = collected.get(owner)
    if (gone) for (const [k, expires] of gone) if (expires <= now) gone.delete(k)
    const read = tidyDrops(raw, now)
    const kept = gone ? read.filter((d) => !gone.has(dropId(d))) : read
    noteStored(kept)
    // Drops made on this page before the read landed stay with what was kept, and those storage never had.
    const before = new Set(mine)
    const found = new Set(kept.map(dropId))
    const fresh = useQuarry.getState().drops.filter((d) => (!before.has(d) || !stored.has(d)) && !found.has(dropId(d)))
    const drops = [...kept, ...fresh]
    useQuarry.setState({ drops, version: useQuarry.getState().version + 1 })
    // Left while storage had not opened: kept from now on.
    keepDrops(owner, fresh.filter(rowless))
    // What is stored follows: every row the tidy lets go (evaporated, malformed, or collected while the read was under
    // way) is deleted, so nothing lingers in storage past its ten minutes; what floats, here or in another tab, stays.
    void letGoDrops(db, owner, (row) => { const [d] = tidyDrops([row], now); return !d || !!gone?.has(dropId(d)) }).catch(() => { /* tidied again next time */ })
    schedulePrune()
    collectWhereYouAre(null)
  }, () => { /* none kept, or none readable: none */ })
  // The charges this identity left burning (a reload mid-fuse, another tab): lit again with the time they had left.
  void readCharges(db, owner).then((raw) => restoreCharges(s, raw), () => { /* none kept, or none readable: none */ })
})

/**
 * Charges read back from storage for a field: those of its plane not already burning here are lit again with the time
 * they had left (the countdown and beeps from there), and tried RESTORE_GRACE_MS after their fuse's end, so the tab
 * that armed them, if still open, goes first. A fuse just over blasts at once; one over by more than KEPT_STALE_MS
 * goes out with a word instead (lib/terrain/quarry.ts keptStale). Another plane's wait in storage for a
 * field of theirs. Either way each blasts once (detonate takes its row first).
 */
function restoreCharges(s: TerrainSession, raw: unknown): void {
  if (terrainSession !== s || onScreen() !== s.owner) return
  const now = Date.now()
  const t = performance.now()
  const st = useQuarry.getState()
  const have = new Set(st.charges.map((c) => c.key))
  const add: ArmedCharge[] = []
  for (const k of tidyKeptCharges(raw, now)) {
    // Burning here already, or ended here while this read was under way (no countdown for a charge already gone).
    if (have.has(k.key) || ended.has(k.key) || k.plane !== s.plane) continue
    // Ended too long ago (owner's call, 2026-12-03): out with a word instead of a surprise blast, and never published.
    // Its row taken, so it goes out once, in whichever tab reads it first.
    if (keptStale(k.armedWall, now)) { goStale(s, k.key); continue }
    const since = Math.max(0, now - k.armedWall)
    add.push({
      id: ++nextId, kind: k.kind ?? 'charge', key: k.key, owner: s.owner, plane: k.plane, x: BigInt(k.x), y: BigInt(k.y), z: BigInt(k.z),
      armedAt: t - since, armedWall: k.armedWall, from: { x: BigInt(k.from.x), y: BigInt(k.from.y), z: BigInt(k.from.z) },
      restored: true,
    })
  }
  if (!add.length) return
  useQuarry.setState({ charges: [...useQuarry.getState().charges, ...add] })
  for (const c of add) {
    keeping.set(c.key, Promise.resolve(true))
    const since = now - c.armedWall
    light(c, Math.max(0, FUSE_MS - since) + RESTORE_GRACE_MS, FUSE_BEEPS.filter((b) => b >= since).map((b) => b - since))
  }
  // Their chunks loaded, wherever you are.
  void syncTerrain()
}

/**
 * A charge burning here gone stale (lib/terrain/quarry.ts keptStale: the tab slept or was throttled past its fuse's
 * end): gone at once with a word, its beeps stopped and its row taken (whichever tab armed it), and never blasted.
 */
function goOut(c: ArmedCharge): void {
  const fuse = fuses.get(c.id)
  fuses.delete(c.id)
  waiting.delete(c.id)
  if (fuse) { clearTimeout(fuse.timer); fuse.stop() }
  useQuarry.setState({ charges: useQuarry.getState().charges.filter((x) => x.id !== c.id) })
  forget(c.owner, c.key)
  ended.add(c.key)
  useTerrain.getState().say(FIZZLED_STALE)
}

/** Every charge burning here checked against the wall clock: one past its fuse's end by more than KEPT_STALE_MS goes out (goOut). */
export function sweepStaleCharges(now = Date.now()): void {
  for (const c of useQuarry.getState().charges) if (keptStale(c.armedWall, now)) goOut(c)
}

// A tab coming back from sleep or the background: its stale charges go out at once, before any late fuse fires.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sweepStaleCharges() })

/** A stale kept charge (lib/terrain/quarry.ts keptStale) let go: its row taken, and a word if this tab took it. */
function goStale(s: TerrainSession, key: string): void {
  ended.add(key)
  if (!s.db) return
  void takeCharge(s.db, s.owner, key).then((took) => { if (took && terrainSession === s) useTerrain.getState().say(FIZZLED_STALE) }, () => { /* tried again next load */ })
}

// Another identity on screen: its own drops float there, and those of the one before wait for it.
useCyberspace.subscribe((c, prev) => { if (c.identity.pubkey !== prev.identity.pubkey) showDropsOf(onScreen()) })
/** The holes of an identity not on screen are stored, by storage that opened late: what floats for it is too, or a page closed before it is back would lose it. */
quarryHooks.leftDrops = (owner) => {
  const now = Date.now(), made = dropsOf(owner).filter((d) => !d.test && rowless(d) && d.expires > now)
  return { drops: made, stored: () => noteStored(made) }
}

// A switch of identity during a fuse fizzles it at once, its beeps with it (review of #952): it never clears another identity's layer.
useCyberspace.subscribe((c, prev) => {
  if (c.identity.pubkey === prev.identity.pubkey) return
  const me = c.identity.pubkey || 'local'
  const gone = useQuarry.getState().charges.filter((ch) => ch.owner !== me)
  if (!gone.length) return
  for (const ch of gone) fizzle(ch)
  useQuarry.setState({ charges: useQuarry.getState().charges.filter((ch) => ch.owner === me) })
  useTerrain.getState().say(FIZZLED)
})

quarryHooks.arm = (cell, price, kind) => useQuarry.getState().arm(cell, price, kind)
quarryHooks.loose = looseAt
quarryHooks.burning = () => {
  const me = onScreen()
  const out: Array<Spot & { box: BlastBox }> = []
  for (const c of useQuarry.getState().charges) if (c.owner === me) out.push({ x: c.x, y: c.y, z: c.z, plane: c.plane, box: boxOf(c) })
  return out
}
quarryHooks.chargeAt = (cell) => {
  const s = terrainSession
  if (!s) return false
  const o = s.world.origin
  const x = o.x + BigInt(cell[0]), y = o.y + BigInt(cell[1]), z = o.z + BigInt(cell[2])
  return useQuarry.getState().charges.some((c) => c.x === x && c.y === y && c.z === z && c.plane === s.plane)
}

/** Whether a fuse is burning (the frame driver draws every frame while one does). */
export const fuseBurning = (): boolean => useQuarry.getState().charges.length > 0

// Development only: the charges and drops, for browser probes (never in a production build).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __quarry?: unknown }).__quarry = { state: () => useQuarry.getState(), terrain: () => useTerrain.getState() }
}
