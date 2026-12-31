/**
 * wellCrags.test.ts - a wild gravity well's cracked surface (scene/wellCrags.ts; owner, 2026-12-26: "random crags
 * instead of nice orderly lines and instead of blue, glows will have orange or red glows"): the shader text is whole
 * and keeps the phones' rules, a well's crags are its own and the same every time, and no edge of the lattice's cube
 * shows. That a phone's driver compiles it, that every pixel is a number and what it looks like are checked on a real
 * drawing: scripts/wild-crags-shots.mjs.
 */
import { describe, expect, it } from 'vitest'
import { coreFragment } from '../wellCore'
import { WELL_SURFACE } from '../wellSurface'
import {
  CRAG_CELL, CRAG_CROSS, CRAG_DROP, CRAG_ROOM, CRAG_SEEDS, CRAG_SEED_STEPS, CRAG_SLANT, EMBER_ORANGE, EMBER_RED, RIFT_CELLS,
  WELL_CRAGS, WELL_CRAGS_LATTICE, cragEdge, cragHash, cragSeed, cragsOf,
} from '../wellCrags'

const count = (s: string, c: string): number => s.split(c).length - 1
const IDS = ['12:3,7,-2:xy', '12:-9,4,11:yz', '14:1,-6,2:xz', '16:0,0,0:xy', 'near:12:3,7,-2:xy@1,2,3']
const SIZES = [4, 8, 16, 32, 64, 128, 256]

describe('the shader text', () => {
  const whole = coreFragment(WELL_CRAGS)
  it('is a whole surface for the core\'s shader, in the place of a placed well\'s', () => {
    expect(WELL_CRAGS).toContain('void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {')
    expect(count(whole, 'void wellSurface(')).toBe(1)
    expect(count(whole, 'uniform vec4 uCrag;')).toBe(1)
    for (const [a, b] of [['{', '}'], ['(', ')']]) expect(count(whole, a)).toBe(count(whole, b))
    expect(whole).not.toContain('${')
    expect(whole).not.toContain('NaN')
    expect(whole).not.toContain('undefined')
    // Every function it calls is in it.
    for (const fn of ['wsHash3', 'wsFlat', 'wsMarks', 'cgSeg', 'cgStroke', 'cgInk', 'cgLine', 'cgEdge', 'cgLink', 'cgCrags']) expect(count(whole, `${fn}(`)).toBeGreaterThanOrEqual(2)
    // Nothing else of the core changes: the same shader round it as a placed core's.
    const round = (s: string, surface: string): string => s.replace(surface, '')
    expect(round(whole, WELL_CRAGS)).toBe(round(coreFragment(WELL_SURFACE), WELL_SURFACE))
  })

  it('keeps the phones\' rules: no pow, square root or trigonometry, no derivative, nothing divided by what may be nothing', () => {
    const own = WELL_CRAGS.slice(WELL_CRAGS.indexOf('uniform vec4 uCrag;'))
    for (const banned of ['pow(', ' sqrt(', '(sqrt(', 'sin(', 'cos(', 'tan(', 'acos(', 'normalize(', 'length(', 'dFdx', 'dFdy', 'fwidth', 'uTime']) expect(own, banned).not.toContain(banned)
    for (const m of own.matchAll(/inversesqrt\(([^;]{0,12})/g)) expect(m[1].startsWith('max(') || m[1].startsWith('1.0 + '), m[0]).toBe(true)
    // In the networks every division is by max(..., something above 0); in wellSurface by a number held above 0 just before.
    const code = WELL_CRAGS_LATTICE.replace(/\/\/[^\n]*/g, '')
    for (const m of code.matchAll(/\/ ([^;]{0,6})/g)) expect(m[1].startsWith('max(') || m[1] === 'count', m[0]).toBe(true)
    // A count is never under 1: the callers see to it.
    expect(own).toContain('float rifts = clamp(uCrag.x, 1.0, 64.0);')
    expect(own).toContain('mix(rifts, max(uCrag.y, 1.0), close)')
    // One network to a pixel: the whole of it is worked out in one place.
    expect(count(own, 'cgCrags(')).toBe(2)
    expect(own).toContain('float unit = max(uLattice.x, 0.5) * ')
    expect(own).toContain('float aa = max(px, 1e-5);')
    for (const m of own.matchAll(/smoothstep\(([0-9.]+), ([0-9.]+),/g)) expect(Number(m[1])).toBeLessThan(Number(m[2]))
  })

  it('glows ember, orange to red, and nowhere cyan', () => {
    for (const c of [EMBER_RED, EMBER_ORANGE]) { expect(c[0]).toBe(1); expect(c[1]).toBeLessThan(0.5); expect(c[2]).toBeLessThan(0.1) }
    expect(WELL_CRAGS_LATTICE).not.toMatch(/vec3\(0\.1, 0\.82, 1\.0\)/)
  })
})

describe('a well\'s own number', () => {
  it('is the same for the same id, every time, and one of CRAG_SEEDS', () => {
    for (const id of IDS) {
      const s = cragSeed(id)
      expect(cragSeed(id)).toBe(s)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThan(CRAG_SEEDS / CRAG_SEED_STEPS)
      expect(Number.isInteger(s * CRAG_SEED_STEPS)).toBe(true)
      expect(cragsOf(id, 32)).toEqual(cragsOf(id, 32))
    }
  })

  it('differs from well to well: a thousand wells in a row, hardly two alike', () => {
    const seen = new Set<number>()
    for (let i = 0; i < 1000; i++) seen.add(cragSeed(`12:${i},7,-2:xy`))
    expect(seen.size).toBeGreaterThan(970)
    expect(new Set(IDS.map(cragSeed)).size).toBe(IDS.length)
  })

  it('a core\'s counts are whole and its own; the finer crags only where there is room between the rifts', () => {
    for (const id of IDS) for (const rc of SIZES) {
      const [rifts, crags, share, seed] = cragsOf(id, rc)
      expect(RIFT_CELLS).toContain(rifts)
      expect(Number.isInteger(crags)).toBe(true)
      expect(crags).toBe(Math.max(1, Math.floor((rc * Math.PI) / 2 / CRAG_CELL + 0.5)))
      expect(share).toBe(crags / rifts >= CRAG_ROOM ? 1 : 0)
      expect(seed).toBe(cragSeed(id))
      if (rc <= 16) expect(share).toBe(0)
      if (rc >= 32) expect(share).toBe(1)
    }
    expect(new Set(Array.from({ length: 200 }, (_, i) => cragsOf(`14:${i},0,0:xz`, 32)[0])).size).toBe(RIFT_CELLS.length)
  })
})

/** Every edge of a face of `n` cells: what crosses it. */
function network(face: number, salt: number, n: number): string {
  const out: string[] = []
  for (const way of [0, 1] as const) for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    if ((way === 0 && y === n) || (way === 1 && x === n)) continue
    const e = cragEdge(x, y, way, face, salt, n)
    out.push(`${e.on ? 1 : 0}:${e.at.toFixed(4)}:${e.slant.toFixed(4)}:${e.number.toFixed(4)}`)
  }
  return out.join(' ')
}

describe('the network', () => {
  it('the hash is the shader\'s: three numbers from 0 up to 1, the same each time', () => {
    for (const [x, y, z] of [[0, 0, 0], [3, 7, 135.83], [79, 79, 520.1], [1, 0, -9.2]]) {
      const h = cragHash(x, y, z)
      expect(cragHash(x, y, z)).toEqual(h)
      for (const v of h) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1) }
    }
  })

  it('is the same for the same well, and another for another well, on every face', () => {
    const [a, b] = [cragSeed(IDS[0]), cragSeed(IDS[1])]
    for (const face of [1, 2, 3, -1, -2, -3]) {
      expect(network(face, a, 5)).toBe(network(face, a, 5))
      expect(network(face, a, 5)).not.toBe(network(face, b, 5))
    }
    expect(network(1, a, 5)).not.toBe(network(2, a, 5))
  })

  it('a crossing stays inside its edge, slants no more than it may, and about CRAG_DROP of them carry no crag', () => {
    let all = 0, none = 0
    for (const id of IDS) for (let y = 0; y < 40; y++) for (let x = 1; x < 40; x++) {
      const e = cragEdge(x, y, 0, 2, cragSeed(id), 40)
      expect(e.at).toBeGreaterThanOrEqual(0.5 - CRAG_CROSS / 2)
      expect(e.at).toBeLessThanOrEqual(0.5 + CRAG_CROSS / 2)
      expect(Math.abs(e.slant)).toBeLessThanOrEqual(CRAG_SLANT)
      all++
      if (!e.on) none++
    }
    expect(none / all).toBeGreaterThan(CRAG_DROP - 0.04)
    expect(none / all).toBeLessThan(CRAG_DROP + 0.04)
  })

  it('three crags meet at a node, never four in a cross: a node goes up or down, not both', () => {
    for (const id of IDS) for (let y = 1; y < 9; y++) for (let x = 0; x < 10; x++) {
      const s = cragSeed(id)
      expect(cragEdge(x, y, 1, -3, s, 10).on && cragEdge(x, y + 1, 1, -3, s, 10).on && y + 1 < 10).toBe(false)
    }
  })

  it('no edge of the cube shows: across a face\'s own edge both faces read the same crossing, and it crosses square', () => {
    const n = 6
    let on = 0, all = 0
    for (const id of IDS) for (const face of [1, 2, 3, -1, -2, -3]) for (const way of [0, 1] as const) for (const line of [0, n]) for (let k = 0; k < n; k++) {
      const s = cragSeed(id)
      const mine = way === 0 ? cragEdge(line, k, 0, face, s, n) : cragEdge(k, line, 1, face, s, n)
      // The face over that rim, and where this face is on it: the same place along the edge (scene/wellCore.ts latticeAt).
      const other = (((Math.abs(face) - 1 + 1 + way) % 3) + 1) * (line === 0 ? -1 : 1)
      const back = ([0, 1] as const).find((w) => ((Math.abs(other) - 1 + 1 + w) % 3) + 1 === Math.abs(face))!
      const theirLine = face < 0 ? 0 : n
      const theirs = back === 0 ? cragEdge(theirLine, k, 0, other, s, n) : cragEdge(k, theirLine, 1, other, s, n)
      expect(theirs).toEqual(mine)
      expect(mine.slant).toBe(0)
      all++
      if (mine.on) on++
    }
    // And they are as cracked as the rest: neither every crossing nor none.
    expect(on / all).toBeGreaterThan(0.6)
    expect(on / all).toBeLessThan(0.9)
  })
})
