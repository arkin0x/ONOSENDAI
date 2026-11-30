/**
 * useQuarry.ts - the Quarry Charge in play (DECK-0010 §8.6; owner,
 * 2026-11-27; lib/terrain/quarry.ts has the rules):
 *
 * - ARMED. PLACE with the charges chosen arms one in the cell PLACE names
 *   (store/useTerrain.ts place, through quarryHooks), on a face or in the air
 *   at the ghost, and takes one from the count. It burns FUSE_MS, blinking
 *   and beeping faster (scene/QuarryFx.tsx draws it and the countdown).
 * - THE BLAST. Then its box is cleared as mining would (useTerrain blast:
 *   your own layer, reach and chunks respected, published like mining), with
 *   the smash's shatter and sound, scaled up. A charge whose identity or
 *   plane is no longer on screen fizzles: it never clears another
 *   identity's layer.
 * - DROPS. Every block the blast took that mining would have carried floats
 *   in its own cell as a small copy of itself for ten minutes, then
 *   evaporates. Walking into its cell (the walk's gibson and the cell over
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
import { fieldLoaded, headNow, offsetOf, terrainSession, useTerrain, type TerrainSession } from './useTerrain'
import { quarryHooks } from './quarryHooks'
import { useCyberspace } from './useCyberspace'
import { useSmashFx } from './useSmashFx'
import { carriedInto, readDrops, writeDrops, writeInventoryAndDrops } from '../lib/terrain/terrainDb'
import { BLAST_HALF, FUSE_BEEPS, FUSE_MS, bodyAt, blastCells, cellKey, makeDrop, stepCells, tidyDrops, type Drop } from '../lib/terrain/quarry'
import { blastSound, fuseBeeps, pickupSound } from '../lib/blueprint/smashSound'
import { noteMining } from './miningStats'
import { noteInventory } from './inventorySync'

/** One charge burning: where it stands in cyberspace, whose it is, and when it was placed. */
export interface ArmedCharge {
  id: number
  owner: string
  plane: number
  x: bigint
  y: bigint
  z: bigint
  /** performance.now() when it was placed. */
  armedAt: number
}

/** The words when a charge's identity or place is gone by its blast. */
export const FIZZLED = 'The charge fizzled: you changed identity or place.'

export interface QuarryState {
  charges: ArmedCharge[]
  /** Whose drops these are (the identity on screen when they were read or made). */
  owner: string
  drops: Drop[]
  /** Bumped whenever the drops change, so the scene builds its instances again (and only then). */
  version: number
  /** Charges placed and blocks quarried on this page. */
  tally: { placed: number; quarried: number }
  /** Arm a charge in a cell of the field (cs offsets). True when it was armed. */
  arm: (cell: readonly [number, number, number]) => boolean
  /** The blast of a charge, by id (its fuse calls it). */
  detonate: (id: number) => void
  /** Collect the drops in these cells (cyberspace cells, `x,y,z,plane` keys): carried, and gone. Returns how many. */
  collect: (keys: ReadonlySet<string>) => number
  /**
   * Collect these drops themselves (store/quarryHoming.ts, as each arrives): carried, and gone. Only those still among
   * the drops count, so a drop already taken by the walk is never carried twice. `flying`: one pickup sound at most every
   * PICKUP_GAP_MS, for a stream. Returns how many. Each call writes the inventory and the drops left in one transaction,
   * never one without the other: mining saves the inventory on its own, so a later write of the drops could leave a
   * crash with a drop both carried and kept. So a stream is batched by its caller (store/quarryHoming.ts BATCH_MS),
   * holding the drops back from memory and storage alike, never by changing memory now and writing later.
   */
  collectDrops: (drops: readonly Drop[], flying?: boolean) => number
  /** Evaporate the drops past their time. */
  prune: (now?: number) => void
}

let nextId = 0
/** Each burning charge's fuse and beeps. */
const fuses = new Map<number, { timer: ReturnType<typeof setTimeout>; stop: () => void }>()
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

/** A charge's fuse out early: its beeps stop at once, it is gone, and it clears nothing. */
function fizzle(id: number): void {
  const fuse = fuses.get(id)
  fuses.delete(id)
  if (fuse) { clearTimeout(fuse.timer); fuse.stop() }
}

/** Keep the drops: one row per identity (never published). A failed write keeps them in memory for this page. */
function persist(owner: string, drops: readonly Drop[]): void {
  const db = terrainSession?.owner === owner ? terrainSession.db : null
  if (!db) return
  void writeDrops(db, owner, drops).catch(() => { /* kept in memory */ })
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
 * Carry the drops `match` picks, and let them go, in one step: whatever asks
 * second finds them gone, so each is carried once. Nothing until the field's
 * saved inventory is read: the read would overwrite what was carried, and the
 * drop would stay gone (review of #960).
 */
function take(match: (d: Drop) => boolean, flying: boolean): number {
  const st = useQuarry.getState()
  const s = terrainSession
  if (!st.drops.length || !s || s.owner !== st.owner || !fieldLoaded(s)) return 0
  const now = Date.now()
  const got = new Map<number, number>()
  const left: Drop[] = []
  const taken: Drop[] = []
  for (const d of st.drops) {
    if (d.expires > now && match(d)) { got.set(d.id, (got.get(d.id) ?? 0) + 1); taken.push(d) }
    else left.push(d)
  }
  if (!got.size) return 0
  let n = 0
  const before = useTerrain.getState().inventory
  let inv = before
  for (const [id, count] of got) { inv = carriedInto(inv, id, count); n += count }
  // Recorded for sync as every carry is (store/inventorySync.ts): the counts back as the totals across your devices.
  inv = noteInventory(s.owner, before, inv)
  const gone = collected.get(st.owner) ?? new Map<string, number>()
  for (const d of taken) gone.set(dropId(d), d.expires)
  collected.set(st.owner, gone)
  useTerrain.setState({ inventory: inv })
  useQuarry.setState({ drops: left, version: st.version + 1 })
  // Carried and gone in one transaction (terrainDb.ts writeInventoryAndDrops), so a crash never leaves a drop both. A
  // stream of flying drops is carried a frame's arrivals at a time, so it writes at most once a frame.
  if (s.db) void writeInventoryAndDrops(s.db, st.owner, inv, left).catch(() => { /* kept in memory */ })
  const t = performance.now()
  if (!flying || t - lastPickup >= PICKUP_GAP_MS) { lastPickup = t; pickupSound() }
  schedulePrune()
  return n
}

export const useQuarry = create<QuarryState>((set, get) => ({
  charges: [],
  owner: '',
  drops: [],
  version: 0,
  tally: { placed: 0, quarried: 0 },

  arm: (cell) => {
    const s = terrainSession
    if (!s) return false
    const o = s.world.origin
    const charge: ArmedCharge = { id: ++nextId, owner: s.owner, plane: s.plane, x: o.x + BigInt(cell[0]), y: o.y + BigInt(cell[1]), z: o.z + BigInt(cell[2]), armedAt: performance.now() }
    set({ charges: [...get().charges, charge], tally: { ...get().tally, placed: get().tally.placed + 1 } })
    // MINING (store/miningStats.ts; never during a tutorial run), for the identity that placed it.
    noteMining({ type: 'charge' }, s.owner)
    fuses.set(charge.id, { timer: setTimeout(() => get().detonate(charge.id), FUSE_MS), stop: fuseBeeps(FUSE_BEEPS) })
    return true
  },

  detonate: (id) => {
    const charge = get().charges.find((c) => c.id === id)
    const fuse = fuses.get(id)
    fuses.delete(id)
    if (fuse) clearTimeout(fuse.timer)
    if (!charge) return
    set({ charges: get().charges.filter((c) => c.id !== id) })
    const s = terrainSession
    // The identity on screen at the fuse's end, the field's and the plane: all the charge's, or it fizzles (review of #952).
    if (!s || s.owner !== charge.owner || onScreen() !== charge.owner || s.plane !== charge.plane) {
      fuse?.stop()
      useTerrain.getState().say(FIZZLED)
      return
    }
    const o = s.world.origin
    const centre: [number, number, number] = [Number(charge.x - o.x), Number(charge.y - o.y), Number(charge.z - o.z)]
    const taken = useTerrain.getState().blast(blastCells(centre))
    // The smash's shatter and sound, scaled to the whole box (store/useSmashFx.ts minRadius).
    const fx = useSmashFx.getState()
    const show = fx.start({ blocks: taken.map((t) => ({ at: t.at, id: t.id })), centre: [centre[0] + 0.5, centre[1] + 0.5, centre[2] + 0.5], struck: performance.now(), minRadius: BLAST_HALF + 1 })
    fx.resolve(show, 'match')
    blastSound(taken.length)
    try { navigator.vibrate?.([40, 30, 80]) } catch { /* no buzz here */ }
    // What mining would have carried floats where it was, for the walk to collect.
    const now = Date.now()
    const made: Drop[] = []
    for (const t of taken) if (t.carry > 0) made.push(makeDrop(o.x + BigInt(t.at[0]), o.y + BigInt(t.at[1]), o.z + BigInt(t.at[2]), s.plane, t.carry, now))
    const st = get()
    const drops = st.owner === s.owner ? [...st.drops, ...made] : made
    set({ owner: s.owner, drops, version: st.version + 1, tally: { ...st.tally, quarried: st.tally.quarried + taken.length } })
    // As a smash counts the blocks it cleared: the blocks this blast took, for the identity whose layer it wrote.
    if (taken.length) noteMining({ type: 'blast', blocks: taken.length }, s.owner)
    persist(s.owner, drops)
    schedulePrune()
    // Standing in the blast: what is round you now is collected at once.
    collectWhereYouAre(null)
  },

  collect: (keys) => (keys.size ? take((d) => keys.has(d.key), false) : 0),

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
      set({ drops: left, version: st.version + 1 })
      persist(st.owner, left)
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
  const mine = useQuarry.getState().owner === owner ? useQuarry.getState().drops : []
  if (useQuarry.getState().owner !== owner) useQuarry.setState({ owner, drops: [], version: useQuarry.getState().version + 1 })
  if (!s.db) return
  void readDrops(s.db, owner).then((raw) => {
    if (terrainSession !== s || useQuarry.getState().owner !== owner) return
    const now = Date.now()
    // Never one collected on this page, even if the read began before it was (review of #952).
    const gone = collected.get(owner)
    if (gone) for (const [k, expires] of gone) if (expires <= now) gone.delete(k)
    const read = tidyDrops(raw, now)
    const kept = gone ? read.filter((d) => !gone.has(dropId(d))) : read
    // Drops made on this page before the read landed stay with what was kept.
    const fresh = useQuarry.getState().drops.filter((d) => !mine.includes(d))
    const drops = [...kept, ...fresh]
    useQuarry.setState({ drops, version: useQuarry.getState().version + 1 })
    // What is stored follows: a collected drop the read still held is written away.
    if (kept.length !== read.length || fresh.length) persist(owner, drops)
    schedulePrune()
    collectWhereYouAre(null)
  }, () => { /* none kept, or none readable: none */ })
})

// A switch of identity during a fuse fizzles it at once, its beeps with it (review of #952): it never clears another identity's layer.
useCyberspace.subscribe((c, prev) => {
  if (c.identity.pubkey === prev.identity.pubkey) return
  const me = c.identity.pubkey || 'local'
  const gone = useQuarry.getState().charges.filter((ch) => ch.owner !== me)
  if (!gone.length) return
  for (const ch of gone) fizzle(ch.id)
  useQuarry.setState({ charges: useQuarry.getState().charges.filter((ch) => ch.owner === me) })
  useTerrain.getState().say(FIZZLED)
})

quarryHooks.arm = (cell) => useQuarry.getState().arm(cell)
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
