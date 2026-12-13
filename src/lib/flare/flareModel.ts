/**
 * flareModel.ts - a beacon flare as an object: a slim dark stick, a road
 * flare's, with a strip glowing up each side, a chamfered collar and a lit
 * striker cap, strip and cap in its block's flare colour (lib/flare/
 * flareLook.ts; owner, 2026-12-11, of three designs). Drawn where a smash
 * left it waiting (scene/PrizeToys.tsx), in your hand (terrain/HeldFlare.tsx)
 * and in the world where it burns (scene/flarePlume.ts flareStickGeometry,
 * from the same parts). Made by code, one per colour, cached.
 *
 * Units of an eighth of a gibson (unit -3): the stick stands just under a
 * gibson tall, centred on its cell's floor so it rests on what it was put on.
 */

import type { ShardModel, ShardVertex } from 'sno-core/shards'
import { flareLook } from './flareLook'

/** What each part is painted: the dark stick, its grey foot and collar, its flare colour, or the white-hot tip. */
export type FlarePaint = 'body' | 'rim' | 'glow' | 'core'
export interface FlarePart { lo: readonly [number, number, number]; hi: readonly [number, number, number]; paint: FlarePaint }

/**
 * The stick, foot to tip, in eighths of a gibson about its cell's middle:
 * a foot, the body, the strip proud of it (on all four sides, so it reads as
 * the picked design from wherever it is seen, in the world and in the hand),
 * the collar, the striker cap and its white-hot tip.
 */
export const FLARE_PARTS: readonly FlarePart[] = [
  { lo: [-1.5, 0, -1.5], hi: [1.5, 0.5, 1.5], paint: 'rim' },
  { lo: [-1, 0.5, -1], hi: [1, 6, 1], paint: 'body' },
  { lo: [-0.35, 1, 1], hi: [0.35, 5.5, 1.12], paint: 'glow' },
  { lo: [-0.35, 1, -1.12], hi: [0.35, 5.5, -1], paint: 'glow' },
  { lo: [1, 1, -0.35], hi: [1.12, 5.5, 0.35], paint: 'glow' },
  { lo: [-1.12, 1, -0.35], hi: [-1, 5.5, 0.35], paint: 'glow' },
  { lo: [-1.25, 6, -1.25], hi: [1.25, 6.5, 1.25], paint: 'rim' },
  { lo: [-0.75, 6.5, -0.75], hi: [0.75, 7.5, 0.75], paint: 'glow' },
  { lo: [-0.35, 7.5, -0.35], hi: [0.35, 7.8, 0.35], paint: 'core' },
]

/** The stick's top, in eighths of a gibson: the plume rises from its tip (scene/flarePlume.ts PLUME_BASE). */
export const FLARE_TOP = Math.max(...FLARE_PARTS.map((p) => p.hi[1]))

const BODY: [number, number, number] = [0.09, 0.1, 0.12]
const RIM: [number, number, number] = [0.22, 0.24, 0.28]
const CORE: [number, number, number] = [1, 1, 1]

/** A part's colour, `glow` being its flare's. */
export function paintOf(paint: FlarePaint, glow: [number, number, number]): [number, number, number] {
  return paint === 'glow' ? glow : paint === 'core' ? CORE : paint === 'rim' ? RIM : BODY
}

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** The corners of a box from lo to hi (bit 0 x, bit 1 y, bit 2 z), and its six faces as two triangles each, wound outward. */
export const BOX_TRIANGLES: ReadonlyArray<readonly [number, number, number]> = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  .flatMap(([a, b, c, d]) => [[a, b, c] as const, [a, c, d] as const])

/** A box from lo to hi, wound outward, in one colour, added to `v` and `f`. */
function box(v: ShardVertex[], f: Array<[number, number, number]>, lo: readonly number[], hi: readonly number[], c: [number, number, number]): void {
  const base = v.length
  for (let i = 0; i < 8; i++) v.push({ p: [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]], c })
  for (const [a, b, cc] of BOX_TRIANGLES) f.push([base + a, base + b, base + cc])
}

const cache = new Map<number, ShardModel>()

/** The flare of `block`'s model. */
export function flareModel(block: number): ShardModel {
  const had = cache.get(block)
  if (had) return had
  const glow = rgb(flareLook(block).color)
  const v: ShardVertex[] = []
  const f: Array<[number, number, number]> = []
  for (const p of FLARE_PARTS) box(v, f, p.lo, p.hi, paintOf(p.paint, glow))
  const m: ShardModel = { id: `flare-${block}`, name: 'Beacon Flare', unit: -3, extent: 8, mode: 'solid', vertices: v, faces: f, up: false, spin: 0, updatedAt: 0 }
  cache.set(block, m)
  return m
}
