/**
 * flareModel.ts - a beacon flare as an object: a short dark canister with a
 * band and a cap in its block's flare colour (lib/flare/flareLook.ts). Drawn
 * where a smash left it waiting (scene/PrizeToys.tsx) and in the world where
 * it burns (scene/Flares.tsx). Made by code, one per colour, cached.
 *
 * Units of an eighth of a gibson (unit -3): the canister stands about half a
 * gibson tall, centred on its cell's floor so it rests on what it was put on.
 */

import type { ShardModel, ShardVertex } from 'sno-core/shards'
import { flareLook } from './flareLook'

const BODY: [number, number, number] = [0.09, 0.1, 0.12]
const RIM: [number, number, number] = [0.22, 0.24, 0.28]

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** A box from lo to hi, wound outward, in one colour, added to `v` and `f`. */
function box(v: ShardVertex[], f: Array<[number, number, number]>, lo: number[], hi: number[], c: [number, number, number]): void {
  const base = v.length
  for (let i = 0; i < 8; i++) v.push({ p: [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]], c })
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  for (const [a, b, cc, d] of quads) f.push([base + a, base + b, base + cc], [base + a, base + cc, base + d])
}

const cache = new Map<number, ShardModel>()

/** The flare of `block`'s model. */
export function flareModel(block: number): ShardModel {
  const had = cache.get(block)
  if (had) return had
  const look = flareLook(block)
  const glow = rgb(look.color)
  const v: ShardVertex[] = []
  const f: Array<[number, number, number]> = []
  // Foot, body, band, body, cap: 4 units across (half a gibson), 4.5 tall.
  box(v, f, [-2, 0, -2], [2, 1, 2], RIM)
  box(v, f, [-1, 1, -1], [1, 2, 1], BODY)
  box(v, f, [-1, 2, -1], [1, 3, 1], glow)
  box(v, f, [-1, 3, -1], [1, 4, 1], BODY)
  box(v, f, [-1, 4, -1], [1, 5, 1], glow)
  const m: ShardModel = { id: `flare-${block}`, name: 'Beacon Flare', unit: -3, extent: 8, mode: 'solid', vertices: v, faces: f, up: false, spin: 0, updatedAt: 0 }
  cache.set(block, m)
  return m
}
