/**
 * builds.ts - what the limits on crafted pieces are measured against (limits.test.ts): builds somebody would make, which
 * must keep every shape, and chunks filled to cost as much as they can.
 */

import { CHROME, COIL, fieldOf, GLASS, HULL, LENS, STRUT, THRUSTER, type CraftField } from '../cells'
import type { V } from '../kit'

export type Read = (x: number, y: number, z: number) => number
type Box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number) => void
const cells = (fill: (box: Box) => void): Map<string, number> => {
  const m = new Map<string, number>()
  fill((x0, y0, z0, x1, y1, z1, v) => { for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { if (v) m.set(`${x},${y},${z}`, v); else m.delete(`${x},${y},${z}`) } })
  return m
}

/** The designer's gateway, of all seven materials (scripts/materials-look-shots.mjs). */
export const GATE = cells((box) => {
  box(-5, 0, -3, 5, 0, 2, HULL)
  box(-5, 1, -3, 5, 7, -3, HULL); box(-1, 1, -3, 1, 5, -3, 0); box(-5, 7, -3, -5, 7, -3, 0); box(5, 7, -3, 5, 7, -3, 0)
  box(-2, 1, -3, -2, 6, -3, CHROME); box(2, 1, -3, 2, 6, -3, CHROME); box(-2, 6, -3, 2, 6, -3, CHROME)
  for (const s of [-1, 1]) { box(Math.min(3 * s, 4 * s), 2, -3, Math.max(3 * s, 4 * s), 4, -3, GLASS); box(Math.min(3 * s, 4 * s), 5, -3, Math.max(3 * s, 4 * s), 5, -3, LENS) }
  box(-1, 8, -3, 1, 8, -3, COIL); box(0, 8, -3, 0, 8, -3, 193); box(0, 9, -3, 0, 9, -3, STRUT)
  for (const x of [-5, 5]) box(x, 1, -2, x, 4, 0, HULL)
  box(-4, 1, -2, -2, 1, -2, COIL); box(2, 1, -2, 4, 1, -2, COIL); box(-2, 0, 2, 2, 0, 2, LENS)
  box(6, 1, -3, 9, 3, -3, STRUT); box(7, 1, 0, 9, 1, 1, THRUSTER)
  box(-3, 1, 3, -3, 1, 6, CHROME); box(3, 1, 3, 3, 1, 6, CHROME)
  for (const x of [-6, 6]) { box(x, 1, 5, x, 3, 5, STRUT); box(x, 4, 5, x, 4, 5, LENS) }
  box(0, 1, 6, 0, 1, 6, HULL); box(-5, 1, 7, -5, 1, 7, GLASS)
})
/** Ten of them: five across, two deep. */
export const TOWN = new Map([0, 1, 2, 3, 4].flatMap((i) => [0, 1].flatMap((j) => [...GATE].map(([k, v]): [string, number] => { const [x, y, z] = k.split(',').map(Number); return [`${x + 18 * i - 36},${y},${z - 16 * j}`, v] }))))

/** A ship's hangar, about 4,000 pieces: a hull with a lit floor, ribs, glass, a truss under the roof and a bank of engines, and a ship half built in it. */
export const HANGAR = cells((box) => {
  box(-20, 0, -14, 19, 0, 13, HULL); box(-20, 1, -14, 19, 10, -14, HULL); box(-20, 1, -14, -20, 10, 13, HULL); box(19, 1, -14, 19, 10, 13, HULL); box(-20, 11, -14, 19, 11, 13, HULL)
  for (let x = -18; x < 19; x += 6) { box(x, 1, -13, x, 10, -13, CHROME); box(x + 2, 4, -14, x + 3, 7, -14, GLASS); box(x, 0, -12, x, 0, 12, LENS) }
  for (let z = -12; z < 13; z += 6) { box(-19, 10, z, 18, 10, z, STRUT); for (let x = -18; x < 19; x += 3) box(x, 9, z, x, 9, z, STRUT); box(-19, 8, z, 18, 8, z, STRUT) }
  for (const x of [-19, 18]) box(x, 2, -12, x, 2, 12, COIL)
  box(-6, 3, -6, 5, 5, 6, HULL); box(-5, 4, -5, 4, 4, 5, 0); box(-3, 3, 7, 2, 5, 9, HULL); box(-1, 4, 10, 0, 4, 12, CHROME); box(-4, 6, -2, 3, 6, 3, GLASS); box(-5, 3, -7, 4, 5, -7, THRUSTER)
  for (const x of [-5, 4]) for (const z of [-5, 5]) box(x, 1, z, x, 2, z, STRUT)
})

export const readOf = (m: ReadonlyMap<string, number>): Read => (x, y, z) => m.get(`${x},${y},${z}`) ?? 0
/** The chunks a build stands in, each as its field, with the build's origin 16 cells into its first chunk. */
export function chunksOf(m: ReadonlyMap<string, number>): CraftField[] {
  const seen = new Set<string>()
  for (const k of m.keys()) seen.add(k.split(',').map((v) => Math.floor((Number(v) + 16) / 32)).join(','))
  const read = readOf(m)
  return [...seen].sort().map((k) => { const o = k.split(',').map((v) => 32 * Number(v) - 16); return fieldOf(32, o.map((v) => v & 255) as V, (x, y, z) => read(x + o[0], y + o[1], z + o[2])) })
}

/** A chunk, and every neighbour, of nothing else. */
export const full = (id: number): CraftField => fieldOf(32, [0, 0, 0], () => id)
/** Every other cell: nothing hides anything. */
export const checkered = (id: number): CraftField => fieldOf(32, [0, 0, 0], (x, y, z) => ((x + y + z) & 1 ? id : 0))
/** Any of the seven, a glowing block or nothing, anywhere. */
export function jumble(seed: number, some = 0.8): CraftField {
  let s = seed
  const next = (): number => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x80000000 }
  const ids = [HULL, CHROME, GLASS, STRUT, COIL, THRUSTER, LENS, 42]
  return fieldOf(32, [seed & 255, 7, 200], () => (next() < some ? ids[Math.floor(next() * ids.length)] : 0))
}
