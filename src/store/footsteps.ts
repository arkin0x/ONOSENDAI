/**
 * footsteps.ts: footsteps while you walk under GRAVITY (owner item #35,
 * 2026-12-09: "footsteps while gravity is on in WALK"; soft and low in the
 * mix, lib/sfxFiles.ts `step`).
 *
 * Asked once a frame (scene/Scene.tsx Rig, after the walk, the fall and the
 * ground have taken theirs). A footstep sounds only while all of these hold:
 *
 * | Gate | Why |
 * |---|---|
 * | WALK is on, at your head, not spectating, not in transit | HOP, VIEW, BUILD and looking back never walk |
 * | GRAVITY is on | with it off you fly |
 * | no fall or jump is in the air | never during a jump, a fall or a bounce's arc; held by gravity wells, only standing (a core, or a face the pull presses you against), never floating in the field |
 * | not riding a moving object | the ride moves you while you stand |
 * | you move across gravity, pushed (fluid WALK: a key, the pad, the stick or a tap's nudge) | standing still, rising and falling, or a fall's or a slide's drift with nothing pushed, is silent |
 * | lib/sfx.ts lets it out | Sound effects on, MUTE ALL off, not TV, a visible page |
 *
 * THE PACE: the distance walked across gravity (the up and down of a stair
 * left out) is counted in steps of the zoom, and a footstep sounds every
 * STRIDE_STEPS of it, so a faster walk steps faster and a slow push on the
 * stick steps slowly. Fluid WALK counts its own speed (store/walkFluid.ts
 * fluidState), step WALK the cursor's moves, one a press. The first move
 * after a rest of REST_MS sounds at once, so a single press in step WALK is
 * one footstep. The feet catching down a stair or a dip still walk: the
 * stride carries through the air and sounds as they land, never a footstep
 * of its own for the landing. A jump of the cursor bigger than a few steps in one frame (a
 * respawn, a hyperjump) is not walked.
 *
 * Only your own walk: nobody else's footsteps sound, as no other sound
 * effect does. Module state, read every frame; nothing re-renders for it.
 */

import { shipDrive } from '../lib/ships/drive'
import { type Position } from '../lib/space'
import { preloadSfx, sfx } from '../lib/sfx'
import { useCyberspace } from './useCyberspace'
import { fallState, useWalk, walkDown } from './useWalk'
import { fluidFeetFalling, fluidState } from './walkFluid'
import { wellHold, wellWalker } from './wellHold'
import { levelPushed } from './walkHold'
import { fluidNudge } from './fluidSwitch'
import { walkNow } from '../lib/stallDt'
import { footPoint, mossStand, noteMossStep } from '../lib/materials/mossSteps'
import { MOSSWEAVE } from '../lib/materials/materialRecipes'
import { bodyCell } from './bodyCell'
import { headNow, offsetOf, terrainSession } from './useTerrain'
import { mossCaughtFrame } from './mossCaught'

/**
 * Steps of the zoom walked between two footsteps. A gibson is about 15 cm
 * (store/walkGravity.ts GIBSON_METRES), so 5 is a stride of about 75 cm:
 * fluid WALK's top speed (12.5 steps a second) steps about 2.5 times a
 * second, and a held key in step WALK (a step every 110 ms) about twice.
 */
export const STRIDE_STEPS = 5

/** Still for this long, in ms, the next move sounds at once. */
export const REST_MS = 350

/** Fluid WALK slower than this across gravity, in steps a second, is standing: the last of a slowdown is silent. */
export const MIN_SPEED = 1

/** A cursor move across gravity bigger than this in one frame, in steps, is a jump to elsewhere, not a step. */
export const JUMP_STEPS = 3

/** What a frame says about the walk. */
export interface FootstepFrame {
  /** Every gate but the sound settings: WALK at your head, GRAVITY on, on the ground, not riding. */
  onFoot: boolean
  /** Steps walked across gravity since the last frame. */
  moved: number
  /** Whether that counts as moving (fluid WALK under MIN_SPEED does not). */
  moving: boolean
  /**
   * The feet catching down a stair or a dip while the walk goes on across: the way walked still counts toward the
   * stride, but no footstep sounds in the air; one due by then sounds as the feet land (review of #1345).
   */
  air?: boolean
}

/** The counter between frames. */
export interface FootstepState {
  /** Steps walked toward the next footstep. */
  walked: number
  /** When the walker last moved, ms. */
  movedAt: number
}

export function freshFootsteps(): FootstepState {
  return { walked: STRIDE_STEPS, movedAt: -Infinity }
}

/**
 * One frame of the counter: true when a footstep is due now. Off foot, it is
 * reset, so the first move back on the ground sounds at once.
 */
export function footstepDue(st: FootstepState, f: FootstepFrame, now: number): boolean {
  if (!f.onFoot) {
    st.walked = STRIDE_STEPS
    st.movedAt = -Infinity
    return false
  }
  if (f.air) {
    // Counted, held just short of a footstep, which the landing's first frame on the ground then sounds.
    if (f.moving && f.moved > 0) {
      st.walked = Math.min(st.walked + f.moved, STRIDE_STEPS - 1e-6)
      st.movedAt = now
    }
    return false
  }
  if (!f.moving || !(f.moved > 0)) {
    if (now - st.movedAt > REST_MS) st.walked = STRIDE_STEPS
    return false
  }
  if (now - st.movedAt > REST_MS) st.walked = STRIDE_STEPS
  st.movedAt = now
  st.walked += f.moved
  if (st.walked < STRIDE_STEPS) return false
  // One footstep at a time, however long the frame: what is left over carries, never a burst.
  st.walked = Math.min(st.walked - STRIDE_STEPS, STRIDE_STEPS / 2)
  return true
}

/** The length of `v` across gravity's axis (the axis itself left out). */
function across(v: { readonly x: number; readonly y: number; readonly z: number }, axis: 'x' | 'y' | 'z'): number {
  return Math.hypot(axis === 'x' ? 0 : v.x, axis === 'y' ? 0 : v.y, axis === 'z' ? 0 : v.z)
}

const st = freshFootsteps()
let lastAt: number | null = null
let lastCursor: Position | null = null
let lastZoom = 0
let preloaded = false

const OFF: FootstepFrame = Object.freeze({ onFoot: false, moved: 0, moving: false })
/** The frame while on foot: one object, written each frame, so the frame allocates nothing. */
const ON: FootstepFrame = { onFoot: true, moved: 0, moving: false, air: false }
function onFoot(moved: number, moving: boolean, air = false): FootstepFrame {
  ON.moved = moved
  ON.moving = moving
  ON.air = air
  return ON
}

/** Whether the walk is pushed across the ground now: something held level, or a tap's nudge still pushing. */
function pushedNow(): boolean {
  return levelPushed() || ((fluidNudge.fwd !== 0 || fluidNudge.strafe !== 0) && walkNow() < fluidNudge.until)
}

/** Read the walk for this frame. The answer is reused by the next frame: read it before then. */
export function readFootstepFrame(now: number): FootstepFrame {
  const cs = useCyberspace.getState()
  const w = useWalk.getState()
  const dt = lastAt === null ? 0 : Math.min(0.25, Math.max(0, (now - lastAt) / 1000))
  lastAt = now
  const was = lastCursor
  const sameZoom = lastZoom === cs.scaleExp
  lastCursor = cs.cursor
  lastZoom = cs.scaleExp
  // atHead: no history, no spectating, no free view of someone else's, no transit.
  if (!cs.walking || !cs.atHead() || !w.gravity || w.falling || w.riding || fallState() !== null) return OFF
  // In a seat (a ground vehicle rides with GRAVITY on: lib/ships/ground/ride.ts) nothing walks: no footsteps.
  if (shipDrive.seated) return OFF
  // Held by gravity wells: on foot only standing (on a core, or a face the pull presses it against), never floating in
  // the field; the walk measured across the walker's own up, away from the pull (owner, 2026-12-18: "footsteps play
  // while moving in the air").
  if (wellHold.active) {
    if (!wellWalker.grounded || !pushedNow()) return OFF
    const v = fluidState().v
    const up = wellWalker.up
    const along = v.x * up[0] + v.y * up[1] + v.z * up[2]
    const speed = Math.hypot(v.x - along * up[0], v.y - along * up[1], v.z - along * up[2])
    return onFoot(speed * dt, speed >= MIN_SPEED)
  }
  const axis = walkDown().axis
  // Fluid WALK's own state, read in place (no copy): its anchor while it runs, its speed.
  const fluid = fluidState()
  if (fluid.anchor) {
    // Fluid WALK sounds only while you walk (pushed, or a tap's nudge): never the drift of a fall's landing or a slide.
    if (!pushedNow()) return onFoot(0, false)
    const speed = across(fluid.v, axis)
    // The feet catching down onto ground that dropped away (a stair down, a dip; display only), the walk going on
    // across: the stride carries through and the feet land on the beat, so a landing is never a footstep of its own
    // (review of #1345: one sounded on every stair).
    return onFoot(speed * dt, speed >= MIN_SPEED, fluidFeetFalling())
  }
  const cursor = cs.cursor
  if (!was || !sameZoom || was === cursor) return onFoot(0, false)
  const step = 2 ** cs.scaleExp
  const dx = Number(cursor.x - was.x) / step, dy = Number(cursor.y - was.y) / step, dz = Number(cursor.z - was.z) / step
  const moved = Math.hypot(axis === 'x' ? 0 : dx, axis === 'y' ? 0 : dy, axis === 'z' ? 0 : dz)
  if (moved > JUMP_STEPS) return onFoot(0, false)
  return onFoot(moved, moved > 0)
}

/** How loud a footfall on Mossweave is, of an ordinary one: it is soft underfoot. */
export const MOSS_STEP = 0.35

/**
 * The point your foot is on now when the block under you is Mossweave (cs offsets, as the blocks are drawn); null on
 * anything else. The block under your body, not under the walk's gibson alone (store/bodyCell.ts); the point is the
 * smooth position's, from the gibson it counts from.
 */
export function onMoss(): [number, number, number] | null {
  const s = terrainSession
  if (!s) return null
  const down = wellHold.active ? null : walkDown()
  if (!down) return null
  const cell = offsetOf(s, headNow())
  const a = down.axis === 'x' ? 0 : down.axis === 'y' ? 1 : 2
  const under = bodyCell(s)
  under[a] += down.dir
  if (s.world.blockCs(under[0], under[1], under[2]) !== MOSSWEAVE) return null
  const fluid = fluidState()
  return footPoint(cell, fluid.anchor ? [fluid.frac.x, fluid.frac.y, fluid.frac.z] : [0, 0, 0], down)
}

/**
 * The frame's footstep, if one is due (scene/Scene.tsx Rig). Fails silent.
 * In WALK (TERRAIN included) it also has the recordings fetched, the first
 * frame sound may be heard: never under MUTE ALL, Sound effects off or TV.
 */
export function footstepFrame(now: number = performance.now()): void {
  let stood = false
  try {
    if (!preloaded && useCyberspace.getState().walking) preloaded = preloadSfx()
    const frame = readFootstepFrame(now)
    // Whether Mossweave has you (store/mossCaught.ts): asked every frame, in the air too.
    mossCaughtFrame()
    // On Mossweave: where you stand is lit, each footfall is soft and leaves its print (lib/materials/mossSteps.ts).
    const foot = frame.onFoot ? onMoss() : null
    mossStand(foot)
    stood = true
    if (!footstepDue(st, frame, now)) return
    if (foot) noteMossStep(foot, now / 1000)
    sfx.play('step', foot ? MOSS_STEP : 1, now)
  } catch {
    // Never in the frame's way. A frame that could not say where you stand says nowhere: the walk is only slowed on
    // Mossweave it knows is underfoot (store/walkFluid.ts), never by a stand left over from an earlier frame.
    if (!stood) mossStand(null)
  }
}

/** For tests: forget the counter and the last frame. */
export function resetFootsteps(): void {
  Object.assign(st, freshFootsteps())
  lastAt = null
  lastCursor = null
  lastZoom = 0
  preloaded = false
}
