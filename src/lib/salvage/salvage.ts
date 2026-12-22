/**
 * salvage.ts - Salvage I, II and III (owner, approved 2026-12-21): an upgrade fitted to the Compiler or the Swarm Pod.
 * When the tool blasts, a share of the blocks it takes comes back as pickups: 25%, 50% and 75%. The Swarm Pod has
 * Salvage I out of the box. Each tier is its own recipe with its own Gibsonite (recipes.ts SALVAGE_*_RECIPE) and goes
 * on in order. The recipes come one at a time: I when you make the Compiler, II once 256 salvaged blocks were picked
 * up, III once that happened in 16 different rooms.
 *
 * HOW IT IS KEPT. In the synced inventory record (lib/inventoryRecord.ts), only in shapes a client from before Salvage
 * already merges and carries through, so an old one writing in between loses nothing:
 *
 * - Every Salvage made is a tool of its own, `salvage_<tier>_<10 hex of its prize>`, with its date. Tools are
 *   grow-only, so a prize taken twice (two tabs) is one Salvage, and two prizes are two whatever the merge order.
 * - Every fitting is a tool too, `salvage_fit_<tier>_<compiler|pod>`, with its date, the earliest kept.
 * - What is on which tool is never stored: it is worked out from those two (salvageState), so no merge can lose a tier
 *   or make one. Two devices that put the one Salvage II on different tools before either synced: the earlier fitting
 *   stands (a tie: the Compiler), and the other takes the next Salvage II made. A Salvage III whose tool lost its II is
 *   back in the bag. A fitting counts from when it could first hold (the tier under it on, one made for it), so another
 *   Salvage made later never takes one off the tool it is on.
 * - What counts toward the next recipe is in the picking device's own numbers (`a`), which only that device raises:
 *   the cells as hashes, CELLS_PER_ITEM to an item (`sc<device>_<n>`), and the rooms, one item each (`sr<hash>`).
 *   A cell counts once ever, on any device, so a block put back in its hole and blasted again counts for nothing.
 *   Nothing is added once CELLS_NEEDED and ROOMS_NEEDED are reached.
 *
 * Pure: nothing here reads a store.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

export type SalvageTier = 1 | 2 | 3
export type SalvageTool = 'compiler' | 'pod'
export const SALVAGE_TIERS: readonly SalvageTier[] = [1, 2, 3]
export const SALVAGE_TOOLS: readonly SalvageTool[] = ['compiler', 'pod']
/** The share of what a blast takes that comes back, by tier (0: none fitted). For the pod, the chance a missile brings one block back. */
export const SALVAGE_SHARES: readonly [number, number, number, number] = [0, 0.25, 0.5, 0.75]
/** The tier a tool has before anything is fitted: the Swarm Pod's Salvage I is its own. */
export const BUILT_IN: Readonly<Record<SalvageTool, 0 | 1>> = { compiler: 0, pod: 1 }
/** Salvaged blocks picked up before Salvage II's recipe comes. */
export const CELLS_NEEDED = 256
/** Different rooms salvaged in before Salvage III's recipe comes. */
export const ROOMS_NEEDED = 16

const ROMAN = ['', 'I', 'II', 'III'] as const
/** "Salvage II". */
export const salvageName = (tier: number): string => `Salvage ${ROMAN[tier] ?? tier}`
export const isSalvageTier = (v: unknown): v is SalvageTier => v === 1 || v === 2 || v === 3

// -- what was made and what is on what --------------------------------------------

const MADE = /^salvage_([123])_[0-9a-f]{10}$/
const FIT = /^salvage_fit_([123])_(compiler|pod)$/
/** A tool name of Salvage's: one made, or one fitted. */
export const isSalvageName = (k: string): boolean => MADE.test(k) || FIT.test(k)

const hashHex = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)))
/** The Salvage a taken prize makes: the same prize always the same name. */
export const madeName = (tier: SalvageTier, prize: string): string => `salvage_${tier}_${hashHex(prize).slice(0, 10)}`
export const fitName = (tier: SalvageTier, tool: SalvageTool): string => `salvage_fit_${tier}_${tool}`

/** The Salvage names of a record's tools, or undefined with none. */
export function salvageOf(tools: Readonly<Record<string, number>> | undefined): Record<string, number> | undefined {
  let out: Record<string, number> | undefined
  for (const [k, t] of Object.entries(tools ?? {})) if (isSalvageName(k) && Number.isInteger(t) && t > 0) (out ??= {})[k] = t
  return out
}

export interface SalvageState {
  /** The tier on each tool, its own built-in one included. */
  tier: Record<SalvageTool, 0 | 1 | 2 | 3>
  /** Made and on no tool, by tier. */
  unused: Record<SalvageTier, number>
  /** Any ever made. */
  any: boolean
}

/**
 * What is on which tool, from the names alone: tier by tier, a tool with the tier before may take this one, the
 * earliest fittings first, never more than were made. A fitting is as old as the latest of its own date, the tier
 * under it on that tool and the Salvage it takes: one that waited for a Salvage made later never goes before one that
 * was on by then (review of #1413).
 */
export function salvageState(names: Readonly<Record<string, number>> | undefined): SalvageState {
  const made: Record<SalvageTier, number[]> = { 1: [], 2: [], 3: [] }
  const fits: Record<SalvageTier, Array<{ tool: SalvageTool; at: number }>> = { 1: [], 2: [], 3: [] }
  for (const [k, at] of Object.entries(names ?? {})) {
    const m = MADE.exec(k)
    if (m) { made[Number(m[1]) as SalvageTier].push(at); continue }
    const f = FIT.exec(k)
    if (f) fits[Number(f[1]) as SalvageTier].push({ tool: f[2] as SalvageTool, at })
  }
  const tier: SalvageState['tier'] = { ...BUILT_IN }
  const unused: SalvageState['unused'] = { 1: 0, 2: 0, 3: 0 }
  /** Since when each tool has its tier. */
  const since: Record<SalvageTool, number> = { compiler: 0, pod: 0 }
  for (const t of SALVAGE_TIERS) {
    made[t].sort((x, y) => x - y)
    const on = fits[t].filter((f) => tier[f.tool] === t - 1).map((f) => ({ tool: f.tool, at: Math.max(f.at, since[f.tool]) }))
      .sort((x, y) => x.at - y.at || (x.tool < y.tool ? -1 : 1)).slice(0, made[t].length)
    on.forEach((f, i) => { tier[f.tool] = t; since[f.tool] = Math.max(f.at, made[t][i]) })
    unused[t] = made[t].length - on.length
  }
  return { tier, unused, any: made[1].length + made[2].length + made[3].length > 0 }
}

/** The tier that can go on `tool` now: the next one up, when one is made and on nothing; or null. */
export function nextFit(s: SalvageState, tool: SalvageTool): SalvageTier | null {
  const t = s.tier[tool] + 1
  return isSalvageTier(t) && s.unused[t] > 0 ? t : null
}

// -- what comes back ----------------------------------------------------------------

/**
 * Which of `n` blocks come back at `share`: that many of them picked at random, a part of a block rolled for, so 5
 * blocks at 25% give one, or two one time in four. Never more than `n`; their places in the list, in order.
 */
export function salvagePick(n: number, share: number, rand: () => number = Math.random): number[] {
  if (!(n > 0) || !(share > 0)) return []
  const exact = n * Math.min(1, share)
  let k = Math.floor(exact)
  if (rand() < exact - k) k++
  const at = Array.from({ length: n }, (_, i) => i)
  for (let i = 0; i < k; i++) {
    const j = i + Math.min(n - i - 1, Math.floor(rand() * (n - i)))
    ;[at[i], at[j]] = [at[j], at[i]]
  }
  return at.slice(0, k).sort((a, b) => a - b)
}

// -- what counts toward the next recipe ----------------------------------------------

/** A salvaged block's cell in cyberspace, decimal strings (lib/terrain/quarry.ts Drop has them). */
export interface SalvagedAt { x: string; y: string; z: string; plane: number }

/** A cell's hash is this many bits, never 0; CELLS_PER_ITEM of them fit one safe whole number. */
const CELL_BITS = 17
const CELL_BASE = 2 ** CELL_BITS
const CELLS_PER_ITEM = 3
/** A room is a cube of 2^12 gibsons (lib/aurora/auroraEntry.ts AURORA_HEIGHT); its other plane is the same room. */
const ROOM_BITS = 12n
const CELL_ITEM = /^sc([0-9a-f]{6})_([0-9a-z]{1,3})$/
const ROOM_ITEM = /^sr[0-9a-f]{8}$/
/** Whether an item of the record is one of Salvage's counters, never a thing carried. */
export const isSalvageCounter = (k: string): boolean => CELL_ITEM.test(k) || ROOM_ITEM.test(k)

const cellMark = (me: string, c: SalvagedAt): number => 1 + (parseInt(hashHex(`${me}|cell|${c.x},${c.y},${c.z},${c.plane}`).slice(0, 8), 16) % (CELL_BASE - 1))
const roomOf = (c: SalvagedAt): string => `${BigInt(c.x) >> ROOM_BITS},${BigInt(c.y) >> ROOM_BITS},${BigInt(c.z) >> ROOM_BITS}`
const roomItem = (me: string, room: string): string => `sr${hashHex(`${me}|room|${room}`).slice(0, 8)}`

/** The hashes one item holds, lowest first; a part that is 0 holds none (what a folded device had not written: inventorySync.ts mergeIn). */
function marksOf(n: number): number[] {
  const out: number[] = []
  for (let v = n; v > 0; v = Math.floor(v / CELL_BASE)) if (v % CELL_BASE) out.push(v % CELL_BASE)
  return out
}

/** What every device and every fold of a record added (its `a` maps). */
interface Adds { devices: Readonly<Record<string, { a: Readonly<Record<string, number>> }>>; retired?: Readonly<Record<string, { a: Readonly<Record<string, number>> }>> }

/** Every cell and room counted so far, on any device. */
export function salvagedSets(r: Adds): { cells: Set<number>; rooms: Set<string> } {
  const cells = new Set<number>(), rooms = new Set<string>()
  for (const { a } of [...Object.values(r.devices), ...Object.values(r.retired ?? {})]) for (const k in a) {
    if (k.charCodeAt(0) !== 115) continue
    if (ROOM_ITEM.test(k)) rooms.add(k)
    else if (CELL_ITEM.test(k)) for (const m of marksOf(a[k])) cells.add(m)
  }
  return { cells, rooms }
}

/** Whether anything is still counted: all there is to ask for is reached at CELLS_NEEDED and ROOMS_NEEDED. */
export const salvageCounting = (r: Adds): boolean => { const p = salvageProgress(r); return p.cells < CELLS_NEEDED || p.rooms < ROOMS_NEEDED }

const progress = new WeakMap<Adds, { cells: number; rooms: number }>()
/** How far along the next recipes are: blocks and rooms counted, each no further than what is asked. */
export function salvageProgress(r: Adds): { cells: number; rooms: number } {
  let p = progress.get(r)
  if (!p) {
    const s = salvagedSets(r)
    p = { cells: Math.min(CELLS_NEEDED, s.cells.size), rooms: Math.min(ROOMS_NEEDED, s.rooms.size) }
    progress.set(r, p)
  }
  return p
}

/**
 * What device `id` adds to its own numbers for the salvaged blocks `picked` up by `me`: the cells and rooms not counted
 * yet, none past what is asked. A cell goes in the next free part of this device's last item, above the parts there,
 * so an item only ever grows and the larger of two copies is the fuller one.
 */
export function salvageAdds(r: Adds, id: string, me: string, picked: readonly SalvagedAt[]): Record<string, number> {
  const add: Record<string, number> = {}
  if (!picked.length) return add
  if (!salvageCounting(r)) return add
  const { cells, rooms } = salvagedSets(r)
  const mine = r.devices[id]?.a ?? {}
  const name = (n: number): string => `sc${id.slice(0, 6)}_${n.toString(36)}`
  let n = 0
  while (mine[name(n + 1)] !== undefined) n++
  let held = mine[name(n)] ?? 0
  // A big smash is thousands of cells of one room: each room's hash is worked out once.
  const roomsSeen = new Set<string>()
  for (const c of picked) {
    if (rooms.size < ROOMS_NEEDED) {
      const at = roomOf(c)
      if (!roomsSeen.has(at)) {
        roomsSeen.add(at)
        const room = roomItem(me, at)
        if (!rooms.has(room)) { rooms.add(room); add[room] = 1 }
      }
    } else if (cells.size >= CELLS_NEEDED) break
    if (cells.size >= CELLS_NEEDED) continue
    const mark = cellMark(me, c)
    if (cells.has(mark)) continue
    cells.add(mark)
    let part = 0
    while (part < CELLS_PER_ITEM && held >= CELL_BASE ** part) part++
    if (part === CELLS_PER_ITEM) { n++; held = 0; part = 0 }
    const more = mark * CELL_BASE ** part
    held += more
    add[name(n)] = (add[name(n)] ?? 0) + more
  }
  return add
}
