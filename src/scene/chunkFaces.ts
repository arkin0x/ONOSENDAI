/**
 * chunkFaces.ts - a chunk's mesh draws only the ways of facing that can be seen from the camera.
 *
 * Every face of a chunk that looks toward -x is seen only from a place with a smaller x than it has. So from past the
 * chunk's high x side none of them is, whatever way the camera turns: the GPU throws each away, but only after working
 * out its four corners. A chunk has six ways of facing and, seen from outside, at most three of them to show (four or
 * five when it stands level with you): the rest are left out of the draw. The picture is the same one, for about a third
 * fewer triangles sent.
 *
 * How: the mesh lists its faces way by way (lib/terrain/mesh.ts `faces`). They are laid out here so that whatever is
 * seen lies in at most two runs: down and up, then round the sides with the first two sides written again at the end,
 * so that any neighbouring two or three of the four are one run.
 *
 * A render from another camera (a portal's window, a well's mirror) needs them all: withEveryFace, which
 * terrain/terrainMaterial.ts withEverySeam calls.
 */

import type { BufferGeometry } from 'three'

/** The order they are laid in: -y, +y, then -x, -z, +x, +z and -x, -z again (indices into mesh.ts's -x, +x, -y, +y, -z, +z). */
const LAID = [2, 3, 0, 4, 1, 5, 0, 4] as const
/** Blocks of slack for the camera: the scene may move it a frame after it is asked. */
export const FACE_SLACK = 2

export interface Faces { geometry: BufferGeometry; /** Where each of LAID starts, and the end. */ starts: number[]; /** Where the first six end: all of them once. */ all: number; code: number }

const known = new Set<Faces>()

/** The index laid out as above, from one with its faces in mesh.ts's order. */
export function layFaces(indices: Uint32Array, faces: readonly number[]): { indices: Uint32Array; starts: number[]; all: number } {
  const from: number[] = [0]
  for (const n of faces) from.push(from[from.length - 1] + n)
  const starts = [0]
  for (const f of LAID) starts.push(starts[starts.length - 1] + faces[f])
  const out = new Uint32Array(starts[LAID.length])
  LAID.forEach((f, i) => out.set(indices.subarray(from[f], from[f + 1]), starts[i]))
  return { indices: out, starts, all: starts[6] }
}

/** Which side of a chunk's slab the camera is on, an axis: 0 below its low side, 2 past its high side, 1 level with it. */
const side = (eye: number, low: number): number => (eye < low - FACE_SLACK ? 0 : eye > low + 32 + FACE_SLACK ? 2 : 1)

/** The runs of LAID to draw for a camera on these sides: [first, one past the last] each. */
export function runsFor(sx: number, sy: number, sz: number): Array<[number, number]> {
  // Below: the faces looking down are seen; past the top: those looking up; level: both.
  const y: [number, number] = sy === 0 ? [0, 1] : sy === 2 ? [1, 2] : [0, 2]
  // Round the sides from 2: -x, -z, +x, +z, -x, -z.
  const s: [number, number] =
    sx === 1 && sz === 1 ? [2, 6]
      : sx === 1 ? (sz === 0 ? [2, 5] : [4, 7])
        : sz === 1 ? (sx === 0 ? [5, 8] : [3, 6])
          : sx === 0 ? (sz === 0 ? [2, 4] : [5, 7])
            : sz === 0 ? [3, 5] : [4, 6]
  return y[1] === s[0] ? [[y[0], s[1]]] : [y, s]
}

/** Keep a chunk's geometry for faceTo; let it go with dropFaces. */
export function keepFaces(geometry: BufferGeometry, starts: number[], all: number): Faces {
  const f = { geometry, starts, all, code: -1 }
  geometry.clearGroups(); geometry.addGroup(0, all, 0)
  known.add(f)
  return f
}
export function dropFaces(f: Faces): void { known.delete(f) }

/** Draw only what the camera at `eye` (cs offsets, blocks; null: everything) can see of the chunk at `off`. */
export function faceTo(f: Faces, off: readonly number[], eye: readonly number[] | null): void {
  const code = eye ? side(eye[0], 32 * off[0]) + 3 * side(eye[1], 32 * off[1]) + 9 * side(eye[2], 32 * off[2]) : 13
  if (code === f.code) return
  f.code = code
  f.geometry.clearGroups()
  for (const [a, b] of runsFor(code % 3, Math.floor(code / 3) % 3, Math.floor(code / 9))) if (f.starts[b] > f.starts[a]) f.geometry.addGroup(f.starts[a], f.starts[b] - f.starts[a], 0)
}

/** Runs `draw` with every face drawn: for a render from another camera. */
export function withEveryFace<T>(draw: () => T): T {
  const held: Array<[Faces, BufferGeometry['groups']]> = []
  for (const f of known) { held.push([f, f.geometry.groups]); f.geometry.groups = [{ start: 0, count: f.all, materialIndex: 0 }] }
  try { return draw() } finally { for (const [f, g] of held) f.geometry.groups = g }
}
