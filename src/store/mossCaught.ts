/**
 * mossCaught.ts - whether Mossweave has you now (owner, rulings of
 * 2026-12-25; the rule itself is lib/materials/mossCatch.ts). Read once a
 * frame from the walk (store/footsteps.ts footstepFrame, with the footfalls),
 * kept here for the button that reads CAUGHT (hud/TouchControls.tsx) and for
 * the walk's stair, which climbs one block while caught and no more
 * (store/walkStep.ts setStepUpMax).
 *
 * Caught on a floor only, this part: down is the walk's own, nothing turns,
 * and nothing is published for it. Only your own walk: nobody else is told.
 */

import { create } from 'zustand'
import { CAUGHT_STEP_UP, catchFrame, freshCatch, letGo, type CatchFrame } from '../lib/materials/mossCatch'
import { MOSSWEAVE } from '../lib/materials/materialRecipes'
import { ARRIVE_MS, LET_GO_DROP, LET_GO_REST_MS, PUSH_FRESH_MS, beginViewTurn, endViewTurn, mossWallsOn, viewWithUp } from '../lib/materials/mossWalls'
import type { AxisDirection, AxisName } from '../lib/space'
import { upOf } from '../lib/walkDown'
import { walkNow } from '../lib/stallDt'
import { walkFall } from '../lib/walkEye'
import { shipDrive } from '../lib/ships/drive'
import { useCyberspace } from './useCyberspace'
import { headNow, offsetOf, terrainSession } from './useTerrain'
import { fallState, useWalk, walkDown } from './useWalk'
import { fluidState } from './walkFluid'
import { setStepUpMax } from './walkStep'
import { wellHold } from './wellHold'

/** Mossweave has you: the down button reads CAUGHT, and a tap on it lets go. */
export const useMossCaught = create<{ caught: boolean }>(() => ({ caught: false }))

const st = freshCatch()
const frame: CatchFrame = { able: false, air: false, jumped: false, doubled: false, moss: false, stepped: false }
/** How high the feet stood on the last frame on the ground, along down; null before one, or after time in the air. */
let stood: number | null = null
/** Which way down was on that frame. */
let stoodWay = -1
/** The fall seen last frame, and whether it began as a jump: asked once, as it leaves the ground. */
let seen: unknown = null
let jumped = false

/**
 * Walls and ceilings (lib/materials/mossWalls.ts, preview only). `home` is the up the view had before a face took you,
 * null while the view is its own; `arriving` is when the view was turned to a face you have not yet stood on, null otherwise;
 * `rested` is when a face may take you again after letting go. Both on the walk's clock (lib/stallDt.ts): a stalled frame is not time passing.
 */
let home: AxisDirection | null = null
let arriving: number | null = null
let rested = 0
/** The view as this last turned it: any other view while a face has you is the compass's, and the compass keeps it. */
let ours: unknown = null

const AXES: readonly AxisName[] = ['x', 'y', 'z']

/** Turn the view so `up` is up: down follows it (store/useWalk.ts), and the face is under your feet. */
function turnTo(up: AxisDirection): void {
  const cs = useCyberspace.getState()
  const view = viewWithUp(cs.view, up)
  if (view === cs.view) return
  beginViewTurn(cs.view, view, performance.now())
  ours = view
  useCyberspace.setState({ view })
}

/** A Mossweave face you are moving into now, as the way it looks (its way out is your new up); null for none. */
function faceMet(inAir: boolean, jumpedUp: boolean): AxisDirection | null {
  const s = terrainSession
  if (!s) return null
  const down = walkDown()
  const cell = offsetOf(s, headNow())
  const is = (x: number, y: number, z: number): boolean => s.world.blockCs(x, y, z) === MOSSWEAVE
  const a = AXES.indexOf(down.axis)
  // In the air you are not where the walk last stood: the fall has carried you `walkFall.offset` gibsons up from there.
  if (inAir && walkFall.active) cell[a] -= down.dir * Math.round(walkFall.offset)
  if (inAir) {
    // A ceiling, jumped up into: over your head in a jump, never in a fall off a ledge.
    if (!jumpedUp) return null
    for (let n = 1; n <= 2; n++) {
      const c = [cell[0], cell[1], cell[2]]
      c[a] -= down.dir * n
      if (is(c[0], c[1], c[2])) return { axis: down.axis, dir: down.dir }
    }
    // The rise met a ceiling between two frames, and you are on the way down already (a slow machine): that ceiling.
    // Only while you are still under it: the same column, no more than two below where you met it.
    const met = fallState()?.met
    const m = met ? offsetOf(s, met) : null
    const under = m !== null && m.every((v, i) => (i === a ? (cell[i] - v) * down.dir >= 0 && (cell[i] - v) * down.dir <= 2 : v === cell[i]))
    if (m && under) {
      for (let n = 1; n <= 2; n++) {
        const c = [m[0], m[1], m[2]]
        c[a] -= down.dir * n
        if (is(c[0], c[1], c[2])) return { axis: down.axis, dir: down.dir }
      }
    }
    return null
  }
  // A wall, walked into: a face that holds the walk now (store/walkFluid.ts), across your down.
  const now = walkNow()
  for (const [k, held] of fluidState().held) {
    if (held.edge || now - held.at > PUSH_FRESH_MS) continue
    const axis = k[0] as AxisName
    if (axis === down.axis) continue
    const dir = k[1] === '+' ? 1 : -1
    const c = [cell[0], cell[1], cell[2]]
    c[AXES.indexOf(axis)] += dir
    if (is(c[0], c[1], c[2])) return { axis, dir: dir > 0 ? -1 : 1 }
  }
  return null
}

/** The view back to the up it had before a face took you. */
function turnHome(): void {
  if (!home) return
  const up = home
  home = null
  arriving = null
  rested = walkNow() + LET_GO_REST_MS
  turnTo(up)
}

function publish(): void {
  setStepUpMax(st.caught ? CAUGHT_STEP_UP : null)
  if (useMossCaught.getState().caught !== st.caught) useMossCaught.setState({ caught: st.caught })
}

/** Whether the block under your feet is Mossweave; and, into `frame.stepped`, whether the feet stand higher or lower than last frame. */
function mossUnder(): boolean {
  const s = terrainSession
  if (!s) return false
  const down = walkDown()
  const under = offsetOf(s, headNow())
  const a = down.axis === 'x' ? 0 : down.axis === 'y' ? 1 : 2
  const h = under[a] * down.dir
  // Down turned (the compass tips the view): heights along the old down say nothing of a step.
  const way = a * 2 + (down.dir > 0 ? 1 : 0)
  frame.stepped = stood !== null && stoodWay === way && stood !== h
  stood = h
  stoodWay = way
  under[a] += down.dir
  return s.world.blockCs(under[0], under[1], under[2]) === MOSSWEAVE
}

/** One frame: read the walk, apply the rule. Fails as not caught. */
export function mossCaughtFrame(): void {
  try {
    const cs = useCyberspace.getState()
    const w = useWalk.getState()
    frame.able = cs.walking && cs.atHead() && w.gravity && !w.riding && !shipDrive.seated && !wellHold.active && terrainSession !== null
    const f = frame.able ? fallState() : null
    frame.air = f !== null || (frame.able && w.falling)
    // `rose` where the fall has it: a ceiling met before the first frame leaves `v0` at rest.
    if (f === null) { seen = null; jumped = false } else if (seen === null) { seen = f; jumped = (f.rose ?? f.v0 > 0) && !f.doubled }
    frame.jumped = jumped
    frame.doubled = f !== null && f.doubled
    frame.stepped = false
    frame.dropped = false
    if (!frame.able || frame.air) stood = null
    // The compass turned the view while a face had you: the view is the compass's now, and is not turned back. Down went
    // with it (store/useWalk.ts), so the face lets go below as any floor does that is no longer under you.
    if (home && cs.view !== ours) { home = null; arriving = null; rested = walkNow() + LET_GO_REST_MS }
    // Walls and ceilings (preview): not caught, a Mossweave face you move into takes you, and the view turns to it.
    if (frame.able && !st.caught && arriving === null && mossWallsOn() && walkNow() >= rested) {
      const face = faceMet(frame.air, frame.jumped || frame.doubled)
      if (face) {
        if (!home) home = upOf(walkDown())
        arriving = walkNow()
        st.released = false
        turnTo(face)
      }
    }
    const before = stood
    frame.moss = frame.able && !frame.air && mossUnder()
    // On a wall or a ceiling a drop of two or more lets go, whatever it lands on (ruling 4).
    if (home && arriving === null && frame.stepped && before !== null && stood !== null && stood - before >= LET_GO_DROP) frame.dropped = true
    if (catchFrame(st, frame)) publish()
    if (arriving !== null) {
      // Standing on it: arrived. On the ground on anything else, or too long on the way: given up.
      if (st.caught) arriving = null
      else if (!frame.able || (!frame.air && !frame.moss) || walkNow() - arriving > ARRIVE_MS) turnHome()
    } else if (home && !st.caught) turnHome()
  } catch {
    if (st.caught) { Object.assign(st, freshCatch()); publish() }
    turnHome()
  }
}

/** Let go by hand: a tap on CAUGHT, or its key. Gravity stays on. True when it had you. */
export function mossLetGo(): boolean {
  if (!letGo(st)) return false
  publish()
  return true
}

/** For tests: nothing has you, nothing remembered. */
export function resetMossCaught(): void {
  Object.assign(st, freshCatch())
  seen = null
  jumped = false
  stood = null
  home = null
  arriving = null
  rested = 0
  ours = null
  endViewTurn()
  publish()
}
