/**
 * materialShape.ts - a material as a thing you can pick up: the shape that floats where a smash made it, and on its
 * blueprint as the prize. PLACEHOLDERS for the designer's shapes (ideation/materials-lab/), pointed and faceted.
 *
 * Each is a few double-ended spikes: a ring of corners drawn out to a point above and below.
 */

import type { ToyGeometry } from '../blueprint/toyModel'
import { CHROMEBLADE, COIL, DARKGLASS, HULLPLATE, LENS, STRUT, THRUSTER } from './materialRecipes'

type Rgb = readonly [number, number, number]
interface Spike {
  sides: number
  /** The ring's half widths along X and Z, its height, and how far the points stand over and under it. */
  x: number; z: number
  y?: number
  up: number; down: number
  /** Turned so that the points lie along Z, not Y: a blade lying flat. */
  flat?: boolean
  color: Rgb
}

const STEEL: Rgb = [0.36, 0.41, 0.47], DARK: Rgb = [0.13, 0.15, 0.18]
const RING = { sides: 8, up: 0.14, down: 0.14 }

const SHAPES: Readonly<Record<number, readonly Spike[]>> = {
  [HULLPLATE]: [{ sides: 4, x: 0.6, z: 0.14, up: 1.2, down: 1.2, flat: true, color: STEEL }],
  [CHROMEBLADE]: [{ sides: 4, x: 0.34, z: 0.16, up: 1.5, down: 0.4, color: [0.84, 0.92, 1] }],
  [DARKGLASS]: [{ sides: 8, x: 0.42, z: 0.42, up: 1, down: 1, color: [0.1, 0.2, 0.42] }, { ...RING, x: 0.46, z: 0.46, up: 0.05, down: 0.05, color: [0.62, 0.8, 1] }],
  [STRUT]: [{ sides: 4, x: 0.13, z: 0.13, up: 1.4, down: 1.4, color: [0.62, 0.68, 0.74] }, { ...RING, x: 0.32, z: 0.32, color: STEEL }],
  [COIL]: [{ sides: 6, x: 0.2, z: 0.2, up: 1.1, down: 1.1, color: DARK }, ...[-0.36, 0, 0.36].map((y) => ({ ...RING, x: 0.46, z: 0.46, y, color: [0.22, 0.44, 1] as Rgb }))],
  [THRUSTER]: [{ sides: 6, x: 0.6, z: 0.6, up: 0.9, down: 0.2, color: DARK }, { sides: 6, x: 0.36, z: 0.36, y: -0.16, up: 0.05, down: 0.9, color: [1, 0.45, 0.14] }],
  [LENS]: [{ sides: 4, x: 0.5, z: 0.5, up: 0.7, down: 0.7, color: [1, 0.72, 0.2] }, { sides: 4, x: 0.66, z: 0.66, up: 0.09, down: 0.09, color: DARK }],
}

/** The shape of a material, in render axes as the missiles' dart is (lib/swarm/missileModel.ts); null for any other block. */
export function materialShape(id: number): ToyGeometry | null {
  const spikes = SHAPES[id]
  if (!spikes) return null
  const positions: number[] = [], colors: number[] = []
  for (const s of spikes) {
    const y = s.y ?? 0
    const place = (px: number, py: number, pz: number): void => { if (s.flat) positions.push(px, pz, py); else positions.push(px, py, pz) }
    const ring = Array.from({ length: s.sides }, (_, i) => { const a = (2 * Math.PI * i) / s.sides; return [Math.cos(a) * s.x, Math.sin(a) * s.z] as const })
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % s.sides]
      place(a[0], y, a[1]); place(b[0], y, b[1]); place(0, y + s.up, 0)
      place(b[0], y, b[1]); place(a[0], y, a[1]); place(0, y - s.down, 0)
      for (let k = 0; k < 6; k++) colors.push(...s.color)
    })
  }
  return { positions: new Float32Array(positions), colors: new Float32Array(colors), index: positions.flatMap((_, i) => (i % 3 ? [] : [i / 3])) }
}
