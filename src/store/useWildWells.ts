/**
 * useWildWells.ts - the wild gravity wells round you (lib/wildWells; WILD-WELLS-PLAN.md), behind `?wildwells=1`.
 *
 * | What | How |
 * |---|---|
 * | which | every wild well in the 27 regions of each size round where you are (lib/wildWells wellsNear): from the coordinates and the clock alone, never a relay |
 * | when | again only when you cross into another region of some size (a small region is crossed about once a minute on the afterburner), off the frame |
 * | the pull | each member into the walk's field as a well that moves (lib/gravityWell/wellField.ts setWild), ramped in and out as placed wells are |
 * | `?wildnear=1` | one more: a copy of the nearest real small wild well, planted a short way ahead of you, for this page load only (withPlanted) |
 * | a new block | each new Bitcoin block (store/useHyperspace.ts tipHeight going up) brightens every wild well's ring for a few seconds: the look only, the pull never changes (owner, 2026-12-25) |
 *
 * Off (wildWellsOn false), nothing here starts: no lookup, nothing in the field, nothing drawn.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { SIGHT, nearestSmall, recentred, regionKey, stateAt, wellsNear, wildKey, type WildWell } from '../lib/wildWells/wildWells'
import { wildNearOn, wildWellsOn } from '../lib/wildWells/switch'
import { walkFacing } from '../lib/walkEye'
import { faceWalkToward } from '../lib/walkLook'
import { SAILFIN } from '../lib/ships/shipDef'
import type { AppliedWell } from '../lib/gravityWell/wellField'
import type { Position } from '../lib/space'
import { useCyberspace } from './useCyberspace'
import { useHyperspace } from './useHyperspace'
import { useTutorial } from './useTutorial'
import { wellField } from './wellHold'
import { wildClock } from './wildClock'

export interface WildWellsState {
  /** The wild wells round you, nearest region first in no order that matters. */
  wells: WildWell[]
  /** Where they were looked up round, and in which plane. */
  at: Position | null
  plane: Plane
  /** When the last new block landed, performance.now() ms (-Infinity: none since the page opened). */
  blockAt: number
}

export const useWildWells = create<WildWellsState>(() => ({ wells: [], at: null, plane: 0, blockAt: -Infinity }))

let started = false
let lastKey = ''
let timer: ReturnType<typeof setTimeout> | null = null
const unsubs: Array<() => void> = []

/**
 * The wells as the walk's field applies them: one entry a member. At once, never eased in: a wild well has always been
 * where it is, and one newly in the field is a region or more away (only a jump or a page load lands you in a reach).
 */
export function appliedOf(wells: readonly WildWell[]): AppliedWell[] {
  const out: AppliedWell[] = []
  for (const w of wells) {
    for (let m = 0; m < (w.pair ? 2 : 1); m++) {
      out.push({ key: wildKey(w, m), at: { x: w.bx, y: w.by, z: w.bz }, plane: w.plane, cores: w.core, strength: w.strength, instant: true, move: { orbit: w, member: m as 0 | 1 } })
    }
  }
  return out
}

/**
 * How far past its reach the `?wildnear=1` well's nearest member is planted, gibsons (coordinator's ruling, 2026-12-26:
 * as close as can be while you start outside every member's pull, by a couple of seconds of the Sailfin at its
 * afterburner's top speed): 2 s x 36 = 72. Close enough for the core to read as a disc on a phone.
 */
export const PLANT_MARGIN_S = 2
export const PLANT_MARGIN = Math.ceil(PLANT_MARGIN_S * SAILFIN.burn)
/** How far to the right of straight ahead, as a share of ahead (about 19 degrees). */
export const PLANT_ASIDE = 0.35
/** How many times the planted well is moved further out before none is planted. */
export const PLANT_TRIES = 32

/** The well planted with `?wildnear=1`: in memory, for this page load only. */
let planted: WildWell | null = null

/**
 * `wells`, and with `?wildnear=1` (lib/wildWells/switch.ts wildNearOn) one more: the nearest real small wild well,
 * every element the same, moved whole so it stands ahead of you, a little right of where you face, every member PLANT_MARGIN past its reach (lib/walkEye.ts
 * walkFacing; before WALK has a facing of its own, it is asked to open looking the way the well was set down from, so the
 * well stands a little right of ahead). None at all if no spot that far out is found. Kept while it is within sight of you; planted again ahead of
 * you once it is not (a chain read after the page loads can put you far from where it was planted). It goes into the
 * same list everything else reads: the look, the lens, the pull and the carry are a real one's.
 */
export function withPlanted(wells: WildWell[], at: Position, plane: Plane, tries = PLANT_TRIES): WildWell[] {
  if (!wildNearOn()) return wells
  const t = wildClock.now()
  if (planted && planted.plane === plane && distanceOf(planted, at, t) <= SIGHT[0]) return [...wells, planted]
  const real = nearestSmall(at.x, at.y, at.z, plane, t)
  if (!real) return wells
  const f = walkFacing.forward, r = walkFacing.right
  // A little to the right of straight ahead, so the cursor box in front of you never stands over it.
  const dir = { x: f.x + PLANT_ASIDE * r.x, y: f.y + PLANT_ASIDE * r.y, z: f.z + PLANT_ASIDE * r.z }
  const dl = Math.hypot(dir.x, dir.y, dir.z) || 1
  const want = real.reach + PLANT_MARGIN
  // Member 0 set down `want` ahead, then moved further out along the same line until every member (a pair's other one
  // too) is at least `want` from you.
  let d = want
  let w: WildWell | null = null
  for (let i = 0; i < tries; i++) {
    const step = (c: number): bigint => BigInt(Math.round((c / dl) * d))
    const tried = recentred(real, at.x + step(dir.x), at.y + step(dir.y), at.z + step(dir.z), t)
    const short = want - nearestMember(tried, at, t)
    if (short <= 0) { w = tried; break }
    d += short + 1
  }
  // Still inside a pull after every try (a base held at zero near the edge of space can keep it there): none planted.
  if (!w) return wells
  planted = w
  if (!walkFacing.valid) faceWalkToward({ x: f.x, y: f.y, z: f.z })
  return [...wells, planted]
}

/** How far a well's core (member 0) is from the gibson `at` at time `t`, gibsons. */
function distanceOf(w: WildWell, at: Position, t: number): number {
  const p = new Float64Array(6), v = new Float64Array(6)
  stateAt(w, t, p, v)
  return Math.hypot(Number(w.bx - at.x) + p[0], Number(w.by - at.y) + p[1], Number(w.bz - at.z) + p[2])
}

/** How far the nearer member's core of a well is from the gibson `at` at time `t`, gibsons (member 0 alone if not a pair). */
export function nearestMember(w: WildWell, at: Position, t: number): number {
  const p = new Float64Array(6), v = new Float64Array(6)
  stateAt(w, t, p, v)
  const ox = Number(w.bx - at.x), oy = Number(w.by - at.y), oz = Number(w.bz - at.z)
  const d0 = Math.hypot(ox + p[0], oy + p[1], oz + p[2])
  return w.pair ? Math.min(d0, Math.hypot(ox + p[3], oy + p[4], oz + p[5])) : d0
}

/** Look round `at` in `plane` now: the store and the field. */
export function lookAround(at: Position, plane: Plane): void {
  // The tutorial has none: a newcomer's first steps are never pulled by a well the tutorial does not draw.
  const wells = useTutorial.getState().active ? [] : withPlanted(wellsNear(at.x, at.y, at.z, plane), at, plane)
  useWildWells.setState({ wells, at: { ...at }, plane })
  wellField.setWild(appliedOf(wells), performance.now())
  wellField.tick(wildClock.now())
}

/** Where you are, for the lookup: the walk's cursor, in the plane you are in. */
function here(): { at: Position; plane: Plane } {
  const cs = useCyberspace.getState()
  return { at: cs.cursor ?? cs.position, plane: cs.plane }
}

function check(): void {
  const { at, plane } = here()
  const key = regionKey(at.x, at.y, at.z, plane)
  if (key === lastKey) return
  lastKey = key
  // Off the frame and out of the store's own update: a lookup is up to 81 hashes and some terrain.
  if (timer !== null) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    const now = here()
    lookAround(now.at, now.plane)
  }, 0)
}

/** Start following you, once, and only with the switch on. */
export function startWildWells(): void {
  if (started || !wildWellsOn()) return
  started = true
  check()
  unsubs.push(useCyberspace.subscribe((s, b) => { if (s.cursor !== b.cursor || s.position !== b.position || s.plane !== b.plane) check() }))
  // The tutorial begun or over: looked up again at once, so its wells go or come back with it.
  unsubs.push(useTutorial.subscribe((s, b) => { if (s.active !== b.active) { lastKey = ''; check() } }))
  unsubs.push(useHyperspace.subscribe((s, b) => {
    // A block landing: the tip going up from one already known (the first one learned is no new block).
    if (s.tipHeight !== null && b.tipHeight !== null && s.tipHeight > b.tipHeight) useWildWells.setState({ blockAt: performance.now() })
  }))
}

/** For tests: everything forgotten. */
export function resetWildWellsForTest(): void {
  for (const u of unsubs.splice(0)) u()
  started = false
  lastKey = ''
  if (timer !== null) clearTimeout(timer)
  timer = null
  planted = null
  wellField.setWild([], performance.now())
  useWildWells.setState({ wells: [], at: null, plane: 0, blockAt: -Infinity })
}
