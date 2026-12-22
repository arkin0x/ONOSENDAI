/**
 * HeldThing.tsx - what somebody else holds, at their right hand, by its name
 * on the wire (lib/live/message.ts: `tool:<name>`). One this client has no
 * model for is an empty hand (`drawsItem`).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { BufferAttribute, BufferGeometry, Color, DoubleSide, type Group } from 'three'
import type { ShardModel } from 'sno-core/shards'
import { compilerModel } from '../../lib/blueprint/compilerModel'
import { missileGeometry } from '../../lib/swarm/missileModel'
import { ShardMesh } from '../ShardMesh'
import { useBodyFrame } from './BodyGuard'

const ITEMS = ['tool:compiler', 'tool:missile'] as const
export const drawsItem = (item: string): boolean => (ITEMS as readonly string[]).includes(item)

/** How long an item is drawn, gibsons. */
const LONG = 1.15

let dart: BufferGeometry | null = null
function dartGeometry(): BufferGeometry {
  if (dart) return dart
  const m = missileGeometry()
  dart = new BufferGeometry()
  dart.setAttribute('position', new BufferAttribute(m.positions, 3))
  const colors = new Float32Array(m.colors.length), c = new Color()
  for (let i = 0; i < colors.length; i += 3) { c.setRGB(m.colors[i], m.colors[i + 1], m.colors[i + 2], 'srgb'); colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b }
  dart.setAttribute('color', new BufferAttribute(colors, 3))
  dart.setIndex(m.index)
  dart.center()
  dart.computeBoundingSphere()
  const k = LONG / (2 * dart.boundingSphere!.radius)
  dart.scale(k, k, k)
  return dart
}

/** The scale and shift that bring a shard to LONG gibsons about its own middle. */
function fit(s: ShardModel): { scale: number; middle: [number, number, number] } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (const v of s.vertices) for (let k = 0; k < 3; k++) { const at = v.p[k] + (v.t?.[k] ?? 0) / 120; lo[k] = Math.min(lo[k], at); hi[k] = Math.max(hi[k], at) }
  if (!s.vertices.length) return { scale: LONG / 4, middle: [0, 0, 0] }
  const long = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-6)
  return { scale: LONG / long, middle: [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] }
}

export function HeldThing({ read }: { read: () => { item: string; size: number } }): JSX.Element {
  const group = useRef<Group>(null)
  const tool = useRef<Group>(null)
  const missile = useRef<Group>(null)
  const [compiler, setCompiler] = useState<ShardModel | null>(null)
  useEffect(() => { let on = true; void compilerModel().then((m) => { if (on) setCompiler(m) }); return () => { on = false } }, [])
  const fitted = useMemo(() => (compiler ? fit(compiler) : null), [compiler])
  useBodyFrame(() => {
    const g = group.current
    if (!g) return
    const { item, size } = read()
    g.visible = item !== '' && size > 0.01
    if (!g.visible) return
    // It drops out of the hand and the next comes up.
    g.scale.setScalar(size)
    g.position.set(0.62, 1.15 - 0.45 * (1 - size), -0.42)
    if (tool.current) tool.current.visible = item === ITEMS[0]
    if (missile.current) missile.current.visible = item === ITEMS[1]
  })
  return (
    <group ref={group} visible={false}>
      <group ref={tool} rotation={[-0.35, 0, 0]}>
        {compiler && fitted && <group scale={fitted.scale}><group position={fitted.middle}><ShardMesh shard={compiler} world still /></group></group>}
      </group>
      <group ref={missile} rotation={[-0.9, 0, 0]}>
        <mesh geometry={dartGeometry()}><meshBasicMaterial vertexColors side={DoubleSide} forceSinglePass toneMapped={false} fog={false} /></mesh>
      </group>
    </group>
  )
}
