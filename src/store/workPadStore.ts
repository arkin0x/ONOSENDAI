/**
 * workPadStore.ts - a ship's WORK PAD set down (lib/ships/workPad.ts; owner, 2026-12-29, after flying slice 2:
 * "Deploying the workpad freezes the ship, puts your avatar on the workpad. Returning to the ship (tap hotbar) puts you
 * back in, but you need to stow the workpad to move"). Its look is scene/UtilityFx.tsx, the ship it leaves standing
 * scene/ParkedShip.tsx.
 *
 * | What happens | The pad, the ship and you |
 * |---|---|
 * | WORK PAD (E) in the seat, room for it | the ship stops where it is, in flight too; the pad is set out behind it, square to the grid, the hull outside its guards (lib/ships/workPad.ts padBehind); you are stood on it by its edge nearest the ship, facing into it, on foot (the backward hop is the walk's open segment, out with your first step: store/useWalk.ts placeWalker) |
 * | no room | nothing: the field's line says so (owner, RULED 2026-12-29: "no room, no pad") |
 * | the ship's hotbar slot, on the pad (in its 16 x 16 x 16 area) | back in its cockpit: it cannot fly or thrust (lib/ships/drive.ts frozen), and the throttle is STOW WORKPAD (E) |
 * | STOW WORKPAD | the pad goes, with its blocks; the throttle is back |
 * | out of the seat with the pad set down | back on the pad behind the ship |
 * | walked out of its area and the way back to the ship (padReach) | the ship and pad stay where they are |
 * | the ship's slot then | the pad is stowed and the ship is where you are, in its seat; or, with no room round you for it, the line says so and nothing moves (owner, 2026-12-29: no search for room elsewhere) |
 * | a reload, TERRAIN left, another field | the ship and pad stay where you left them, on this device (kept per identity, `onosendai:workpad:<pubkey>`) |
 *
 * THE BLOCKS ON IT are the pad's own (owner, RULED 2026-12-29: "blocks the pad holds itself"): kept as the ship's
 * layout in your bag (lib/terrain/terrainDb.ts Inventory pads), so they stow with it, come back in the same arrangement
 * wherever it is set down next, and sync with the bag. PLACE, MINE and SMASH reach them through store/useTerrain.ts,
 * which asks this store which cells are the pad's (padHooks.area). Never in the chunks, never published.
 *
 * LOCAL ONLY: where the pad stands is this device's (others seeing a parked ship needs a new published kind and the
 * owner's OK on its spec). The hops the walk makes are its own, as ever.
 */

import { create } from 'zustand'
import type { Position, AxisDirection } from '../lib/space'
import { inShipRoom, nearPad, padBack, padBehind, padHooks, padLocal, padReader, padRoom, padSpot, padWall, padWallItems, shipRoom, levelAxis, type PadBox, type PadLayout } from '../lib/ships/workPad'
import { padSound } from '../lib/ships/sound/utilitySounds'
import { shipDrive } from '../lib/ships/drive'
import { shipKind, type ShipKind } from '../lib/ships/shipDef'
import { solid as isSolid } from '../lib/terrain/blocks'
import { isShip } from '../lib/terrain/terrainDb'
import { walkFacing } from '../lib/walkEye'
import { faceWalkToward } from '../lib/walkLook'
import { headNow, offsetOf, terrainSession, useTerrain, type TerrainSession } from './useTerrain'
import { allStop, exitShip, seatHooks, useShip } from './useShip'
import { placeWalker, walkDown, walkerPlaceable } from './useWalk'
import { useCyberspace } from './useCyberspace'
import { extraWallsChanged, setExtraWalls } from './walkWalls'

/** Where a ship's pad was set down: the ship's kind and its gibson (absolute), the plane, its down, the ship's level heading (cyberspace x, y, z), and its side. */
export interface PadPlace { kind: string; at: { x: bigint; y: bigint; z: bigint }; plane: number; down: AxisDirection; fwd: [number, number, number]; side: number }

export interface WorkPadState {
  /** The pad set down, or null. */
  placed: PadPlace | null
  /** It in the field on screen (lib/ships/workPad.ts PadBox), or null: none set down, another plane, no field. */
  pad: PadBox | null
  /** When it was set down (performance.now), for your avatar's fade in from behind (scene/Avatar.tsx). */
  since: number
}

export const useWorkPad = create<WorkPadState>(() => ({ placed: null, pad: null, since: 0 }))

/** What the field's line says when there is no room to set a pad down. */
export const NO_ROOM_PAD = 'No room for the work pad here.'
/** And when there is no room round you for the ship called to you. */
export const NO_ROOM_SHIP = 'No room for the ship here.'
/** And when the hop onto the pad, or into the ship on it, is one WALK would not make here (store/useWalk.ts walkerPlaceable). */
export const NO_HOP_PAD = "Can't step onto the work pad from here."
export const NO_HOP_SHIP = "Can't step into the ship from here."

const say = (line: string): void => useTerrain.getState().say(line)

// ---- kept on this device, per identity ----

const KEY = 'onosendai:workpad:'

function save(me: string, p: PadPlace | null): void {
  try {
    if (!p) { localStorage.removeItem(KEY + me); return }
    localStorage.setItem(KEY + me, JSON.stringify({ ...p, at: { x: p.at.x.toString(), y: p.at.y.toString(), z: p.at.z.toString() } }))
  } catch { /* no storage: the pad is this page's alone */ }
}

/** The pad kept for `me`, or null: anything malformed is dropped. */
export function loadPlace(me: string): PadPlace | null {
  try {
    const raw = localStorage.getItem(KEY + me)
    if (!raw) return null
    const o = JSON.parse(raw) as { kind?: unknown; at?: { x?: unknown; y?: unknown; z?: unknown }; plane?: unknown; down?: { axis?: unknown; dir?: unknown }; fwd?: unknown; side?: unknown }
    const k = shipKind(typeof o.kind === 'string' ? o.kind : null)
    const int = (v: unknown): bigint | null => (typeof v === 'string' && /^-?\d+$/.test(v) ? BigInt(v) : null)
    const x = int(o.at?.x), y = int(o.at?.y), z = int(o.at?.z)
    const axis = o.down?.axis, dir = o.down?.dir
    const fwd = Array.isArray(o.fwd) && o.fwd.length === 3 && o.fwd.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (o.fwd as [number, number, number]) : null
    if (!k?.pad || x === null || y === null || z === null || (axis !== 'x' && axis !== 'y' && axis !== 'z') || (dir !== 1 && dir !== -1) || !fwd || (o.plane !== 0 && o.plane !== 1)) return null
    return { kind: k.id, at: { x, y, z }, plane: o.plane, down: { axis, dir }, fwd, side: k.pad.side }
  } catch { return null }
}

const me = (): string => useCyberspace.getState().identity.pubkey

function setPlaced(p: PadPlace | null): void {
  save(me(), p)
  useWorkPad.setState({ placed: p })
  refreshPad()
}

// ---- in the field on screen ----

/** The cell of a place in field `s`. */
const cellIn = (s: Pick<TerrainSession, 'world'>, at: PadPlace['at']): [number, number, number] => offsetOf(s, at as Position)
/** A field cell as a position. */
const posOf = (s: Pick<TerrainSession, 'world'>, c: readonly number[]): Position => {
  const o = s.world.origin
  return { x: o.x + BigInt(c[0]), y: o.y + BigInt(c[1]), z: o.z + BigInt(c[2]) }
}

/** The pad set down, in field `s`, or null. */
export function padIn(s: TerrainSession | null = terrainSession, p: PadPlace | null = useWorkPad.getState().placed): PadBox | null {
  const hull = p ? shipKind(p.kind)?.pad?.hull : undefined
  if (!s || !p || s.plane !== p.plane || hull === undefined) return null
  return padBehind(cellIn(s, p.at), p.down, p.fwd, { side: p.side, hull })
}

/** The blocks the pad of ship `kind` holds, as your bag keeps them. */
export const padLayoutOf = (kind: string): PadLayout | null => useTerrain.getState().inventory.pads?.[kind] ?? null

let shownFor: { s: TerrainSession | null; layout: PadLayout | null; placed: PadPlace | null } = { s: null, layout: null, placed: null }

/**
 * WALK's walls, the blocks' lookup and the store's box, worked out again for the field on screen (lib/ships/workPad.ts
 * padWall). WALK hears that its extra solids changed (a walker on a pad just stowed falls from there), unless `quiet`:
 * asked from inside WALK's own question for its walls, which reads the new ones already.
 */
export function refreshPad(quiet = false): void {
  const s = terrainSession
  const p = useWorkPad.getState().placed
  const box = padIn(s, p)
  const layout = p ? padLayoutOf(p.kind) : null
  shownFor = { s, layout, placed: p }
  if (!s || !p || !box) {
    const had = padWall.items.length > 0
    padWall.items = []; padWall.field = null; padWall.block = null; padWall.floor = null
    if (useWorkPad.getState().pad) useWorkPad.setState({ pad: null })
    if (had && !quiet) extraWallsChanged()
    return
  }
  padWall.items = padWallItems(box, s.world.origin, s.plane, layout)
  padWall.field = s
  padWall.block = padReader(box, layout)
  padWall.floor = box
  const was = useWorkPad.getState().pad
  if (!was || was.lo.some((v, i) => v !== box.lo[i]) || was.hi.some((v, i) => v !== box.hi[i]) || was.down.axis !== box.down.axis || was.down.dir !== box.down.dir) useWorkPad.setState({ pad: box })
  if (!quiet) extraWallsChanged()
}

/** Whether what the pad was worked out for has changed: another field, its blocks, another pad. */
const padStale = (): boolean => {
  const p = useWorkPad.getState().placed
  return shownFor.s !== terrainSession || shownFor.placed !== p || (!!p && shownFor.layout !== padLayoutOf(p.kind))
}

const NO_WALLS: readonly never[] = []
/**
 * The pad and its blocks as WALK's extra solids (store/walkWalls.ts setExtraWalls): solid to stand on, land on and
 * walk into, as the field's blocks are, in the field on screen. Worked out again first when it is stale (another field
 * come up, the bag's layout changed), so a walker asking right after a reload or a new field never misses it.
 */
setExtraWalls('workpad', (plane) => {
  if (padStale()) refreshPad(true)
  return padWall.field === terrainSession && padWall.items[0]?.plane === plane ? padWall.items : NO_WALLS
})

// The cells of the pad's area, for PLACE, MINE and SMASH (store/useTerrain.ts).
padHooks.area = (s, x, y, z) => {
  const p = useWorkPad.getState().placed
  const box = useWorkPad.getState().pad
  if (!p || !box || padWall.field !== s) return null
  const at = padLocal(box, x, y, z)
  return at ? { kind: p.kind, u: at[0], h: at[1], v: at[2] } : null
}

// The room of the ship left standing by its pad, where PLACE puts nothing (store/useTerrain.ts placeRule).
padHooks.ship = (s, x, y, z) => {
  const p = useWorkPad.getState().placed
  if (!p || padWall.field !== s || !terrainSession || terrainSession !== s || useShip.getState().seated?.id === p.kind) return false
  return inShipRoom(cellIn(terrainSession, p.at), p.down, x, y, z)
}

/** Your gibson in the field on screen, or null. */
const youIn = (s: TerrainSession): [number, number, number] => offsetOf(s, headNow())

/**
 * Whether you are by the pad: in its area (its floor and the 16 gibsons over it) or on the way across to its ship
 * (lib/ships/workPad.ts padReach). Out of that, the ship and pad are left behind.
 */
export function onPadArea(): boolean {
  const s = terrainSession
  const p = useWorkPad.getState().placed
  const box = padIn(s, p)
  return !!s && !!p && !!box && nearPad(box, cellIn(s, p.at), ...youIn(s))
}

/** The ship's level heading now (cyberspace x, y, z, unit, across `down`): what it points along on its pad. */
function levelHeading(down: AxisDirection): [number, number, number] {
  const f = walkFacing.valid ? [walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z] : [0, 0, -1]
  const a = down.axis === 'x' ? 0 : down.axis === 'y' ? 1 : 2
  f[a] = 0
  const n = Math.hypot(f[0], f[1], f[2])
  if (n > 1e-6) return [f[0] / n, f[1] / n, f[2] / n]
  const l = levelAxis(f, down)
  const out: [number, number, number] = [0, 0, 0]
  out[l.i] = l.dir
  return out
}

/** Facing into the pad from its edge nearest the ship: the way it was set out (lib/ships/workPad.ts padBack). */
function faceIntoPad(p: PadPlace): void {
  const back = padBack(p.fwd, p.down)
  const f = { x: 0, y: 0, z: 0 }
  f[(['x', 'y', 'z'] as const)[back.i]] = back.dir
  faceWalkToward(f)
}

/** Where you are stood on the pad: by its edge nearest the ship, on a gibson free of blocks (the field's and the pad's). */
function spotOn(s: TerrainSession, p: PadPlace, box: PadBox): [number, number, number] {
  const free = (x: number, y: number, z: number): boolean => !isSolid(s.world.blockCs(x, y, z)) && !(padWall.field === s && padWall.block?.(x, y, z))
  return padSpot(box, cellIn(s, p.at), p.fwd, free)
}

// ---- the seat's WORK PAD and STOW WORKPAD ----

/** The pad of the ship you sit in is set down: its throttle is STOW WORKPAD. */
export const seatPadOut = (): boolean => { const k = useShip.getState().seated; return !!k && useWorkPad.getState().placed?.kind === k.id }

/**
 * WORK PAD (E) in the seat at once: set the pad down under the ship, wherever it is, or with it set down, stow it. True
 * when something happened; false with nothing done (and the line saying why where there is no room). The button and the
 * key go through holdWorkPad: the pad is only set down once held for its warm-up.
 */
export function toggleWorkPad(): boolean {
  const k = useShip.getState().seated
  if (!k?.pad) return false
  if (seatPadOut()) { stowWorkPad(); return true }
  return deployWorkPad(k)
}

/**
 * The WORK PAD's warm-up (owner, 2026-12-29, round 11: "let's have a 2 second warm-up on deploying the build pad so I
 * don't bump it accidentally. putting away can be instant"): when the hold began (performance.now) and how long it
 * lasts (the kind's pad holdMs), or null with none under way. Its button's bar and the ring at the cross
 * (terrain/HoldRing.tsx) fill over it.
 */
export const usePadHold = create<{ since: number | null; ms: number }>(() => ({ since: null, ms: 0 }))
let padTimer: ReturnType<typeof setTimeout> | null = null

/**
 * WORK PAD (or its key) taken hold of in the seat. With the pad set down: stowed at once ('stowed'). Otherwise the
 * warm-up begins ('warming'), and the pad is set down when it is full, unless let go first (releaseWorkPad). Nothing in
 * a seat without a pad, or with a warm-up already under way (null).
 */
export function holdWorkPad(now: number = performance.now()): 'stowed' | 'warming' | null {
  const k = useShip.getState().seated
  if (!k?.pad) return null
  if (seatPadOut()) { stowWorkPad(); return 'stowed' }
  if (usePadHold.getState().since !== null) return null
  const ms = Math.max(0, k.pad.holdMs ?? 0)
  usePadHold.setState({ since: now, ms })
  padTimer = setTimeout(() => {
    padTimer = null
    usePadHold.setState({ since: null })
    // Still in the same seat: set down (no room, and the line says so).
    if (useShip.getState().seated === k) deployWorkPad(k)
  }, ms)
  return 'warming'
}

/** WORK PAD let go: a warm-up not yet full is cancelled, and nothing is set down. True when one was. */
export function releaseWorkPad(): boolean {
  if (padTimer !== null) { clearTimeout(padTimer); padTimer = null }
  if (usePadHold.getState().since === null) return false
  usePadHold.setState({ since: null })
  return true
}

function deployWorkPad(k: ShipKind): boolean {
  const s = terrainSession
  const cs = useCyberspace.getState()
  if (!s || !k.pad || !cs.walking || !cs.atHead() || s.plane !== cs.plane) return false
  // Another of your ships' pads still out somewhere: it is stowed first (one pad at a time).
  if (useWorkPad.getState().placed && useWorkPad.getState().placed?.kind !== k.id) setPlaced(null)
  const down = walkDown()
  const cell = youIn(s)
  const fwd = levelHeading(down)
  // Out the back of the ship, or off to the side nearest its back, clear of its hull; room there or no pad (no search).
  const box = padBehind(cell, down, fwd, k.pad)
  const layout = padLayoutOf(k.id)
  if (!padRoom(box, (x, y, z) => isSolid(s.world.blockCs(x, y, z)), layout)) { say(NO_ROOM_PAD); return false }
  const place: PadPlace = { kind: k.id, at: posOf(s, cell), plane: s.plane, down: { axis: down.axis, dir: down.dir }, fwd, side: k.pad.side }
  setPlaced(place)
  const spot = posOf(s, spotOn(s, place, box))
  // The hop onto it a WALK step would not make (past this machine's reach, across a line it cannot cross): not set down.
  if (!walkerPlaceable(spot)) { setPlaced(null); say(NO_HOP_PAD); return false }
  // In flight too: it stops where it is (owner's default, 2026-12-29), nothing flying on.
  allStop()
  // Stood on it by its edge nearest the ship, facing into it, while still seated (gravity held off), then out: gravity comes back on a floor.
  placeWalker(spot)
  faceIntoPad(place)
  exitShip()
  // The ship is no longer in hand (owner, 2026-12-29): it is part of the pad, standing where it is. Its slot again is the way back in.
  handOff()
  useWorkPad.setState({ since: performance.now() })
  padSound(true)
  return true
}

/** The hotbar's choice moved off the ship's slot: to the first slot holding something that is no ship, else the first that holds no ship. */
function handOff(): void {
  const t = useTerrain.getState()
  const bar = t.inventory.hotbar
  let to = -1
  for (let i = 0; i < bar.length && to < 0; i++) if (bar[i] && !isShip(bar[i])) to = i
  for (let i = 0; i < bar.length && to < 0; i++) if (!isShip(bar[i])) to = i
  if (to >= 0 && to !== t.inventory.slot) t.selectSlot(to)
}

/** STOW WORKPAD: the pad goes, with the blocks on it (they are the bag's already); the ship can fly again. */
export function stowWorkPad(): void {
  if (!useWorkPad.getState().placed) return
  setPlaced(null)
  shipDrive.frozen = false
  // Nothing held while it was out flies on now: the throttle at zero, its keys let go.
  allStop()
  padSound(false)
}

// The seat with the pad set down (store/useShip.ts seatHooks).
seatHooks.mayBoard = (kind) => {
  const p = useWorkPad.getState().placed
  if (!p || p.kind !== kind.id) return true
  if (onPadArea()) {
    // Into its cockpit from the pad: a hop as any WALK step's, or you stay where you are.
    const s = terrainSession
    if (s && !walkerPlaceable(posOf(s, cellIn(s, p.at)))) { say(NO_HOP_SHIP); return false }
    return true
  }
  // Walked away from it: the ship comes to you, with room round you for it; else nothing moves.
  const s = terrainSession
  if (s && !shipRoom(youIn(s), walkDown(), (x, y, z) => isSolid(s.world.blockCs(x, y, z)))) { say(NO_ROOM_SHIP); return false }
  setPlaced(null)
  padSound(false)
  return true
}

seatHooks.boarded = (kind) => {
  const p = useWorkPad.getState().placed
  const s = terrainSession
  if (!p || p.kind !== kind.id || !s) return
  // Back in its cockpit, where it stands, pointing where it pointed; it cannot fly until the pad is stowed.
  shipDrive.frozen = true
  allStop()
  placeWalker(posOf(s, cellIn(s, p.at)))
  faceWalkToward({ x: p.fwd[0], y: p.fwd[1], z: p.fwd[2] })
}

seatHooks.left = (kind) => {
  const p = useWorkPad.getState().placed
  const s = terrainSession
  if (!p || p.kind !== kind.id || !s) return
  const box = padIn(s, p)
  const at = cellIn(s, p.at)
  const you = youIn(s)
  // Out of its cockpit with the pad set down: back on the pad behind it (never left standing inside the hull).
  if (!box || you[0] !== at[0] || you[1] !== at[1] || you[2] !== at[2]) return
  // The hop back onto the pad one a WALK step would not make: you stay where the cockpit was, and walk off from there.
  const spot = posOf(s, spotOn(s, p, box))
  if (!walkerPlaceable(spot)) { say(NO_HOP_PAD); return }
  placeWalker(spot)
}

// ---- kept up to date ----

/** The pad's field, blocks and identity looked at again: another field on screen, the bag's layout changed, another identity. */
export function watchPad(): void {
  if (padStale()) refreshPad()
}

useTerrain.subscribe((t, prev) => {
  if (t.inventory !== prev.inventory || t.active !== prev.active) watchPad()
})
useCyberspace.subscribe((s, prev) => {
  if (s.identity.pubkey !== prev.identity.pubkey) { useWorkPad.setState({ placed: loadPlace(s.identity.pubkey) }); refreshPad() }
  else if (s.plane !== prev.plane) watchPad()
})
// Another field coming up has no store change of its own here: looked at now and then while a pad is set down.
if (typeof setInterval === 'function') setInterval(() => { if (useWorkPad.getState().placed || padWall.items.length) watchPad() }, 500)
{
  const first = loadPlace(me())
  if (first) useWorkPad.setState({ placed: first })
}

/** For tests: nothing set down, nothing kept for `who`. */
export function resetWorkPadForTest(who?: string): void {
  releaseWorkPad()
  if (who) save(who, null)
  useWorkPad.setState({ placed: null, pad: null, since: 0 })
  padWall.items = []; padWall.field = null; padWall.block = null; padWall.floor = null
  shownFor = { s: null, layout: null, placed: null }
  shipDrive.frozen = false
}

