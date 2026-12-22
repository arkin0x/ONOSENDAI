/**
 * materialShape.ts - a material as plain coloured triangles, for the pictures on its blueprint (lib/blueprint/
 * prizeViews.ts draws them flat, with no graphics card): the loose piece itself (craft/one.ts), each facet given the
 * colour its mirror shows from the corner a card looks from. In the scene the piece is drawn as it is in the world
 * (terrain/craftMaterial.ts), never from this.
 */

import type { ToyGeometry } from '../blueprint/toyModel'
import { faceLight } from '../blueprint/prizeViews'
import { skyAt } from '../ships/skiff/sky'
import { BYTES, EMIT_SCALE, FLOATS, type CraftFacets } from './craft/kit'
import { onePiece } from './craft/one'

/** The way a card's corner view looks from, in cyberspace axes, and the lab's key light. */
const FROM = [0.5774, 0.5774, -0.5774]
const KEY = [-0.5016, 0.622, -0.6019]

/** What a mirror shows in a direction (cyberspace axes), as the shader works it out, dark ground under the horizon. */
function mirror(x: number, y: number, z: number, rough: number, chrome: boolean): [number, number, number] {
  const c = [0, 0, 0]
  skyAt(x, y, -z, rough, c)
  if (chrome) {
    const horizon = y > 0 ? Math.exp(-y / 0.055) : 0, bar = 0.6 * Math.exp(-(((y - 0.6) / 0.03) ** 2))
    return y > 0 ? [0.06 + 1.3 * horizon + bar + c[0], 0.08 + 1.36 * horizon + bar + c[1], 0.14 + 1.5 * horizon + bar + c[2]] : [0.03, 0.033, 0.04]
  }
  const k = 0.7 * Math.pow(Math.max((x * KEY[0] + y * KEY[1] + z * KEY[2]) * 0.5 + 0.5, 0), 9 - 6 * rough) * (0.8 - 0.35 * rough), g = Math.min(1, Math.max(0, (0.03 - y) / (0.13 + 0.35 * rough))) * 0.85
  return [0.6 * c[0] + 0.46 * k, 0.6 * c[1] + 0.52 * k, 0.6 * c[2] + 0.64 * k].map((v, i) => v * (1 - g) + 0.2 * [0.2, 0.215, 0.24][i] * g) as [number, number, number]
}

const shapes = new Map<number, ToyGeometry>()

/** The shape of a material in render axes, as the missiles' dart is (lib/swarm/missileModel.ts); null for any other block. */
export function materialShape(id: number): ToyGeometry | null {
  const had = shapes.get(id)
  if (had) return had
  const p = onePiece(id)
  if (!p) return null
  const positions: number[] = [], colors: number[] = [], index: number[] = []
  const take = (f: CraftFacets, glass: boolean): void => {
    const first = positions.length / 3, n = f.floats.length / FLOATS
    for (let i = 0; i < n; i++) positions.push(f.floats[i * FLOATS] - 0.5, f.floats[i * FLOATS + 1] - 0.5, 0.5 - f.floats[i * FLOATS + 2])
    const at = (i: number): [number, number, number] => [f.floats[i * FLOATS], f.floats[i * FLOATS + 1], f.floats[i * FLOATS + 2]]
    const seen = new Set<number>()
    for (let t = 0; t < f.indices.length; t += 3) {
      const tri = [f.indices[t], f.indices[t + 1], f.indices[t + 2]], [a, b, c] = tri.map(at)
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
      let m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const l = Math.hypot(m[0], m[1], m[2]) || 1, s = m[0] * FROM[0] + m[1] * FROM[1] + m[2] * FROM[2] < 0 ? -1 / l : 1 / l
      m = m.map((q) => q * s)
      const d = m[0] * FROM[0] + m[1] * FROM[1] + m[2] * FROM[2]
      const o = tri[0] * BYTES, tint = [f.bytes[o] / 255, f.bytes[o + 1] / 255, f.bytes[o + 2] / 255], rough = f.bytes[o + 3] / 255, emit = f.bytes[o + 4] / EMIT_SCALE
      const mir = mirror(2 * d * m[0] - FROM[0], 2 * d * m[1] - FROM[1], 2 * d * m[2] - FROM[2], glass ? 0.05 : rough, f.bytes[o + 6] > 153 && !glass)
      const gray = mir[0] * 0.3 + mir[1] * 0.5 + mir[2] * 0.2, light = faceLight(a, b, c)
      const rgb = tint.map((q, i) => {
        const lit = glass ? 0.02 + 0.03 * i + (gray * 0.4 + mir[i] * 0.6) * (0.25 + 0.75 * (1 - d) ** 4) : (gray * 0.7 + mir[i] * 0.3) * q * 0.82 * (1 - Math.min(1, emit * 1.5)) + q * emit * 0.8 + 0.012
        // Encoded for a screen, and lifted by what the card's own light will take away.
        return Math.min(1, Math.pow(Math.min(1, lit * 2.6), 1 / 2.2) / light)
      })
      for (const q of tri) { index.push(first + q); if (!seen.has(q)) { seen.add(q); colors[3 * (first + q)] = rgb[0]; colors[3 * (first + q) + 1] = rgb[1]; colors[3 * (first + q) + 2] = rgb[2] } }
    }
  }
  take(p.solid, false)
  take(p.glass, true)
  const made: ToyGeometry = { positions: new Float32Array(positions), colors: new Float32Array(colors), index }
  shapes.set(id, made)
  return made
}
