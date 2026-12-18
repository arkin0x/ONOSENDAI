/**
 * auroraModel.ts - the Aurora's toy (scene/PrizeToys.tsx): the crystal its stone is in the world (scene/AuroraSky.tsx
 * AuroraStones), a tall six-sided crystal with a small one at its foot, deep in the Aurora's own violet and paling to
 * its tip. Made in code, as the beacon flare's is (lib/flare/flareModel.ts): nothing read, nothing fetched.
 */

import type { ShardModel, ShardVertex } from 'sno-core/shards'
import { DEFAULT_AURORA_COLOR } from './auroraEntry'
import { rgb } from '../flare/flareModel'

type V3 = [number, number, number]

// The Aurora's violet (DEFAULT_AURORA_COLOR), lifted so the crystal reads against a dark tile and the prize's glow.
const DEEP: V3 = rgb(DEFAULT_AURORA_COLOR).map((c, i) => Math.min(1, c * 1.5 + [0.12, 0.1, 0.05][i])) as V3
const PALE: V3 = [0.93, 0.91, 1]
const FOOT: V3 = [0.2, 0.15, 0.55]

/** A six-sided bipyramid: its tip at `top`, its girdle `r` across at `girdle`, its foot at `foot`, leaning by `lean`. */
function crystal(v: ShardVertex[], f: V3[], at: V3, top: number, girdle: number, foot: number, r: number, lean: [number, number]): void {
  const base = v.length
  const tilt = (y: number): [number, number] => [at[0] + lean[0] * y, at[2] + lean[1] * y]
  const [tx, tz] = tilt(top)
  v.push({ p: [tx, at[1] + top, tz], c: PALE })
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const [gx, gz] = tilt(girdle)
    v.push({ p: [gx + r * Math.cos(a), at[1] + girdle, gz + r * Math.sin(a)], c: DEEP })
  }
  const [fx, fz] = tilt(foot)
  v.push({ p: [fx, at[1] + foot, fz], c: FOOT })
  for (let i = 0; i < 6; i++) {
    const a = base + 1 + i
    const b = base + 1 + ((i + 1) % 6)
    f.push([base, b, a])
    f.push([base + 7, a, b])
  }
}

let made: ShardModel | null = null

/** The Aurora's toy, made once. */
export function auroraModel(): ShardModel {
  if (made) return made
  const v: ShardVertex[] = []
  const f: V3[] = []
  crystal(v, f, [0, 0, 0], 5, 1.4, -1.2, 1.1, [0, 0])
  crystal(v, f, [1.5, -0.6, 0.5], 2.4, 0.6, -0.4, 0.5, [0.18, 0.06])
  made = { id: 'aurora-crystal', name: 'The Aurora', unit: -3, extent: 8, mode: 'solid', vertices: v, faces: f, up: false, spin: 0, updatedAt: 0 }
  return made
}
