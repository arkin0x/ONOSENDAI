/**
 * ShipGlow.tsx - the ship you sit in, its lights glowing onto the blocks round it (lib/ships/shipGlow.ts; owner,
 * 2026-12-29, round 10), from inside it or outside alike: placed as the ship is drawn in your avatar's place
 * (scene/ships/ShipOutside.tsx), the pilot's eye over your feet, the nose where you look. Draws nothing itself; while it
 * is mounted (you are in a seat) it writes the seat's lights each frame, and puts them out when it goes.
 */

import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { shipOutside } from '../../lib/ships/outside'
import { clearShipGlow, writeShipGlow } from '../../lib/ships/shipGlow'
import { followCam } from '../followCam'

/** `eye`: the pilot's eye over your feet, in cells. */
export function ShipGlow({ id, eye }: { id: string; eye: number }): JSX.Element | null {
  const look = shipOutside(id)
  const lights = look?.glowLights ?? []
  const group = useRef<Group>(null)
  useEffect(() => () => clearShipGlow('seat'), [])
  useFrame((state) => {
    const g = group.current
    if (!g || !look || lights.length === 0) { clearShipGlow('seat'); return }
    // The nose as the ship from outside points (ShipOutside.tsx): the pilot's way behind you, otherwise your eye's.
    g.quaternion.copy(followCam.applied ? followCam.pilot : state.camera.quaternion)
    g.updateWorldMatrix(true, false)
    writeShipGlow('seat', lights, g.matrixWorld, look.scale)
  })
  if (!look || lights.length === 0) return null
  return (
    <group position={[0, eye, 0]}>
      <group ref={group} name="ship-glow" scale={look.scale} />
    </group>
  )
}
