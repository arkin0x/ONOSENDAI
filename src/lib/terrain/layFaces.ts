/** layFaces.ts - a chunk's index laid out so that what is seen of it is one or two runs (scene/chunkFaces.ts says why). */

/** The order they are laid in: -y, +y, then -x, -z, +x, +z and -x, -z again (indices into mesh.ts's -x, +x, -y, +y, -z, +z). */
const LAID = [2, 3, 0, 4, 1, 5, 0, 4] as const

/** The index laid out so, from one with its faces in mesh.ts's order. */
export function layFaces(indices: Uint32Array, faces: readonly number[]): { indices: Uint32Array; starts: number[]; all: number } {
  const from: number[] = [0]
  for (const n of faces) from.push(from[from.length - 1] + n)
  const starts = [0]
  for (const f of LAID) starts.push(starts[starts.length - 1] + faces[f])
  const out = new Uint32Array(starts[LAID.length])
  LAID.forEach((f, i) => out.set(indices.subarray(from[f], from[f + 1]), starts[i]))
  return { indices: out, starts, all: starts[6] }
}
