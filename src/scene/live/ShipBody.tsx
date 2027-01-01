/**
 * ShipBody.tsx - somebody's ship from outside, standing on its lowest point
 * where its pilot's feet are, its engine burning with its throttle.
 *
 * What it looks like comes from shipBodies.ts by the ship's kind. It is given
 * one function, read each frame, and never re-renders for a frame's sake.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, Box3, BufferAttribute, BufferGeometry, Color, ConeGeometry, DoubleSide, type Group, type Mesh, type MeshBasicMaterial } from 'three'
import type { ShipState } from '../../lib/live/message'
import { useBodyFrame } from './BodyGuard'
import { bodyKind, shareOf, shipBodyOf, type ShipBodyLook, type ShipFlightNow } from './shipBodies'

export interface ShipNow { ship: ShipState | null; size: number; opacity: number }

const FIRE = new ConeGeometry(1, 1, 12, 1, true)
// The mouth at the origin, the point back along +Z.
FIRE.translate(0, 0.5, 0)
FIRE.rotateX(Math.PI / 2)
const COOL = new Color('#7de8ff'), HOT = new Color('#ffffff')

/** The hardest an engine is seen to push: a throttle step out of a message may be any number to 255. */
const PUSH_MAX = 2

/** Its hull once for each kind there is a body for, for every ship of it on screen. */
const hulls = new Map<string, { geometry: BufferGeometry; scale: number; low: number }>()
export const hullsKept = (): readonly string[] => [...hulls.keys()]
function hullOf(kind: string): { geometry: BufferGeometry; scale: number; low: number } {
  const held = hulls.get(kind)
  if (held) return held
  const look = shipBodyOf(kind)
  const g = look.geometry()
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(g.positions, 3))
  // The model's colours are sRGB; a material mixes in linear light.
  const colors = new Float32Array(g.colors.length), c = new Color()
  for (let i = 0; i < colors.length; i += 3) { c.setRGB(g.colors[i], g.colors[i + 1], g.colors[i + 2], 'srgb'); colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b }
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  geometry.setIndex(g.index)
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  const made = { geometry, scale: look.width / Math.max(1e-6, box.max.x - box.min.x), low: box.min.y }
  hulls.set(kind, made)
  return made
}

/** A ship that brings its own materials and fire (shipBodies.ts `build`): drawn `width` wide, standing on its lowest point. */
function BuiltBody({ look, read }: { look: ShipBodyLook; read: () => ShipNow }): JSX.Element {
  const group = useRef<Group>(null)
  const flight = useRef<ShipFlightNow>({ on: false, power: 0, burn: 0 })
  const built = useMemo(() => {
    const b = look.build!(() => flight.current)
    const box = new Box3().setFromObject(b.object)
    const scale = look.scale ?? look.width / Math.max(1e-6, box.max.x - box.min.x)
    b.object.scale.setScalar(scale)
    b.object.position.set(0, -box.min.y * scale, 0)
    // Its hull and its fire never move in it (its blade leans for its own pilot only): each keeps the place this once
    // works out, straight under the ship's group, so a ship out of view costs a frame as little as it can.
    b.object.updateMatrixWorld(true)
    const drawn: Mesh[] = []
    b.object.traverse((o) => { if ((o as Mesh).isMesh) drawn.push(o as Mesh) })
    for (const m of drawn) { m.matrix.copy(m.matrixWorld); m.matrixAutoUpdate = false }
    return { ...b, drawn }
  }, [look])
  useEffect(() => () => built.dispose(), [built])
  useLayoutEffect(() => { if (group.current) group.current.visible = false }, [])
  const top = useMemo(() => Math.max(1e-6, ...(look.steps ?? [1])), [look])
  useBodyFrame(() => {
    const g = group.current
    if (!g) return
    const now = read()
    // Every number here may have come out of a message: held to a share before it reaches a matrix or a shader.
    const size = shareOf(now.size), opacity = shareOf(now.opacity)
    g.visible = size > 0.01 && opacity > 0.01
    if (!g.visible) return
    g.scale.setScalar(size)
    built.fade(opacity)
    // What its fire answers: somebody aboard, the throttle step as a share of the fastest, the afterburner. Eased by
    // the fire itself. A step this ship does not have (the wire allows any number to 255) is its fastest.
    const f = flight.current, ship = now.ship
    const n = ship && typeof ship[1] === 'number' && ship[1] > 0 ? Math.floor(ship[1]) : 0
    const step = look.steps ? (n < look.steps.length ? look.steps[n] : top) : 0
    f.on = ship !== null
    f.power = ship ? shareOf(step / top) : 0
    f.burn = ship ? shareOf(ship[2] / 100) : 0
  })
  return <group ref={group}>{built.drawn.map((m, i) => <primitive key={i} object={m} />)}</group>
}

export function ShipBody({ kind: name, read }: { kind: string; read: () => ShipNow }): JSX.Element {
  const look = shipBodyOf(bodyKind(name))
  return look.build ? <BuiltBody look={look} read={read} /> : <PlainBody kind={name} read={read} />
}

/** A ship drawn from its body's triangles with the plain fire: for a body with no build of its own. */
function PlainBody({ kind: name, read }: { kind: string; read: () => ShipNow }): JSX.Element {
  const group = useRef<Group>(null)
  const fire = useRef<Mesh>(null)
  const core = useRef<Mesh>(null)
  const hullMesh = useRef<Mesh>(null)
  const push = useRef(0)
  const kind = bodyKind(name)
  const hull = useMemo(() => hullOf(kind), [kind])
  const look = shipBodyOf(kind)
  useLayoutEffect(() => { if (group.current) group.current.visible = false }, [])
  useBodyFrame((state, delta) => {
    const g = group.current
    if (!g) return
    const now = read()
    g.visible = now.size > 0.01 && now.opacity > 0.01
    if (!g.visible) { push.current = 0; return }
    g.scale.setScalar(now.size)
    // How hard it pushes: a little on each throttle step, a great deal on the afterburner.
    const wants = now.ship ? Math.min(PUSH_MAX, now.ship[1] * 0.16 + (now.ship[2] / 100) * 1.3) : 0
    push.current += (wants - push.current) * Math.min(1, delta * 6)
    const p = push.current, flicker = 1 + 0.06 * Math.sin(state.clock.elapsedTime * 47) + 0.04 * Math.sin(state.clock.elapsedTime * 83)
    const r = look.engine.radius * look.width
    for (const [mesh, wide, long, glow] of [[fire.current, 1, 1, 0.5], [core.current, 0.5, 0.62, 0.9]] as const) {
      if (!mesh) continue
      mesh.visible = p > 0.02
      mesh.scale.set(r * wide * (1 + p * 0.5), r * wide * (1 + p * 0.5), Math.max(0.01, look.width * p * 1.5 * long * flicker))
      const m = mesh.material as MeshBasicMaterial
      m.opacity = glow * now.opacity * Math.min(1, 0.35 + p)
    }
    const m = hullMesh.current?.material as MeshBasicMaterial | undefined
    if (m) {
      const see = now.opacity < 1
      if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true }
      m.opacity = now.opacity
    }
  })
  const [ex, ey, ez] = look.engine.at
  return (
    <group ref={group}>
      <group position={[0, -hull.low * hull.scale, 0]}>
        <mesh ref={hullMesh} geometry={hull.geometry} scale={hull.scale}>
          <meshBasicMaterial vertexColors side={DoubleSide} forceSinglePass toneMapped={false} fog={false} />
        </mesh>
        <group position={[ex * look.width, ey * look.width, ez * look.width]}>
          <mesh ref={fire} geometry={FIRE} renderOrder={3}>
            <meshBasicMaterial color={COOL} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} side={DoubleSide} forceSinglePass fog={false} />
          </mesh>
          <mesh ref={core} geometry={FIRE} renderOrder={4}>
            <meshBasicMaterial color={HOT} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} side={DoubleSide} forceSinglePass fog={false} />
          </mesh>
        </group>
      </group>
    </group>
  )
}
