/**
 * HeldLaunchPanel.tsx - the swarm pod in your hand while it is the chosen
 * slot: a fighter's stick (owner, 2026-12-17: "It would be really cool to have
 * it look like a fighter jet joystick"). The stick itself is swarmJoystick.ts,
 * its scene and its motion with LAUNCH HeldJoystick.tsx (the timeline is
 * lib/swarm/panelMotion.ts, its sounds store/useSwarm.ts's). Here: the hold,
 * the lights, and the canvas.
 *
 * Held as the Compiler is (owner, 2026-12-17: "make it behave exactly like the
 * hammer"): one rest pose low in the bottom right corner, about the carried
 * block's size, the same at every screen size; it comes up and turns toward you
 * while LAUNCH is held and goes back down when it is let go (PodHold, below;
 * lib/swarm/panelPose.ts has the poses). Its canvas is the whole screen, under
 * every control, as the Compiler's is, with the carried block's hiding rules
 * (.terrain-held; the HUD's line does not count it as something in the way,
 * HudLine.tsx HUD_LINE_UNDER). Drawn in the one canvas every held thing shares
 * (scene/heldStage.tsx), apart from the world's, so the world's bloom
 * (scene/worldBloom.tsx) never reaches it: its glow is small additive halos.
 * About 3.3k triangles in 15 draws, all of it made once; its materials compile
 * when the slot is first chosen (its scene mounts then). It
 * draws every frame only while LAUNCH is held, a part is moving or it is
 * lifting; at rest, once.
 */

import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { HeldView, type HeldCamera } from '../scene/heldStage'
import { useSwarm } from '../store/useSwarm'
import { useWalk } from '../store/useWalk'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { HELD_FOV } from './HeldCharge'
import { JOYSTICK_SPOTS, JoystickScene, putDownMidHold } from './HeldJoystick'
import { POD_REST, liftAt, liftMoving, liftToward, newLift, podPlace, podPose } from '../lib/swarm/panelPose'

const FOV = HELD_FOV
const HALF_TAN = Math.tan((FOV * Math.PI) / 360)
/** The camera the held view frames it with, as every held thing has (HeldCharge.tsx HELD_FOV). */
export const LAUNCH_PANEL_CAMERA = { fov: FOV, near: 0.05, far: 40, position: [0, 0, 0] as [number, number, number] }

/** The panel's lights, in the camera's space: outside whatever holds the panel, so they do not turn with it. */
export function LaunchPanelLights(): JSX.Element {
  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[1.5, 3, 2.5]} intensity={2.4} />
      <directionalLight position={[-2, -1, 1]} intensity={0.6} color="#8fb4ff" />
    </>
  )
}

/** A named point of the held model, in the hold's units (HeldJoystick.tsx JOYSTICK_SPOTS). */
export type PodSpot = readonly [string, readonly [number, number, number]]

/** The canvas reaches this far past every edge of the screen (styles.css .terrain-held--pod), so its sway never shows an edge. */
export const POD_BLEED = 16
/** How far in front of the eye the held thing is: near, as something in the hand. Its size on the screen is the pose's. */
const POD_DEPTH = 3

/**
 * Holds whatever it is given (a model one unit wide, facing you, its middle at the origin) in the hand, as the hammer
 * is held (lib/swarm/panelPose.ts has the poses): at rest low in the bottom right corner; lifted and turned toward you
 * while LAUNCH is held; back down when it is let go. It knows nothing of the model but `spots`, the points a dev build
 * reports on the screen for the layout check. It asks for frames only while it moves.
 */
export function PodHold({ still, spots = [], children }: { still: boolean; spots?: readonly PodSpot[]; children: ReactNode }): JSX.Element {
  const group = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  const get = useThree((s) => s.get)
  const sim = useMemo(() => ({ lift: newLift(), pose: podPose(0, { ...POD_REST }), place: { x: 0, y: 0, z: 0, scale: 1 }, v: new THREE.Vector3() }), [])
  /** Held where the lift has it at `now`. */
  const hold = (state: { size: { width: number; height: number }; camera: THREE.Camera }, now: number): void => {
    const g = group.current
    if (!g) return
    liftToward(sim.lift, useSwarm.getState().phase === 'idle' ? 0 : 1, now, still)
    const lift = liftAt(sim.lift, now, still)
    const pose = podPose(lift, sim.pose)
    const w = state.size.width - 2 * POD_BLEED, h = state.size.height - 2 * POD_BLEED
    const p = podPlace(pose, w, h, POD_BLEED, HALF_TAN, POD_DEPTH, sim.place)
    g.position.set(p.x, p.y, p.z)
    g.rotation.set(pose.pitch, pose.yaw, pose.roll, 'XYZ')
    g.scale.setScalar(p.scale)
    if (liftMoving(sim.lift, now)) invalidate()
    if (import.meta.env.DEV && spots.length) {
      g.updateMatrixWorld(true)
      const out: Record<string, number | [number, number]> = { lift }
      for (const [name, at] of spots) {
        sim.v.set(at[0], at[1], at[2]).applyMatrix4(g.matrixWorld).project(state.camera)
        out[name] = [((sim.v.x + 1) / 2) * state.size.width - POD_BLEED, ((1 - sim.v.y) / 2) * state.size.height - POD_BLEED]
      }
      ;(window as unknown as { __podSpots?: unknown }).__podSpots = out
    }
  }
  useFrame((state) => hold(state, performance.now()))
  // A hold starting or ending sets the lift going, and wakes what is held (HeldJoystick.tsx draws in the same canvas).
  // Put down mid-hold, it is at rest at once (HeldJoystick.tsx putDownMidHold): out of hand it draws no frames to drop in.
  useEffect(() => useSwarm.subscribe((s, prev) => {
    if (putDownMidHold(s, prev)) {
      Object.assign(sim.lift, newLift())
      hold(get(), performance.now())
    }
    invalidate()
  }))
  return <group ref={group}>{children}</group>
}

/**
 * The held launch panel (TerrainView.tsx mounts it while the pod is owned): a thin wrapper, its view the whole screen
 * wide under every control, as the held Compiler's is, the panel held in it by PodHold; drawn in the one canvas every
 * held thing shares (scene/heldStage.tsx, which also sets the pixel ratio). It breathes at rest and bobs with a walk,
 * the page's own motion (styles.css), so a still panel draws no frames. The camera is passed in.
 */
export function HeldLaunchPanel({ shown = true, camera = LAUNCH_PANEL_CAMERA }: { shown?: boolean; camera?: HeldCamera }): JSX.Element {
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const still = useReducedMotion()
  const holding = useSwarm((s) => s.phase !== 'idle')
  return (
    <div className={`terrain-held terrain-held--pod${walking ? ' is-walking' : ''}${holding ? ' is-holding' : ''}`} aria-hidden style={shown ? undefined : { visibility: 'hidden' }}>
      <HeldView shown={shown} camera={camera} className="terrain-held-pod__sway">
        <LaunchPanelLights />
        <PodHold still={still} spots={JOYSTICK_SPOTS}>
          <JoystickScene still={still} />
        </PodHold>
      </HeldView>
    </div>
  )
}
