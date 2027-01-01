/**
 * ShipOutside.tsx - the ship you sit in, seen from outside, in your avatar's place (scene/Avatar.tsx): from behind you in
 * VIEW, and from a free VIEW, where it stands parked. What it looks like is its kind's (lib/ships/outside.ts); this
 * turns it: the nose where you look, pitch and all, as it flies, and a lean into a turn. The engine's glow follows the
 * speed asked for, brighter and longer on the afterburner. Display only.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3 } from 'three'
import { shipFlight } from '../../lib/ships/flight'
import { shipOutside } from '../../lib/ships/outside'
import { useShipReady } from '../../lib/ships/ready'
import { lightShipMade, outsideShip, reflectedShip } from '../../lib/ships/reflected'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { followCam } from '../followCam'
import { placeTrackBike } from '../trackRide'

/** How far it leans into a turn, radians for each radian a second, at most, and how quickly it leans, seconds. */
const BANK = 0.22
const BANK_MAX = 0.5
/** How far it leans into a slide on the side thrusters at their full push, in radians, as the cockpit's frame does: so a slide is seen from behind. */
const BANK_SLIDE = 0.16
const BANK_TAU = 0.18

const Z = new Vector3(0, 0, 1)
const lean = new Quaternion()
/** A ground vehicle's turn (ShipOutsideLook rides): the look's nose laid flat on the surface under you. */
const flatFwd = new Vector3()
const flatRight = new Vector3()
const flatBack = new Vector3()
const flatBasis = new Matrix4()
const flatQ = new Quaternion()
/** `q` with its nose laid across `up` (render space, unit): no pitch, its top `up`. Unchanged looking straight along up. */
function laidFlat(q: Quaternion, up: Vector3, out: Quaternion): Quaternion {
  flatFwd.set(0, 0, -1).applyQuaternion(q).addScaledVector(up, -flatFwd.set(0, 0, -1).applyQuaternion(q).dot(up))
  if (flatFwd.lengthSq() < 1e-8) return out.copy(q)
  flatFwd.normalize()
  flatBack.copy(flatFwd).negate()
  flatRight.crossVectors(up, flatBack).normalize()
  flatBasis.makeBasis(flatRight, up, flatBack)
  return out.setFromRotationMatrix(flatBasis)
}

/** The way the ship points, kept from the last frame you were at the controls: where a parked one still points. */
const nose = new Quaternion()

/**
 * `eye`: the pilot's eye over your feet, in cells. `fromSeat`: the camera is your eye in it, so only a gravity well's
 * reflection shows it (scene/Avatar.tsx): it points where that camera does, does not lean, and is the light ship. Either is
 * made while you sit and kept (lib/ships/reflected.ts); looked at before the whole ship is ready, the light one stands in.
 */
export function ShipOutside({ id, eye, fromSeat = false, shown = true }: { id: string; eye: number; fromSeat?: boolean; shown?: boolean }): JSX.Element | null {
  const look = shipOutside(id)
  const ready = useShipReady(id, fromSeat ? 'lite' : 'outside')
  const hull = fromSeat ? (ready ? reflectedShip(id) : null) : ready ? outsideShip(id) : lightShipMade(id)
  const glow = useMemo(() => {
    const g = new SphereGeometry(0.5, 14, 10)
    const core = new MeshBasicMaterial({ color: '#ffd9a0', transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false })
    const halo = new MeshBasicMaterial({ color: '#ff7a2a', transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false })
    const group = new Group()
    const a = new Mesh(g, core), b = new Mesh(g, halo)
    b.scale.setScalar(1.7)
    group.add(b, a)
    return { g, core, halo, group }
  }, [])
  useEffect(() => () => { glow.g.dispose(); glow.core.dispose(); glow.halo.dispose() }, [glow])
  const still = useReducedMotion()
  const group = useRef<Group>(null)
  const pivot = useRef<Group>(null)
  const bank = useRef(0)
  // Its first frame drawn (back from the saddle, owner 2026-12-31): banked as it is now, never easing in from level.
  const banked = useRef(false)
  const power = useRef(0)
  // `shown` false (kept from the seat, scene/Avatar.tsx): the body and its glow not drawn; what is marked to stay (a
  // trail, userData.stays) is, and goes on.
  useEffect(() => {
    if (!hull) return
    for (const c of hull.children) c.visible = shown || c.userData.stays === true
    glow.group.visible = shown
  }, [hull, shown, glow])
  useFrame((state, dt) => {
    const g = group.current
    if (!g || !look) return
    // Your eye's way (scene/followCam.ts pilot), from the seat too while it is kept there; a reflection's, the camera's.
    if (fromSeat) nose.copy(state.camera.quaternion)
    else if (followCam.applied || !shown) nose.copy(followCam.pilot)
    if (look.rides) {
      // On a wall or a ceiling the eye is over your feet along the surface's up, not the world's.
      if (followCam.up.lengthSq() > 0.5) pivot.current?.position.copy(followCam.up).multiplyScalar(eye)
      // A ground vehicle: on the surface, its nose along it, leaned by the flight's own lean (lib/ships/ground/ride.ts).
      bank.current = still || fromSeat ? 0 : -(shipFlight.lean ?? 0)
      g.quaternion.copy(laidFlat(nose, followCam.up, flatQ)).multiply(lean.setFromAxisAngle(Z, bank.current))
    } else {
      const want = still || !followCam.applied ? 0 : Math.max(-BANK_MAX, Math.min(BANK_MAX, -shipFlight.yawRate * BANK - shipFlight.strafe * BANK_SLIDE))
      bank.current = banked.current ? bank.current + (want - bank.current) * (1 - Math.exp(-dt / BANK_TAU)) : want
      banked.current = true
      g.quaternion.copy(nose).multiply(lean.setFromAxisAngle(Z, bank.current))
    }
    const asked = shipFlight.top > 0 ? Math.min(1, Math.max(shipFlight.speed, shipFlight.asked) / shipFlight.top) : 0
    power.current += (Math.max(asked, shipFlight.burn) - power.current) * (1 - Math.exp(-dt / 0.2))
    const p = power.current
    glow.core.opacity = 0.25 + 0.75 * p
    glow.halo.opacity = 0.08 + 0.32 * p
    const w = look.engine.size * (0.45 + 0.35 * p)
    glow.group.scale.set(w, w, w * (1 + 2.2 * p + 1.6 * shipFlight.burn))
    // On the test course (scene/trackRide.ts, ?track=1): the bike drawn where the course has it, never in the reflection.
    if (!fromSeat && pivot.current) placeTrackBike(pivot.current, g, look.rides ? bank.current : 0)
  })
  if (!look || !hull) return null
  return (
    <group ref={pivot} position={[0, eye, 0]}>
      <group ref={group} name="ship-outside" scale={look.scale}>
        <primitive key={hull.uuid} object={hull} />
        <primitive object={glow.group} position={look.engine.at as unknown as [number, number, number]} />
      </group>
    </group>
  )
}
