/**
 * frameDriver.tsx: draws the main view, every frame the display offers, or no more
 * than 60 a second when nothing is moving, 30 on a touch screen (lib/frameGate.ts).
 * The stream's page draws 30 a second, evenly spaced, always (lib/framePacer.ts,
 * lib/tv/broadcast BROADCAST_FPS).
 *
 * The canvas is on frameloop "never" and this calls R3F's advance itself, from its
 * own requestAnimationFrame. So a frame is decided on the frame it would be drawn,
 * and an input heard before it draws on it, with no first frame lost. A demand
 * frameloop would ask for the next frame, one display frame late. Changing the
 * frameloop would zero the clock.
 *
 * The clock is kept here, so to everything in the scene a pause under the workshop
 * never happened (as ClockKeeper did), and a skipped frame is just a longer delta.
 */

import { useSmashFx } from '../store/useSmashFx'
import { fuseBurning, useQuarry } from '../store/useQuarry'
import { flaresAnimating } from './flareFrames'
import { useFlares } from '../store/useFlares'
import { dropsFlying } from '../store/quarryHoming'
import { utilityAnimating } from '../store/useSeatUtility'
import { portalsAnimating } from './portalRegistry'
import { useBlueprints } from '../store/useBlueprints'
import { smashBusy } from '../lib/blueprint/shatter'
import { advance, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { FrameGate, IDLE_FRAME_MS, TOUCH_IDLE_FRAME_MS, WAKE_EVENTS, sceneStamp } from '../lib/frameGate'
import { FramePacer } from '../lib/framePacer'
import { farFallBack } from '../terrain/farTerrain'
import { broadcastFrameCap, isBroadcast } from '../lib/tv/broadcast'
import { useBuilder } from '../store/useBuilder'
import { useCeremony } from '../store/useCeremony'
import { useCyberspace } from '../store/useCyberspace'
import { useDemo } from '../store/useDemo'
import { useHyperspace } from '../store/useHyperspace'
import { useOpenCeremony } from '../store/useOpenCeremony'
import { useShards } from '../store/useShards'
import { useTv } from '../store/useTv'
import { useGame } from '../store/useGame'
import { useTerrain } from '../store/useTerrain'
import { useWalk } from '../store/useWalk'
import { useWorkshop } from '../store/useWorkshop'
import { flyAsked, useViewFly } from '../lib/viewFly'
import { viewTapShowing } from '../lib/viewTap'
import { ChunkSoftener, DprGovernor, SOFT_DPR, TOUCH_MIN_DPR, countDrawnChunks, rememberGovernorDpr, rememberedGovernorDpr, setGovernedDpr, softDpr, touchScreen, touchStartDpr, watchLongTasks, type ChunkGroup } from './renderBudget'

/**
 * Whether something is going on that should have every frame, whatever the scene's
 * stamp says. When unsure, this says yes: each is a mode that animates, or that a
 * person is in the middle of.
 */
export function viewBusy(): boolean {
  if (isBroadcast()) return true
  const cs = useCyberspace.getState()
  // Riding: the ride moves the camera every frame by itself.
  // WALK and TERRAIN (which walks under WALK) are not busy by being on: a step, a turn or a look moves the camera,
  // which the stamp sees, and a press or a store change wakes the view first. Standing still in them, the view is
  // idle like any other (owner's Android diag 2026-12-03: every frame of a still WALK drawn, at 9 to 30 a second).
  if (cs.transit !== null) return true
  // VIEW flying (a button held, or two or three fingers at rest): the cursor and the camera move every frame.
  if (flyAsked()) return true
  // A finger down in VIEW as a tap or an aim: its grid and ghost follow it (scene/ViewTapLayer.tsx).
  if (viewTapShowing()) return true
  if (useTv.getState().on || useDemo.getState().active || useBuilder.getState().active) return true
  if (useShards.getState().pending !== null) return true
  const hy = useHyperspace.getState()
  if (hy.viewOwned || hy.scrubHeight !== null || hy.viewedStop !== null || hy.destination !== null) return true
  // A shard decoding needs no line here: its births stay listed for good, but each
  // frame of the decode writes its vertices, which the stamp sees, and the store's
  // change wakes it first. No allocation here: this runs every display frame.
  // A smash's shatter, dust or ember still drawing (scene/SmashFx.tsx).
  if (smashBusy(useSmashFx.getState().show, performance.now())) return true
  // A Quarry Charge's fuse burning: it blinks and counts down (scene/QuarryFx.tsx).
  if (fuseBurning()) return true
  // Quarry drops flying to you (store/quarryHoming.ts): they move every frame until carried.
  if (dropsFlying()) return true
  // A ship's GATHER beam held, or ULTRASURVEY charging (store/useSeatUtility.ts): their light moves every frame.
  if (utilityAnimating()) return true
  // A portal window near and on screen: its shimmer moves, and its live view with the world (scene/portalRegistry.ts).
  if (portalsAnimating()) return true
  // A beacon flare's fuse or plume near and on screen: it moves every frame (scene/flareFrames.ts; still under reduced
  // motion). One further off, or off screen, holds still and asks for nothing.
  if (flaresAnimating()) return true
  for (const _ in useOpenCeremony.getState().playing) return true
  return false
}

/** Stores whose every change means the view may be about to change: wake on it. */
// WALK's queue and TERRAIN's field among them: a step queued or a block mined wakes the view on its own frame.
const STORES = [useCyberspace, useHyperspace, useShards, useTv, useDemo, useBuilder, useCeremony, useOpenCeremony, useViewFly, useSmashFx, useBlueprints, useQuarry, useWalk, useTerrain, useFlares] as const

/** How often the terrain's group is looked for in the scene while it is not there (a walk of the whole scene). */
const TERRAIN_LOOK_MS = 1000

export function FrameDriver(): null {
  const get = useThree((s) => s.get)
  // The workshop is an opaque, full-screen bench with its own canvas. Drawing
  // the world under it is pure cost, and on a phone it was most of the frame:
  // the bench measured 3 fps with the world running behind it.
  // A game on screen (game/GameView.tsx) covers it the same way, with a canvas of its own.
  const benchOpen = useWorkshop((s) => s.open)
  const playing = useGame((s) => s.session !== null)
  const covered = benchOpen || playing
  // Across a pause: the time the scene has seen.
  const elapsed = useRef(0)
  // Whether a touch screen's view is softened for the chunks drawn (renderBudget.ts): kept across the bench, so closing
  // it does not sharpen the view for a moment and soften it again.
  const softener = useRef<ChunkSoftener | null>(null)
  useEffect(() => {
    if (covered) return
    const clock = get().clock
    // R3F's frame reads the clock first; left running it adds the time since, and the delta comes out as nothing.
    clock.autoStart = false
    clock.stop()
    const gate = new FrameGate(touchScreen() ? TOUCH_IDLE_FRAME_MS : IDLE_FRAME_MS)
    // The stream's fixed rate, evenly spaced (lib/tv/broadcast BROADCAST_FPS): none off the stream.
    const cap = broadcastFrameCap()
    const pacer = cap === null ? null : new FramePacer(cap)
    const wake = (): void => gate.wake(performance.now())
    for (const name of WAKE_EVENTS) window.addEventListener(name, wake, { capture: true, passive: true })
    document.addEventListener('visibilitychange', wake)
    const stops = STORES.map((s) => (s as { subscribe: (f: () => void) => () => void }).subscribe(wake))
    let last = performance.now()
    let stamp = NaN
    let raf = 0
    // A touch screen's ratio follows its frames (renderBudget.ts): slow frames step it down, fast ones back up.
    // Not on the stream, which draws at its own fixed ratio (lib/tv/broadcast).
    // Its most is the screen's own ratio up to 1.5: a ratio-1 tablet never draws past its native pixels.
    // It starts from its own last ratio, never the softened one the canvas may be drawn at. That ratio is kept from the
    // first governor on (made before anything could soften the canvas), whether or not it ever steps.
    const governor = touchScreen() && !isBroadcast() ? new DprGovernor(rememberedGovernorDpr() ?? get().viewport.dpr, TOUCH_MIN_DPR, touchStartDpr(window.devicePixelRatio)) : null
    if (governor) rememberGovernorDpr(governor.ratio)
    // A frame whose gap held a long task was the main thread's doing, not the GPU's: a lower ratio would not help it.
    const stalls = governor ? watchLongTasks() : null
    // Many surveyed chunks drawn: the view softens (renderBudget.ts SOFT_AT_CHUNKS, SOFT_DPR), never above the governor.
    const soft = governor ? (softener.current ??= new ChunkSoftener()) : null
    let drawnDpr = governor ? get().viewport.dpr : NaN
    let terrain: (ChunkGroup & { parent: unknown }) | null = null
    let terrainLooked = -Infinity
    const tick = (t: number): void => {
      raf = requestAnimationFrame(tick)
      elapsed.current += Math.max(0, t - last) / 1000
      last = t
      const busy = viewBusy()
      if (!gate.shouldDraw(t, busy)) return
      if (pacer && !pacer.shouldDraw(t)) return
      const state = get()
      // Only full-rate frames say how fast the view can draw: an idle frame is slow on purpose (30 a second on a
      // touch screen, lib/frameGate.ts), and its gap would read as a slow GPU. Idle, the governor starts afresh.
      let ratio: number | null = null
      if (governor && soft) {
        // Softened, it never steps itself up past the soft ratio: those frames were not drawn at the higher one.
        if (busy || gate.awake(t)) ratio = governor.frame(t, stalls ?? undefined, soft.on ? SOFT_DPR : Infinity)
        else governor.reset()
        // Still slow at the lowest ratio: Far terrain, and the nebulas' further levels with it, step back by themselves
        // (owner, 2026-12-22: "if frames get slower on a weak phone, it must fall back by itself").
        if (governor.spent && farFallBack()) governor.eased()
        if (ratio !== null) rememberGovernorDpr(ratio)
        // The terrain's group (scene/TerrainLayer.tsx), found once and kept while it stays in the scene.
        if (!terrain?.parent && t - terrainLooked >= TERRAIN_LOOK_MS) {
          terrainLooked = t
          terrain = (state.scene.getObjectByName('terrain-chunks') as unknown as typeof terrain) ?? null
        }
        const want = softDpr(governor.ratio, soft.update(countDrawnChunks(terrain?.parent ? terrain : null), t))
        ratio = want !== drawnDpr ? (drawnDpr = want) : null
      }
      if (ratio !== null) {
        setGovernedDpr(ratio)
        state.setDpr(ratio)
        // The same size again, as a new object: the composer resizes its buffers on a new size only, and reads the
        // ratio from the renderer when it does (@react-three/postprocessing EffectComposer).
        const { width, height, top, left } = state.size
        state.setSize(width, height, undefined, top, left)
      }
      advance(elapsed.current, false, state)
      const now = sceneStamp(state.scene as never, state.camera as never)
      if (now !== stamp) gate.wake(t)
      stamp = now
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      stalls?.stop()
      for (const name of WAKE_EVENTS) window.removeEventListener(name, wake, { capture: true })
      document.removeEventListener('visibilitychange', wake)
      for (const stop of stops) stop()
    }
  }, [covered, get])
  return null
}
