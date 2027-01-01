/**
 * practiceAvatar.ts - the shape a practice person wears: tall, faceted and
 * pointed, with a plain front, so the way it faces reads at a glance. Made
 * here and drawn as any worn shard is; UPRIGHT, as a walker's body is.
 */

import { TICKS_PER_UNIT, vertexAt, type ShardModel, type ShardVertex } from 'sno-core/shards'

type P = readonly [number, number, number]
type Rgb = [number, number, number]

/** Gibsons, feet at the origin, the front toward +Z. */
const POINTS: Record<string, P> = {
  foot: [0, 0, 0],
  hipF: [0, 1.15, 0.34], hipR: [0.4, 1.3, -0.04], hipB: [0, 1.2, -0.32], hipL: [-0.4, 1.3, -0.04],
  neck: [0, 1.82, -0.02],
  bladeR: [0.92, 1.95, -0.62], bladeL: [-0.92, 1.95, -0.62],
  armR: [0.3, 1.0, -0.12], armL: [-0.3, 1.0, -0.12],
  nose: [0, 2.02, 0.72], chin: [0, 1.88, 0.12], brow: [0, 2.24, 0.16],
  earR: [0.22, 2.06, -0.04], earL: [-0.22, 2.06, -0.04],
  crown: [0, 2.72, -0.5],
}
const FACES: ReadonlyArray<readonly [string, string, string]> = [
  ['foot', 'hipF', 'hipR'], ['foot', 'hipR', 'hipB'], ['foot', 'hipB', 'hipL'], ['foot', 'hipL', 'hipF'],
  ['hipF', 'neck', 'hipR'], ['hipR', 'neck', 'hipB'], ['hipB', 'neck', 'hipL'], ['hipL', 'neck', 'hipF'],
  ['hipR', 'bladeR', 'neck'], ['hipR', 'armR', 'bladeR'], ['hipL', 'neck', 'bladeL'], ['hipL', 'bladeL', 'armL'],
  ['nose', 'brow', 'earR'], ['nose', 'earL', 'brow'], ['nose', 'earR', 'chin'], ['nose', 'chin', 'earL'],
  ['brow', 'crown', 'earR'], ['brow', 'earL', 'crown'], ['earR', 'crown', 'neck'], ['earL', 'neck', 'crown'],
  ['chin', 'earR', 'neck'], ['chin', 'neck', 'earL'],
]
/** How bright each point is: the front and the crown light, the foot and the back dark. */
const LIGHT: Record<string, number> = { foot: 0.16, hipF: 0.95, hipR: 0.5, hipB: 0.18, hipL: 0.5, neck: 0.6, bladeR: 1, bladeL: 1, armR: 0.25, armL: 0.25, nose: 1.5, chin: 0.5, brow: 1.1, earR: 0.55, earL: 0.55, crown: 1.2 }

export function practiceAvatar(id: string, color: Rgb): ShardModel {
  const names = Object.keys(POINTS)
  const vertices: ShardVertex[] = names.map((n) => {
    const k = LIGHT[n]
    // Past full it goes to white.
    const c = color.map((v) => (k <= 1 ? v * k : v + (1 - v) * (k - 1) * 1.6)) as Rgb
    return vertexAt(POINTS[n].map((v) => Math.round(v * TICKS_PER_UNIT)) as [number, number, number], c)
  })
  return { id, name: 'Practice', unit: 0, extent: 4, mode: 'solid', vertices, faces: FACES.map((f) => f.map((n) => names.indexOf(n)) as [number, number, number]), up: false, spin: 0, extra: { face: 'upright' }, updatedAt: 0 }
}
