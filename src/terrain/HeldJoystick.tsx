/**
 * HeldJoystick.tsx - the swarm pod's held control, the fighter's stick
 * (terrain/swarmJoystick.ts), as a scene for PodHold (HeldLaunchPanel.tsx):
 * it makes the stick once, and each frame sets it from the launch timeline
 * (lib/swarm/panelMotion.ts through lib/swarm/joystickLook.ts): the lid, the
 * lever and the warning light, the red button, the trigger, the hold's bar
 * and the lamps. The timeline's times and its sounds (store/useSwarm.ts) are
 * the panel's own, unchanged.
 *
 * It makes no object in a frame, and asks for frames only while LAUNCH is
 * held or something is still moving; at rest the last frame stands.
 */

import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { missilesInHand, podInHand, useTerrain } from '../store/useTerrain'
import { useSwarm, type SwarmState } from '../store/useSwarm'
import { PANEL_TIMING, PanelMotion, type PanelInput, type PanelPose } from '../lib/swarm/panelMotion'
import { joystickLook, newLook } from '../lib/swarm/joystickLook'
import { panelTimingNow } from '../lib/swarm/swarmTuning'
import { preloadWarmUp } from '../lib/swarm/swarmSound'
import { BUTTON_AT, HINGE_AT, TOGGLE_AT, TRIGGER_AT, WARN_AT, makeJoystick, seatPoint } from './swarmJoystick'

/**
 * The stick's points that must always show, in the hold's units (PodHold reports where they land on the screen in a
 * dev build; scripts/swarm-panel-layout.mjs checks the light and the switch against JUMP, DOWN and LAUNCH): the
 * warning light, the switch under its cover, the cover's hinge, the red button, the trigger.
 */
export const JOYSTICK_SPOTS: ReadonlyArray<readonly [string, readonly [number, number, number]]> = [
  ['light', seatPoint([WARN_AT[0], WARN_AT[1] + 0.06, WARN_AT[2]])],
  ['switch', seatPoint([TOGGLE_AT[0], TOGGLE_AT[1] + 0.1, TOGGLE_AT[2]])],
  ['cover', seatPoint([HINGE_AT[0], HINGE_AT[1] + 0.08, HINGE_AT[2] - 0.2])],
  ['button', seatPoint([BUTTON_AT[0], BUTTON_AT[1] + 0.1, BUTTON_AT[2]])],
  ['trigger', seatPoint([TRIGGER_AT[0], TRIGGER_AT[1] - 0.25, TRIGGER_AT[2] + 0.25])],
]

/**
 * Whether this change of the swarm is the hold ending because the pod was put down (another slot chosen, or TERRAIN
 * left; store/useSwarm.ts lets go of LAUNCH then). Its view is out of hand from then on and draws no frames
 * (scene/heldStage.tsx), so the drop and the lid's close would wait for it to be chosen again and play late: PodHold
 * and the stick go straight to rest instead, as a canvas of its own had finished them, unseen, by then.
 */
export function putDownMidHold(s: SwarmState, prev: SwarmState): boolean {
  if (s.phase !== 'idle' || prev.phase === 'idle') return false
  const t = useTerrain.getState()
  return !t.active || !podInHand(t.inventory)
}

/** The stick, at the origin for PodHold, moving with LAUNCH. `still`: reduced motion. */
export function JoystickScene({ still }: { still: boolean }): JSX.Element {
  const joy = useMemo(() => makeJoystick(), [])
  const invalidate = useThree((s) => s.invalidate)
  // One motion, one input, one pose and one look, written every frame.
  const sim = useMemo(() => ({
    motion: new PanelMotion(),
    input: { phase: 'idle', since: null, firingAt: null, lastLaunchAt: null, ammo: 0, reduced: false, timing: PANEL_TIMING } as PanelInput,
    pose: { state: 'idle', cover: 0, toggle: 0, light: 0, button: 0, press: 0, trigger: 0, fill: 0 } as PanelPose,
    look: newLook(),
  }), [])
  const dev = useMemo(() => {
    const d = { triangles: 0, draws: 0, calls: 0, drawn: 0 }
    if (import.meta.env.DEV) (window as unknown as { __joystick?: unknown }).__joystick = d
    return d
  }, [])
  // The warm-up fetched while the stick is in hand, so the first hold has it.
  useEffect(() => { preloadWarmUp() }, [])
  useEffect(() => () => joy.dispose(), [joy])
  /** The stick set from the timeline at `now`; whether it is still moving. */
  const pose = (now: number): boolean => {
    const st = useSwarm.getState()
    const i = sim.input
    i.phase = st.phase; i.since = st.since; i.firingAt = st.firingAt; i.lastLaunchAt = st.lastLaunchAt; i.ammo = missilesInHand(); i.reduced = still; i.timing = panelTimingNow()
    const p = sim.motion.step(i, now, sim.pose)
    joy.apply(joystickLook(p, sim.look))
    return p.state !== 'idle'
  }
  useFrame((state) => {
    // A dev build reports what the held canvas drew last frame (scripts/swarm-joystick-shots.mjs prints it).
    if (import.meta.env.DEV) { dev.triangles = joy.stats.triangles; dev.draws = joy.stats.draws; dev.calls = state.gl.info.render.calls; dev.drawn = state.gl.info.render.triangles }
    if (pose(performance.now())) invalidate()
  })
  // Put down mid-hold: at rest now, lid shut (putDownMidHold), so the stick chosen again shows at rest from its first frame.
  useEffect(() => useSwarm.subscribe((s, prev) => {
    if (!putDownMidHold(s, prev)) return
    sim.motion = new PanelMotion()
    pose(performance.now())
  }))
  // A hold starting wakes it: PodHold, which holds it in the same canvas, asks for that frame.
  return <primitive object={joy.root} />
}
