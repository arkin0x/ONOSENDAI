/**
 * recipeSearch.test.ts - the search behind the warning before a wasted smash, on recipes bigger than any the game has
 * yet: up to 16 cells a side and hundreds of blocks. How the allowed faults grow, that they are found, and that a look
 * stays cheap, counted in blocks read rather than in time.
 */

import { describe, expect, it } from 'vitest'
import { arrangementFrom } from '../arrangement'
import { cellAt, type Arrangement } from '../format'
import { extraMax, faultsMax, faultsMaxTouching, findRecipe, posesOf, recipeSet, type Fit } from '../recipeSearch'

type B = readonly [number, number, number, number]
type Read = (x: number, y: number, z: number) => number
let seed = 0x51f15e
const rnd = (n: number): number => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; return seed % n }

const blocksOf = (a: Arrangement): B[] => [...a.cells].flatMap((id, i) => (id ? [[...cellAt(a.size, i), id] as unknown as B] : []))
const arr = (b: ReadonlyArray<B>): Arrangement => arrangementFrom(b.map(([x, y, z, id]) => ({ at: [x, y, z], id })))!

/** A ship-like recipe `s` cells a side: a hollow hull, the same left and right, in five kinds, with a rare heart. */
function hull(s: number): Arrangement {
  const out: B[] = []
  const c = (s - 1) / 2
  for (let x = 0; x < s; x++) for (let y = 0; y < s; y++) for (let z = 0; z < s; z++) {
    const r = Math.hypot(x - c, (y - c) * 1.2, z - c)
    if (r > c + 0.3 || r <= c - 1) continue
    out.push([x, y, z, y > s * 0.7 ? 14 : z < s / 3 ? 12 : Math.abs(x - c) < 1 ? 6 : y < s / 3 ? 2 : 5])
  }
  out.push([Math.floor(c), Math.floor(c), 1, 196])
  return arr(out)
}
const BIG = hull(16)
const big = blocksOf(BIG)
const SET = recipeSet([hull(9), hull(12), BIG])

const reader = (b: ReadonlyArray<B>, ground: Read = () => 0): { read: Read; natural: (x: number, y: number, z: number) => boolean; reads: { n: number } } => {
  const m = new Map(b.map(([x, y, z, id]) => [`${x},${y},${z}`, id]))
  const reads = { n: 0 }
  return { read: (x, y, z) => { reads.n++; return m.get(`${x},${y},${z}`) ?? ground(x, y, z) }, natural: (x, y, z) => !m.has(`${x},${y},${z}`) && ground(x, y, z) !== 0, reads }
}
const at = (b: B): [number, number, number] => [b[0], b[1], b[2]]
const wrongAt = (b: ReadonlyArray<B>, n: number): B[] => { const w = new Set<number>(); while (w.size < n) w.add(rnd(b.length)); return b.map((c, i) => (w.has(i) ? [c[0], c[1], c[2], 60] as const : c)) }

describe('how many faults still read as the recipe', () => {
  it('a third of a small one, then as the square root: never fewer than the rule for five and seven blocks gave up to 27', () => {
    expect([4, 5, 7, 16, 22, 27, 46, 100, 300].map(faultsMax)).toEqual([1, 1, 2, 5, 7, 8, 10, 16, 27])
    expect([4, 5, 7, 16, 22, 27, 46, 100, 300].map(faultsMaxTouching)).toEqual([0, 0, 0, 3, 5, 6, 8, 14, 25])
    expect([3, 4, 5, 7, 16, 46, 300].map(extraMax)).toEqual([2, 3, 3, 3, 4, 11, 75])
  })
})

describe('a recipe 16 cells a side', () => {
  it('is hundreds of blocks', () => {
    expect(BIG.size).toEqual([16, expect.any(Number), 16])
    expect(big.length).toBeGreaterThan(400)
  })

  it('built right, nothing; turned any way, turned; as many faults as allowed, all of them; one more, nothing', () => {
    const max = faultsMax(big.length)
    expect(findRecipe(reader(big).read, at(big[0]), undefined, SET)).toBe('right')
    for (const pose of posesOf(BIG)) {
      const b = pose.blocks as B[]
      const fit = findRecipe(reader(b).read, at(b[b.length - 1]), undefined, SET)
      if (pose.turned) expect(fit).toMatchObject({ recipe: 2, turned: true, wrong: [], missing: 0, touching: null })
      const w = wrongAt(b, max)
      expect((findRecipe(reader(w).read, at(w[0]), undefined, SET) as Fit).wrong).toHaveLength(max)
    }
    const over = wrongAt(big, max + 1)
    expect(findRecipe(reader(over).read, at(over[0]), undefined, SET)).toBeNull()
  })

  it('on the ground: touching the ground, from any block', () => {
    const w = reader(big, (_x, y) => (y < 0 ? 5 : 0))
    for (const i of [0, 100, big.length - 1]) expect(findRecipe(w.read, at(big[i]), w.natural, SET)).toMatchObject({ recipe: 2, turned: false, touching: 'ground', missing: 0 })
  })
})

describe('a look stays cheap', () => {
  it('digging plain ground reads the 125 cells round the hit and no more', () => {
    const w = reader([], (_x, y) => (y < 0 ? 5 : 0))
    expect(findRecipe(w.read, [0, -1, 0], w.natural, SET)).toBeNull()
    expect(w.reads.n).toBeLessThanOrEqual(125)
  })

  it('an endless placed floor of a recipe\'s own block stops at the most a recipe holds', () => {
    const w = reader([], (_x, y) => (y < 0 ? 5 : 0))
    expect(findRecipe(w.read, [0, -1, 0], undefined, SET)).toBeNull()
    expect(w.reads.n).toBeLessThan(41 ** 3 / 8)
  })

  it('no cell within 20 of the hit is read twice, however many orientations are tried', () => {
    const b = wrongAt(posesOf(BIG)[5].blocks as B[], 4)
    const { read } = reader(b)
    const asked = new Map<string, number>()
    const fit = findRecipe((x, y, z) => { const k = `${x},${y},${z}`; asked.set(k, (asked.get(k) ?? 0) + 1); return read(x, y, z) }, at(b[0]), undefined, SET)
    expect(fit).toMatchObject({ recipe: 2, turned: true })
    const near = [...asked].filter(([k]) => k.split(',').every((v, a) => Math.abs(Number(v) - b[0][a]) <= 20))
    expect(near.length).toBeGreaterThan(big.length)
    expect(near.filter(([, n]) => n > 1)).toEqual([])
  })
})
