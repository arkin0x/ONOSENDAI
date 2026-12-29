/**
 * useSeatUtility.ts - what a ship's seat adds when its kind has a UTILITY (owner, 2026-12-28, RULED: "sounds perfect";
 * lib/ships/shipDef.ts ShipKind utility, the Brawler's first). In PLACE's slot UTILITY splits where it stands as WEAPON
 * does (lib/ships/splitMenu.ts, the same rule), into:
 *   GATHER        held, the tractor beam (lib/ships/gatherBeam.ts): drops in its forward cone fly in and are carried
 *                 through the drops' one pickup path (store/quarryHoming.ts, useQuarry collectDrops). Not while the
 *                 walk is too far ahead of the chain.
 *   ULTRASURVEY   held its 10 s, then the 3 x 3 x 3 chunks round the ship are surveyed through SURVEY's own path
 *                 (useTerrain survey), QUEUED one at a time, none while the walk is too far ahead of the chain
 *                 (lib/ships/ultrasurvey.ts). Already surveyed chunks are skipped.
 * And the WORK PAD toggle, shown only while landed (lib/ships/workPad.ts): a hologram floor, solid to WALK, this
 * device's alone. Keys in the seat: Q held GATHER, G held ULTRASURVEY, E the WORK PAD.
 *
 * THE WAY OUT (lib/ships/ultrasurvey.ts escapeThrough): sealed in with no side the gatling can loosen, the ship flies
 * through the field's blocks until it is free.
 *
 * Nothing here is kept or synced: the menu, the beam, the queue and the pad are the screen's, gone on a reload. The
 * surveys themselves are SURVEY's, kept and shared as every survey is.
 */

import { create } from 'zustand'
import type { UtilityHold } from '../lib/ships/shipDef'
import { tapFolds } from '../lib/ships/splitMenu'
import { cosHalfOf, gatherBeam } from '../lib/ships/gatherBeam'
import { escapeState, escapeThrough, ultraOffsets, ultraTargets } from '../lib/ships/ultrasurvey'
import { padBox, padWall, padWallItem, shipLanded, type PadBox } from '../lib/ships/workPad'
import { gatherCatch, gatherHum, padSound, ultraCharge, ultraDone } from '../lib/ships/sound/utilitySounds'
import { roundsFor } from '../lib/ships/gatling'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { kAt } from '../lib/terrain/generate'
import { solid as isSolid } from '../lib/terrain/blocks'
import { roundsHeld } from '../lib/terrain/terrainDb'
import { FLUID_PAUSE_AT } from '../lib/fluidWalk'
import { headNow, offsetOf, strikeGate, strikeResists, surveyOpenKey, terrainSession, useTerrain, type TerrainSession } from './useTerrain'
import { useShip } from './useShip'
import { walkDown } from './useWalk'
import { eventsAhead } from './walkAhead'

/** Whether UTILITY is open. */
export const useUtilityMenu = create<{ open: boolean }>(() => ({ open: false }))

/** The holds of the seat you sit in, or none. */
export const seatUtility = (): readonly UtilityHold[] => useShip.getState().seated?.utility ?? []
export const seatUtilityHas = (h: UtilityHold): boolean => seatUtility().includes(h)

/** ULTRASURVEY: when the hold began (performance.now) or null; how many queued surveys are left. */
/**
 * ULTRASURVEY: when the hold began (performance.now) or null; how many queued surveys are left; each of the chunks round
 * the ship, by cellIndex (ULTRA_CELL: nothing to do, surveyed before, queued, surveyed now), for the HUD's cluster
 * (hud/UltraHud.tsx); when the burst went off (performance.now), or null.
 */
export const useUltra = create<{ since: number | null; left: number; cells: readonly number[]; burstAt: number | null; doneAt: number | null }>(() => ({ since: null, left: 0, cells: [], burstAt: null, doneAt: null }))
// When the last survey of a burst landed, kept here and not in the HUD (owner, 2026-12-29: "after an ultrasurvey, I
// sometimes get the hex block UI overlay again when going into 3rd person"): a HUD mounted afresh, as a change of view
// does, then sees an old finish as old, and never shows the cluster again.
useUltra.subscribe((u) => {
  const finished = u.since === null && u.left === 0 && u.burstAt !== null
  if (finished && u.doneAt === null) useUltra.setState({ doneAt: performance.now() })
  else if (!finished && u.doneAt !== null) useUltra.setState({ doneAt: null })
})
/** A chunk's state in useUltra cells. */
export const ULTRA_CELL = { none: 0, before: 1, queued: 2, done: 3 } as const
/** GATHER held. */
export const useGather = create<{ held: boolean }>(() => ({ held: false }))
/** Whether the ship you sit in is landed (its WORK PAD toggle shows), and the pad set down, if any. */
export const useWorkPad = create<{ landed: boolean; pad: PadBox | null }>(() => ({ landed: false, pad: null }))

export const closeUtilityMenu = (): void => { if (useUtilityMenu.getState().open) useUtilityMenu.setState({ open: false }) }
export function toggleUtilityMenu(): void {
  if (!seatUtility().length) { closeUtilityMenu(); return }
  useUtilityMenu.setState((s) => ({ open: !s.open }))
}
/** A tap anywhere while UTILITY is split: unless on GATHER or ULTRASURVEY, they fold back, never while one is held. */
export function foldUtilityOnTap(target: EventTarget | null): void {
  if (!useUtilityMenu.getState().open) return
  if (tapFolds(target, useGather.getState().held || useUltra.getState().since !== null)) closeUtilityMenu()
}

// ---- GATHER ----

// A block docking in the beam: its clunk.
gatherBeam.onCatch = () => { gatherCatch() }

let beamTimer: ReturnType<typeof setInterval> | null = null

/** One look at the beam: where it is and whether it may pull. Exported for tests. */
export function beamTick(): void {
  const eye = terrainCursor.eye, look = terrainCursor.look
  const k = useShip.getState().seated
  if (!gatherBeam.held || !eye || !look || !k?.gather) { gatherBeam.pulling = false; return }
  gatherBeam.eye[0] = eye[0]; gatherBeam.eye[1] = eye[1]; gatherBeam.eye[2] = eye[2]
  gatherBeam.look[0] = look[0]; gatherBeam.look[1] = look[1]; gatherBeam.look[2] = look[2]
  gatherBeam.cosHalf = cosHalfOf(k.gather.deg)
  gatherBeam.reach = k.gather.reach
  // The walk too far ahead of the chain: nothing more is pulled in until it catches up.
  gatherBeam.pulling = eventsAhead() < FLUID_PAUSE_AT
}

export function holdGather(now: number = performance.now()): void {
  if (!seatUtilityHas('gather') || useGather.getState().held) return
  gatherBeam.held = true; gatherBeam.since = now
  beamTick()
  useGather.setState({ held: true })
  gatherHum(true)
  if (beamTimer === null) beamTimer = setInterval(beamTick, 50)
}

export function releaseGather(): void {
  gatherBeam.held = false; gatherBeam.pulling = false; gatherBeam.since = 0
  if (beamTimer !== null) { clearInterval(beamTimer); beamTimer = null }
  if (useGather.getState().held) { useGather.setState({ held: false }); gatherHum(false) }
}

// ---- ULTRASURVEY ----

let chargeTimer: ReturnType<typeof setTimeout> | null = null
const queue: string[] = []
let queueField: TerrainSession | null = null
let running = false
/** The gap between two queued surveys, and how often a held-back queue looks again, ms. */
export const ULTRA_GAP_MS = 600
export const ULTRA_WAIT_MS = 250

export function holdUltra(now: number = performance.now()): void {
  const k = useShip.getState().seated
  if (!k?.ultrasurvey || !seatUtilityHas('ultrasurvey') || useUltra.getState().since !== null) return
  useUltra.setState({ since: now, cells: ultraCells(), burstAt: null })
  ultraCharge(true)
  chargeTimer = setTimeout(() => { chargeTimer = null; ultraCharged() }, k.ultrasurvey.holdMs)
}

/** Let ULTRASURVEY go: before its charge is full, nothing happens. */
export function releaseUltra(): void {
  if (chargeTimer !== null) { clearTimeout(chargeTimer); chargeTimer = null }
  if (useUltra.getState().since !== null) { useUltra.setState({ since: null }); ultraCharge(false) }
}

/** The chunks ULTRASURVEY would survey round the ship now, nearest first. */
export function ultraChunks(s: TerrainSession | null = terrainSession): string[] {
  const k = useShip.getState().seated
  if (!s || !k?.ultrasurvey) return []
  const at = offsetOf(s, headNow())
  return ultraTargets(at, (x, y, z) => s.world.slotAtCs(x, y, z)?.key ?? null, (key) => surveyOpenKey(key, s, true), k.ultrasurvey.side)
}

/** Where a chunk offset (each -r to r) sits in useUltra cells: x, then y, then z. */
export const cellIndex = (o: readonly number[], side = 3): number => { const r = Math.floor(side / 2); return ((o[0] + r) * side + (o[1] + r)) * side + (o[2] + r) }
const cellKeys = new Map<string, number>()

/** Each chunk round the ship as it stands: surveyed before, about to be queued (`queued` given), or nothing to do. */
export function ultraCells(queued: ReadonlySet<string> = new Set(), s: TerrainSession | null = terrainSession): number[] {
  const k = useShip.getState().seated
  const side = k?.ultrasurvey?.side ?? 3
  const out = new Array<number>(side * side * side).fill(ULTRA_CELL.none)
  cellKeys.clear()
  if (!s) return out
  const at = offsetOf(s, headNow())
  for (const o of ultraOffsets(side)) {
    const sl = s.world.slotAtCs(at[0] + o[0] * 32, at[1] + o[1] * 32, at[2] + o[2] * 32)
    if (!sl) continue
    const i = cellIndex(o, side)
    cellKeys.set(sl.key, i)
    out[i] = queued.has(sl.key) ? ULTRA_CELL.queued : sl.own || s.surveyedKeys.has(sl.key) ? ULTRA_CELL.before : ULTRA_CELL.none
  }
  return out
}

function markCell(key: string, state: number): void {
  const i = cellKeys.get(key)
  if (i === undefined) return
  const cells = [...useUltra.getState().cells]
  cells[i] = state
  useUltra.setState({ cells })
}

/** The charge is full: the chunks round the ship are queued. Exported for tests. */
export function ultraCharged(): void {
  useUltra.setState({ since: null })
  // The burst: the charge has emptied itself into it.
  ultraDone()
  const s = terrainSession
  if (!s) return
  if (queueField !== s) { queue.length = 0; queueField = s }
  const keys = ultraChunks(s)
  for (const k of keys) if (!queue.includes(k)) queue.push(k)
  useUltra.setState({ left: queue.length, cells: ultraCells(new Set(keys), s), burstAt: performance.now() })
  void runQueue()
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The queue, one survey at a time, held back while the walk is too far ahead of the chain. Exported for tests. */
export async function runQueue(): Promise<void> {
  if (running) return
  running = true
  try {
    while (queue.length) {
      const s = terrainSession
      if (!s || s !== queueField) { queue.length = 0; break }
      if (eventsAhead() >= FLUID_PAUSE_AT) { await wait(ULTRA_WAIT_MS); continue }
      const key = queue.shift()!
      useUltra.setState({ left: queue.length + 1 })
      if (surveyOpenKey(key, s, true)) await useTerrain.getState().survey(key, { anyReach: true })
      // Its cube in the HUD's cluster lights as it lands (or goes dark if it could not be surveyed).
      markCell(key, s.surveyedKeys.has(key) ? ULTRA_CELL.done : ULTRA_CELL.none)
      useUltra.setState({ left: queue.length })
      if (queue.length) await wait(ULTRA_GAP_MS)
    }
  } finally {
    running = false
    useUltra.setState({ left: queue.length })
  }
}

/** The surveys still queued, in order (for tests). */
export const ultraQueue = (): readonly string[] => queue

// ---- THE WAY OUT, and landed ----

let seatTimer: ReturnType<typeof setInterval> | null = null
let lastEye: [number, number, number] | null = null
let lastAt = 0

/** One look at the seat: THE WAY OUT and whether the ship is landed. Exported for tests. */
export function seatTick(now: number = performance.now()): void {
  const s = terrainSession, k = useShip.getState().seated
  if (!s || !k) { escapeState.on = false; if (useWorkPad.getState().landed) useWorkPad.setState({ landed: false }); return }
  const cell = offsetOf(s, headNow())
  const solidAt = (x: number, y: number, z: number): boolean => isSolid(s.world.blockCs(x, y, z))
  if (k.ultrasurvey) {
    const gate = strikeGate(s)
    const rounds = roundsHeld(useTerrain.getState().inventory)
    const o = s.world.origin
    const diggable = (x: number, y: number, z: number): boolean => {
      const c: [number, number, number] = [x, y, z]
      if (gate(c) || strikeResists(c, s)) return false
      return roundsFor(s.world.blockCs(x, y, z), kAt(o.x + BigInt(x), o.y + BigInt(y), o.z + BigInt(z), s.plane)) <= rounds
    }
    escapeState.on = escapeThrough(escapeState.on, cell, solidAt, diggable)
  } else escapeState.on = false
  if (k.pad) {
    const eye = terrainCursor.eye
    const dt = (now - lastAt) / 1000
    const speed = eye && lastEye && dt > 0 ? Math.hypot(eye[0] - lastEye[0], eye[1] - lastEye[1], eye[2] - lastEye[2]) / dt : Infinity
    lastEye = eye ? [eye[0], eye[1], eye[2]] : null
    lastAt = now
    const landed = shipLanded(cell, walkDown(), speed, solidAt)
    if (landed !== useWorkPad.getState().landed) useWorkPad.setState({ landed })
  }
}

// ---- WORK PAD ----

/** Set the WORK PAD down under the ship, or fold it away. Set down only while landed in a seat with a pad. */
export function toggleWorkPad(): boolean {
  if (useWorkPad.getState().pad) { foldWorkPad(); return true }
  const s = terrainSession, k = useShip.getState().seated
  if (!s || !k?.pad || !useWorkPad.getState().landed) return false
  const box = padBox(offsetOf(s, headNow()), walkDown(), k.pad.side)
  padWall.item = padWallItem(box, s.world.origin, s.plane)
  padWall.field = s
  useWorkPad.setState({ pad: box })
  padSound(true)
  return true
}

export function foldWorkPad(): void {
  if (!useWorkPad.getState().pad) return
  padWall.item = null; padWall.field = null
  useWorkPad.setState({ pad: null })
  padSound(false)
}

// In a seat: the seat's looks run. Out of it (or into another ship): the menu closes, the holds let go; the pad stays.
useShip.subscribe((st, prev) => {
  if (st.seated === prev.seated) return
  closeUtilityMenu(); releaseGather(); releaseUltra()
  if (seatTimer !== null) { clearInterval(seatTimer); seatTimer = null }
  escapeState.on = false; lastEye = null
  if (useWorkPad.getState().landed) useWorkPad.setState({ landed: false })
  if (st.seated && (st.seated.ultrasurvey || st.seated.pad)) seatTimer = setInterval(() => seatTick(), 250)
})

// TERRAIN left or another field: the pad folds away and the queue empties.
useTerrain.subscribe((t, prev) => {
  if (t.active === prev.active) return
  if (!t.active) { foldWorkPad(); queue.length = 0; useUltra.setState({ left: 0 }) }
})

/** Whether anything of UTILITY moves on screen now (scene/frameDriver.tsx draws every frame while it does). */
export const utilityAnimating = (): boolean => gatherBeam.held || useUltra.getState().since !== null

/** For tests. */
export function resetSeatUtilityForTest(): void {
  releaseGather(); releaseUltra(); foldWorkPad()
  queue.length = 0; queueField = null; running = false
  escapeState.on = false
  useUtilityMenu.setState({ open: false }); useUltra.setState({ since: null, left: 0, cells: [], burstAt: null, doneAt: null }); useWorkPad.setState({ landed: false, pad: null })
}
