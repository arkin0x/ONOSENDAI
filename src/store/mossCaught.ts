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
import { shipDrive } from '../lib/ships/drive'
import { useCyberspace } from './useCyberspace'
import { headNow, offsetOf, terrainSession } from './useTerrain'
import { fallState, useWalk, walkDown } from './useWalk'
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
    if (f === null) { seen = null; jumped = false } else if (seen === null) { seen = f; jumped = f.v0 > 0 && !f.doubled }
    frame.jumped = jumped
    frame.doubled = f !== null && f.doubled
    frame.stepped = false
    if (!frame.able || frame.air) stood = null
    frame.moss = frame.able && !frame.air && mossUnder()
    if (catchFrame(st, frame)) publish()
  } catch {
    if (st.caught) { Object.assign(st, freshCatch()); publish() }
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
  publish()
}
