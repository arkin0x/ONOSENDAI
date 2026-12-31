/**
 * mossCaught.ts - whether Mossweave has you now (owner, rulings of
 * 2026-12-25; the rule itself is lib/materials/mossCatch.ts). Read once a
 * frame from the walk (store/footsteps.ts footstepFrame, with the footfalls),
 * kept here for the button that reads CAUGHT (hud/TouchControls.tsx) and for
 * the walk's stair, which climbs one block while caught and no more
 * (store/walkStep.ts setStepUpMax).
 *
 * Down is the walk's own, and nothing is published for it. Only your own
 * walk: nobody else is told. Walls, ceilings, corners and edges are the
 * preview's (lib/materials/mossWalls.ts, lib/materials/mossCorner.ts).
 */

import { create } from 'zustand'
import { CAUGHT_STEP_UP, catchFrame, freshCatch, letGo, type CatchFrame } from '../lib/materials/mossCatch'
import { MOSSWEAVE } from '../lib/materials/materialRecipes'
import { cornerStep, type Cell } from '../lib/materials/mossCorner'
import { solid } from '../lib/terrain/blocks'
import { ARRIVE_MS, LET_GO_DROP, LET_GO_REST_MS, PUSH_FRESH_MS, beginViewTurn, endViewTurn, mossWallsOn, viewWithUp } from '../lib/materials/mossWalls'
import type { AxisDirection, AxisName } from '../lib/space'
import { sameDir, upOf } from '../lib/walkDown'
import { walkNow } from '../lib/stallDt'
import { walkFacing, walkFall } from '../lib/walkEye'
import { sfx } from '../lib/sfx'
import { shipDrive } from '../lib/ships/drive'
import { GROUND_LIFT, groundCorner, groundSeat } from './groundGrip'
import { useCyberspace } from './useCyberspace'
import { bodyCell } from './bodyCell'
import { headNow, offsetOf, terrainSession } from './useTerrain'
import { fallState, setCornerHook, useWalk, walkDown } from './useWalk'
import { fluidCarry, fluidState, fluidWish } from './walkFluid'
import { heldLevel } from './walkHold'
import { setLiftCap, setStepUpMax } from './walkStep'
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
 * Walls and ceilings (lib/materials/mossWalls.ts). `home` is the up the view had before a face took you,
 * null while the view is its own; `arriving` is when the view was turned to a face you have not yet stood on, null otherwise;
 * `left` is the face you last left, by the way it looks, and `leftUntil` when it may take you again: only that face rests,
 * any other takes you at once (the owner, after his phone test: face to face, for obstacle courses). `leaping` is a jump off a face that
 * turned the view: the view stays as it is while the jump rises, so the jump goes out from the face, and comes upright
 * when the rise is over with no other face met. Times on the walk's clock (lib/stallDt.ts): a stalled frame is not time passing.
 */
let home: AxisDirection | null = null
let arriving: number | null = null
let left: AxisDirection | null = null
let leftUntil = 0
let leaping = false
/** The face that had you at the end of last frame, by the way it looks; null when none did. */
let stoodOn: AxisDirection | null = null
/**
 * One push, remembered: a hold of the walk (store/walkFluid.ts `held`: its key, and when it was made) by Mossweave in
 * front of the walk's gibson, met while your body was still in front of the block beside it (store/bodyCell.ts), with
 * the gibson and the down it was met at; null for none. The walk makes no new hold while you push on at the same
 * gibson (it asks again only every second), so without this the wall's end took you most of a second after your
 * body came in front of it (probe of 2026-12-26). Forgotten the frame anything about it changes (stillPushed).
 */
let beside: { key: string; at: number; gibson: readonly number[]; down: AxisDirection } | null = null

/** Whether the walk is pushed now, by what is held (the keys, the pad, the stick: store/walkHold.ts), the way `dir` along `axis`, the way you face. */
function pushedInto(axis: AxisName, dir: number): boolean {
  if (!walkFacing.valid) return false
  const l = heldLevel()
  return (walkFacing.forward[axis] * l.fwd + walkFacing.right[axis] * l.strafe) * dir > 1e-6
}

/**
 * Whether the push remembered (`beside`) is still on, this frame, for the hold `k` made at `at` with `limit`: the same
 * hold, at the same gibson, under the same down, your body still against the face, and the walk still pushed into it.
 * Anything else (let go, turned away, another gibson, the view turned) and it is not: the caller forgets it, and only a
 * fresh push takes you, as ever. In the air it is forgotten before this is asked (faceMet), and so it is on any frame
 * that does not ask at all (mossCaughtFrame).
 */
function stillPushed(k: string, at: number, limit: number, axis: AxisName, dir: number, gibson: readonly number[], down: AxisDirection, frac: { x: number; y: number; z: number }): boolean {
  const b = beside
  if (!b || b.key !== k || b.at !== at || !sameDir(b.down, down)) return false
  if (b.gibson[0] !== gibson[0] || b.gibson[1] !== gibson[1] || b.gibson[2] !== gibson[2]) return false
  return frac[axis] * dir >= limit - 1e-6 && pushedInto(axis, dir)
}
/** This fall: the highest its eye has been, and whether the view was turned in it (its arc is no longer the jump's own). */
let peak = 0
let bent = false
/**
 * On a wall or a ceiling: how high you stood on it last frame, along the up the view had before it took you, and
 * whether the last change of that height was downward. Only a walk down a wall steps out onto the ground at its foot
 * (below): walked into from the ground, the wall keeps you, whatever pushes at the ground for a moment as the view
 * comes round.
 */
let wallHeight: number | null = null
let sank = false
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
  // The facing the walk goes by was read in the old view: nothing to go by until the scene has read it in the new one (scene/Scene.tsx ScreenAxes).
  walkFacing.valid = false
  if (fallState()) bent = true
  useCyberspace.setState({ view })
}

/** Whether `face` is the one you just left, still resting. */
function resting(face: AxisDirection): boolean {
  return left !== null && walkNow() < leftUntil && sameDir(face, left)
}

/** `face` (the one under your feet, unless said) is left now: it alone may not take you again for LET_GO_REST_MS. */
function leave(face: AxisDirection = upOf(walkDown())): void {
  left = face
  leftUntil = walkNow() + LET_GO_REST_MS
}

/** A Mossweave face you are moving into now, as the way it looks (its way out is your new up); null for none. */
function faceMet(inAir: boolean, jumpedUp: boolean): AxisDirection | null {
  const s = terrainSession
  if (!s) return null
  const down = walkDown()
  // Where your body is, not the walk's gibson alone (store/bodyCell.ts): the wall in front of you is the one that takes you.
  const cell = bodyCell(s)
  // How far that is from the gibson, in blocks: nothing, but for a moment after a diagonal step.
  const gibson = offsetOf(s, headNow())
  const aside = [cell[0] - gibson[0], cell[1] - gibson[1], cell[2] - gibson[2]]
  const is = (x: number, y: number, z: number): boolean => s.world.blockCs(x, y, z) === MOSSWEAVE
  const a = AXES.indexOf(down.axis)
  // In the air you are not where the walk last stood: the fall has carried you `walkFall.offset` gibsons up from there.
  if (inAir && walkFall.active) cell[a] -= down.dir * Math.round(walkFall.offset)
  // In the air nothing is remembered: a jump, or a step off, and the push that was waited on is over.
  if (inAir) beside = null
  if (inAir && jumpedUp && !bent) {
    // A ceiling, jumped up into: over your head in a jump, never in a fall off a ledge, and only on the jump's own arc.
    const over: AxisDirection = { axis: down.axis, dir: down.dir }
    if (!resting(over)) {
      for (let n = 1; n <= 2; n++) {
        const c = [cell[0], cell[1], cell[2]]
        c[a] -= down.dir * n
        if (is(c[0], c[1], c[2])) return over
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
          if (is(c[0], c[1], c[2])) return over
        }
      }
    }
  }
  // A wall, moved into, on the ground or in the air: a face that holds the walk now (store/walkFluid.ts), across your down.
  const now = walkNow()
  const fluid = fluidState()
  let wait: typeof beside = null
  for (const [k, held] of fluid.held) {
    if (held.edge) continue
    const axis = k[0] as AxisName
    if (axis === down.axis) continue
    const dir = k[1] === '+' ? 1 : -1
    const fresh = now - held.at <= PUSH_FRESH_MS
    // The same hold that was met beside its Mossweave (below) is not asked to be fresh again while that one push is still on.
    if (!fresh && !stillPushed(k, held.at, held.limit, axis, dir, gibson, down, fluid.frac)) continue
    const c = [cell[0], cell[1], cell[2]]
    c[AXES.indexOf(axis)] += dir
    const face: AxisDirection = { axis, dir: dir > 0 ? -1 : 1 }
    if (is(c[0], c[1], c[2]) && !resting(face)) { beside = null; return face }
    // Held by Mossweave in front of the gibson while your body is still in front of the block beside it, and pushing
    // into it: it takes you the frame your body comes in front of it, as it would have at once, with no second push.
    if (!inAir && (aside[0] || aside[1] || aside[2]) && is(c[0] - aside[0], c[1] - aside[1], c[2] - aside[2]) && pushedInto(axis, dir)) wait = { key: k, at: held.at, gibson, down: { axis: down.axis, dir: down.dir } }
  }
  beside = wait
  return null
}

/**
 * Ground you walk into now that is not Mossweave, under the up the view had before a face took you (`up`): the walk is
 * held, freshly, the way that is down for that up, by a solid block there.
 */
function groundMet(up: AxisDirection): boolean {
  const s = terrainSession
  if (!s) return false
  const held = fluidState().held.get(`${up.axis}${up.dir > 0 ? '-' : '+'}`)
  if (!sank || !held || held.edge || walkNow() - held.at > PUSH_FRESH_MS) return false
  const c = bodyCell(s)
  c[AXES.indexOf(up.axis)] -= up.dir
  const id = s.world.blockCs(c[0], c[1], c[2])
  return id !== MOSSWEAVE && solid(id)
}

/** `face` takes you: the view turns to it, and you are on your way to standing on it (`arriving`). */
function take(face: AxisDirection): void {
  const was = upOf(walkDown())
  if (!home) home = was
  wallHeight = null
  sank = false
  arriving = walkNow()
  leaping = false
  st.released = false
  turnTo(face)
  carry(face, was)
}

/** On foot, the speed the face stopped carries on where the turn takes it: the way that was up before (store/walkFluid.ts fluidCarry). */
function carry(face: AxisDirection, was: AxisDirection): void {
  if (!fallState()) fluidCarry({ axis: face.axis, dir: face.dir > 0 ? -1 : 1 }, was)
}

/**
 * `face` takes you from the face that has you, at a corner or over an edge: you stay caught, and down becomes the new
 * face. Onto the up the view had before any face took you, you are upright again: the view is its own.
 */
function onto(face: AxisDirection): void {
  if (home && sameDir(face, home)) {
    home = null
    arriving = null
    leaping = false
    st.released = false
    const was = upOf(walkDown())
    turnTo(face)
    carry(face, was)
  } else take(face)
}

/**
 * A step along a face that has you (store/useWalk.ts fluidCross asks; the rule is lib/materials/mossCorner.ts): on over
 * Mossweave, over an outer edge onto the face round it, or, on a wall or a ceiling, stopped where the Mossweave ends.
 * A floor under the view's own up rolls you over its edge too (the owner, 2026-12-25: "if im on mossweave and upright
 * ... and i walk off the edge i dont stick to the mossweave"), but where it carries on in another material it is
 * ordinary ground: you walk on, and it lets go as it always has.
 */
setCornerHook((from, to, g, floored, main) => {
  // A ground vehicle's seat has a rule of its own, for every wall, blocks and shards alike (store/groundGrip.ts).
  if (groundSeat()) return groundCorner(from, to, g, floored, main)
  const s = terrainSession
  // Asked again before the frame after a turn has run (a lone block, a slow frame: the next edge is one gibson on): the
  // face just taken has you already, and its edge is an edge all the same.
  if (!s || !st.caught || !mossWallsOn() || fallState()) return 'go'
  const a = offsetOf(s, from), b = offsetOf(s, to)
  const block = (c: Cell): number => s.world.blockCs(c[0], c[1], c[2])
  // More toward the edge than along it (the owner, 2026-12-26: "within 45° of the edge"), by what is pushed; coasting, never.
  const toward = (axis: AxisName): boolean => {
    const mine = Math.abs(fluidWish[axis])
    return mine > 1e-9 && AXES.every((o) => o === axis || o === g.axis || mine >= Math.abs(fluidWish[o]) - 1e-9)
  }
  const step = cornerStep(a, b, g, floored, (c) => block(c) === MOSSWEAVE, (c) => solid(block(c)), toward, main.axis)
  // An edge met mostly along it holds you, whatever face you are on.
  if (step === 'hold') return 'stop'
  if (typeof step === 'string') return home === null ? 'go' : step
  // Over the edge the way you walked: that way is your new up.
  const up: AxisDirection = { axis: step.over.axis, dir: step.over.dir }
  return {
    along: up,
    turn: () => {
      onto(up)
      // Over the edge you came one gibson the way that was down: off an upright top, that is down the side you are now on.
      sank = home !== null && sameDir(g, { axis: home.axis, dir: home.dir > 0 ? -1 : 1 })
    },
  }
})

/**
 * A Mossweave face two blocks high is a wall, not a stair (the owner, 2026-12-26: "for some reason i step up a 2 block
 * high mossweave stack"): where the block in the way at your feet and the one over it are both Mossweave, a step is
 * lifted one block at most, so the walk is held by the face and the face takes you as any Mossweave wall does. One
 * block high it is a step, as ever. Only where Mossweave can take you: on foot under GRAVITY, walls on (`can`).
 */
let can = false
setLiftCap((at, axis, dir, down) => {
  if (groundSeat()) return GROUND_LIFT
  const s = terrainSession
  if (!s || !can || !mossWallsOn()) return null
  const c = offsetOf(s, at)
  c[AXES.indexOf(axis)] += dir
  if (s.world.blockCs(c[0], c[1], c[2]) !== MOSSWEAVE) return null
  c[AXES.indexOf(down.axis)] -= down.dir
  return s.world.blockCs(c[0], c[1], c[2]) === MOSSWEAVE ? 1n : null
})

/** The view back to the up it had before a face took you. */
function turnHome(): void {
  if (!home) return
  const up = home
  home = null
  arriving = null
  leaping = false
  leave()
  turnTo(up)
}

function publish(): void {
  setStepUpMax(st.caught ? CAUGHT_STEP_UP : null)
  if (useMossCaught.getState().caught === st.caught) return
  useMossCaught.setState({ caught: st.caught })
  // Creeping vines as it takes you, and quieter as it lets go (lib/sfx.ts). With walls and ceilings only, for now.
  if (mossWallsOn()) sfx.play(st.caught ? 'mossCatch' : 'mossLetGo')
}

/** How far a fall with no jump in it must come down, gibsons, to be a landing you hear: more than one block's step. */
const LAND_FALL = 1.5
/** The fall, gibsons, at which the landing is as full as it gets. */
const LAND_FULL = 8
/** Where the eye was in the fall last frame, gibsons above where the fall began (below it: negative). */
let low = 0
/** A fall just over and not yet landed: whether a jump was in it, and how far it came down, gibsons. */
let came: { leapt: boolean; fell: number } | null = null

/** Whether the block under your feet is Mossweave; and, into `frame.stepped`, whether the feet stand higher or lower than last frame. */
function mossUnder(): boolean {
  const s = terrainSession
  if (!s) return false
  const down = walkDown()
  // The block under your body, not under the walk's gibson alone (store/bodyCell.ts).
  const under = bodyCell(s)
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
    can = frame.able
    const f = frame.able ? fallState() : null
    frame.air = f !== null || (frame.able && w.falling)
    const fresh = f !== null && seen === null
    // The fall of last frame is over: how it began and how far it came down, kept for the landing below.
    if (f === null && seen !== null) came = { leapt: jumped || frame.doubled, fell: peak - low }
    // `rose` where the fall has it: a ceiling met before the first frame leaves `v0` at rest.
    if (f === null) { seen = null; jumped = false; bent = false; peak = 0 } else if (seen === null) { seen = f; jumped = (f.rose ?? f.v0 > 0) && !f.doubled; bent = false; peak = 0 }
    const walls = mossWallsOn()
    // A jump from Mossweave (stood on, or caught on any face): its fast crinkles that slow (lib/sfxMoss.ts MOSS_JUMP), for everyone. The second jump, in the air, is from nothing.
    if (fresh && jumped && (st.caught || frame.moss)) sfx.play('mossJump')
    // One jump off a face and it still has you, floor, wall or ceiling: the jump goes out from the face and comes back
    // down onto it (the owner, 2026-12-25, on a low wall: "i should come back down onto the wall i was on"). Another
    // face met in that jump takes you from it (below); the second jump, or a tap on CAUGHT, lets go.
    frame.jumped = jumped
    const had = st.caught
    const off = f !== null && walkFall.active ? walkFall.offset : 0
    // The rise is over: at rest in the air (a ceiling met, a bend), or lower than it has been.
    const sinking = f !== null && (f.v0 <= 0 || off < peak - 0.01)
    if (off > peak) peak = off
    low = f !== null ? off : 0
    frame.doubled = f !== null && f.doubled
    frame.stepped = false
    frame.dropped = false
    if (!frame.able || frame.air) stood = null
    // The compass turned the view while a face had you: the view is the compass's now, and is not turned back. Down went
    // with it (store/useWalk.ts), so the face lets go below as any floor does that is no longer under you.
    // The face that has you, before this frame's rule: what a let-go below leaves. Kept from last frame: a compass turn
    // has changed down already by now, and it is the wall you were on that rests, not the compass's floor.
    const under = had ? stoodOn : null
    if (home && cs.view !== ours) { home = null; arriving = null; leaping = false }
    if (!home) { wallHeight = null; sank = false } else if (frame.able && had && !frame.air && terrainSession) {
      const h = bodyCell(terrainSession)[AXES.indexOf(home.axis)] * home.dir
      if (wallHeight !== null && h !== wallHeight) sank = h < wallHeight
      wallHeight = h
    }
    // Walls and ceilings (preview): not caught, a Mossweave face you move into takes you, and the view turns to it.
    // A push is remembered only from one frame that asks to the next: any frame that does not ask (caught, a turn under way, out of WALK) forgets it.
    if (!(frame.able && !st.caught && arriving === null && walls)) beside = null
    if (frame.able && !st.caught && arriving === null && walls) {
      const face = faceMet(frame.air, jumped || frame.doubled)
      if (face) take(face)
    } else if (frame.able && st.caught && walls && !frame.air && arriving === null && stoodOn !== null && sameDir(stoodOn, upOf(walkDown()))) {
      // An inner corner: on a Mossweave face, a Mossweave wall you walk into carries you up onto it. You stay caught,
      // and down becomes the new face (the owner, 2026-12-25: "i should be able to walk up mossweave walls from
      // another mossweave wall"). Only from the face that had you last frame: a face the compass has just turned you off is let go below.
      const face = faceMet(false, false)
      if (face) onto(face)
      // The foot of a wall on other ground: walked on down to it you step out onto the ground, upright, and it lets go
      // below as a floor does that is not Mossweave. No tap on CAUGHT to walk off a small patch: there is nothing to fall into.
      else if (home && groundMet(home)) onto(home)
    } else if (frame.able && st.caught && walls && f !== null && jumped && !f.doubled) {
      // Face to face: in a jump off the face that has you, another face you meet takes you from it, and you are caught
      // all the way across. The one you left rests, as any face left does.
      const face = faceMet(true, true)
      if (face) {
        leave(stoodOn ?? upOf(walkDown()))
        take(face)
        sfx.play('mossCatch')
      }
    }
    const before = stood
    frame.moss = frame.able && !frame.air && mossUnder()
    // A landing on Mossweave after a jump or a fall: the soft thud into the pile (lib/sfxMoss.ts), for everyone. A step
    // down of one block is a step, not a landing.
    // Asked once you are down: the walk may still call itself falling for a frame after the fall is gone.
    if (came && !frame.air) {
      if (frame.moss && (came.leapt || came.fell >= LAND_FALL)) sfx.play('mossLand', Math.min(1, came.fell / LAND_FULL))
      came = null
    }
    if (!frame.able) came = null
    // On a wall or a ceiling a drop of two or more lets go, whatever it lands on (ruling 4).
    if (home && arriving === null && frame.stepped && before !== null && stood !== null && stood - before >= LET_GO_DROP) frame.dropped = true
    if (catchFrame(st, frame)) publish()
    if (had && !st.caught && under) {
      leave(under)
      // A jump off a face the view was turned to: the view stays while the jump rises, so it goes out from the face.
      leaping = walls && home !== null && frame.able && frame.air && jumped
      // The face across may be met already, in this very frame: on a slow machine the whole rise is over before the
      // first frame that sees the jump. Looked for now, before the rise is called over below.
      const face = leaping ? faceMet(true, true) : null
      if (face) take(face)
    }
    if (arriving !== null) {
      // Standing on it: arrived. On the ground on anything else, or too long on the way: given up.
      if (st.caught) arriving = null
      else if (!frame.able || (!frame.air && !frame.moss) || walkNow() - arriving > ARRIVE_MS) turnHome()
    } else if (leaping) {
      // Back on a face: it has you. The rise over with no face met, or the walk ended: upright, and the world's gravity has you.
      if (st.caught) leaping = false
      else if (!frame.able || !frame.air || sinking) turnHome()
    } else if (home && !st.caught) turnHome()
    stoodOn = st.caught ? upOf(walkDown()) : null
  } catch {
    if (st.caught) { Object.assign(st, freshCatch()); publish() }
    turnHome()
    stoodOn = null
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
  left = null
  leftUntil = 0
  leaping = false
  stoodOn = null
  beside = null
  wallHeight = null
  sank = false
  can = false
  peak = 0
  low = 0
  came = null
  bent = false
  ours = null
  endViewTurn()
  publish()
}
