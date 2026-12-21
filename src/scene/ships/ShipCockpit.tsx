/**
 * ShipCockpit.tsx: the cockpit of the ship you are flying, drawn over the world in first person (owner,
 * 2026-12-21). The app's thin wrapper round lib/ships/look/cockpit.ts, which has the design, the cost and why it
 * can be mounted anywhere in the scene.
 *
 * Mount it inside the main view's Canvas while the pilot is seated, and hand it the flight state the flight side
 * writes every frame (lib/ships/look/shipFlightState.ts); it only reads it. It follows the screen's shape (upright
 * and wide are two layouts) and the system's ask for less motion, under which the frame holds still and only its
 * lights and numbers change.
 */

import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { buildCockpit } from '../../lib/ships/look/cockpit'
import { FIRST_SHIP_LOOK, type ShipLook } from '../../lib/ships/look/firstShip'
import type { ShipFlightState } from '../../lib/ships/look/shipFlightState'

interface Props {
  /** The flight, written by the flight side every frame; read here, never written. */
  state: ShipFlightState
  /** Which ship's cockpit: the first ship's when left out. */
  look?: ShipLook
}

export function ShipCockpit({ state, look = FIRST_SHIP_LOOK }: Props): JSX.Element {
  const cockpit = useMemo(() => buildCockpit(look), [look])
  useEffect(() => () => cockpit.dispose(), [cockpit])
  const still = useReducedMotion()
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  useEffect(() => { if (height > 0) cockpit.layout(width / height) }, [cockpit, width, height])
  useFrame((_, dt) => { cockpit.update(state, dt, still) })
  return <primitive object={cockpit.group} />
}
