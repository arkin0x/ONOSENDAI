/**
 * LaunchKick.tsx - the view's small kick at each launch of the swarm pod
 * (lib/swarm/launchKick.ts has the numbers; owner, 2026-12-17). Laid over the
 * camera just before the frame is drawn and taken off just after, as
 * SmashKick's is, so the look, the cursor and the walk never see it. Inside
 * SmashKick's (on after it, off before it), so the two never undo each other.
 * With reduced motion the view never moves.
 */

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Quaternion, Vector3 } from 'three'
import { kickAt, type Kick } from '../lib/swarm/launchKick'
import { launchKicks } from '../store/useSwarm'
import { kickNow } from '../lib/swarm/swarmTuning'
import { useReducedMotion } from '../hooks/useReducedMotion'

/** Just after SmashKick lays its tilt on (0.95), and off again just before it takes its own off (1.05). */
const KICK_PRIORITY = 0.96
const UNKICK_PRIORITY = 1.04

const RIGHT = new Vector3(1, 0, 0)
const UP = new Vector3(0, 1, 0)

export function LaunchKick(): null {
  const calm = useReducedMotion()
  const kept = useRef({ rest: new Quaternion(), turn: new Quaternion(), on: false, kick: { pitch: 0, yaw: 0, live: false } as Kick })
  useFrame((state) => {
    const k = kept.current
    k.on = false
    if (calm) return
    const kick = kickAt(launchKicks, performance.now(), kickNow(), k.kick)
    if (!kick.live) return
    const cam = state.camera
    k.rest.copy(cam.quaternion)
    cam.quaternion.multiply(k.turn.setFromAxisAngle(RIGHT, kick.pitch))
    // Toward the launcher's side: a missile from the right turns the view a touch right.
    cam.quaternion.multiply(k.turn.setFromAxisAngle(UP, -kick.yaw))
    cam.updateMatrixWorld()
    k.on = true
    // Frames until it has died away.
    state.invalidate()
  }, KICK_PRIORITY)
  useFrame((state) => {
    const k = kept.current
    if (!k.on) return
    state.camera.quaternion.copy(k.rest)
    state.camera.updateMatrixWorld()
    k.on = false
  }, UNKICK_PRIORITY)
  return null
}
