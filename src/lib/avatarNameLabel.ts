/**
 * avatarNameLabel.ts: where the name over someone's avatar goes (owner,
 * 2026-11-30: "on cyberspace tv, can we position the username label above
 * the top of the avatar's geometry? it's overlapping people with custom
 * avatars taller than 1 gibson").
 *
 * The name hung at a fixed height over the avatar's origin, 0.9 of a cell,
 * which clears the one-cell marker and sat inside any shard taller than a
 * gibson. Now a worn shape's name sits over the shape itself: the eight
 * corners of the shard's box, at the scale it is drawn, are handed to the
 * label (WorldLabel `clear`, the thing itself), which projects them through
 * the avatar's drawn group each frame (its turn and Cyberspace TV's grow
 * from a point included) and puts its lowest line LABEL_GAP_PX over the
 * highest corner on screen. Measured on screen, so a camera looking down on
 * a wide shape, whose far edge rises above its top, still sees the name
 * clear of it. The marker keeps its name where it always was.
 *
 * The box is measured once per model and kept with it (a WeakMap on the
 * shard, so a new shard or a new version of one is measured again and an
 * old one is let go); the corners at a drawn scale are kept beside it, so a
 * frame never measures or allocates anything. The points are the shard's
 * own: objects a shard places are not counted, as the avatar's size rule
 * (lib/avatar shardRadius) does not count them either.
 */

import { flatten, type ShardModel } from 'sno-core/shards'

/** Points in a frame: three numbers each. */
export type Corners = ReadonlyArray<readonly [number, number, number]>

/** How high over the marker's origin its name has always stood, render cells. */
export const NAME_OVER_MARKER = 0.9

interface Measured {
  /** The box's eight corners in model units (sno-core flatten's render frame), or null for a shard with no points. */
  box: Corners | null
  /** The last drawn scale asked for, and the corners at it. */
  k: number
  at: Corners | null
}

const measured = new WeakMap<ShardModel, Measured>()

function measure(shard: ShardModel): Measured {
  const held = measured.get(shard)
  if (held) return held
  const p = flatten(shard).positions
  let box: Corners | null = null
  if (p.length >= 3) {
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i + 2 < p.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        const v = p[i + a]
        if (v < min[a]) min[a] = v
        if (v > max[a]) max[a] = v
      }
    }
    const out: Array<[number, number, number]> = []
    for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z])
    box = out
  }
  const m: Measured = { box, k: NaN, at: null }
  measured.set(shard, m)
  return m
}

/** A shard's box as its eight corners, model units: measured once per model. Null with no points. */
export function shardCorners(shard: ShardModel): Corners | null {
  return measure(shard).box
}

/**
 * What a name over an avatar keeps clear of: its box's corners at the scale
 * its mesh is drawn (AvatarShape's `draw.mesh`), in the frame of the group
 * that holds that mesh, for WorldLabel's `clear`. Null when the marker is
 * drawn (no shard, a shard with no points, or one shrunk to the marker),
 * whose name keeps NAME_OVER_MARKER. The same array while the scale holds.
 */
export function avatarNamePoints(shard: ShardModel | null, draw: { mesh: number } | 'marker'): Corners | null {
  if (!shard || draw === 'marker') return null
  const m = measure(shard)
  if (!m.box) return null
  if (m.k !== draw.mesh) {
    const k = draw.mesh
    m.k = k
    m.at = m.box.map(([x, y, z]) => [x * k, y * k, z * k] as const)
  }
  return m.at
}
