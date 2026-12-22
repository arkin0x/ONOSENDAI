/**
 * wellCore.test.ts - a gravity well's core as drawn (scene/wellCore.ts, scene/wellSurface.ts; owner, 2026-12-22: "the
 * speckles move much slower than you do walking, so it makes you feel like youre not moving ... we need some texture
 * when near the surface that shows how fast youre moving"): a mesh fine enough that what is drawn is what you stand on,
 * at any size; marks measured in gibsons on the ball, each inside its own cell of a lattice that is even all over;
 * none on a small core; and a shader that keeps to the phones' rules. That a mark passes exactly as fast as the walker
 * is measured on the drawn picture (scripts/well-surface-shots.mjs speed).
 */
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { CORE_MESH_STEPS, CORE_VERTEX, coreFragment, coreGeometry, coreMeshInset, coreQuads, surfaceAmount } from '../wellCore'
import {
  CELL_LEAST, GRAIN_JITTER, GRAIN_REACH, MARK_CELL, MARK_FADE, MARK_KEEP, ROSE_CELL, ROSE_FADE, ROSE_JITTER, ROSE_REACH, ROSE_SMALL, STAR_JITTER, STAR_REACH, STAR_SHARE, WELL_SURFACE,
} from '../wellSurface'
import { CORE_STEPS, coreRadiusOf } from '../../lib/gravityWell/wellRules'

const SIZES = [...CORE_STEPS.map(coreRadiusOf), 128]

describe('the mesh', () => {
  it('lies on the unit sphere, faces out everywhere, and is shared by every core of its step', () => {
    for (const rc of [1, 32]) {
      const g = coreGeometry(rc)
      expect(coreGeometry(rc)).toBe(g)
      const pos = g.getAttribute('position')
      const index = g.getIndex()!
      const n = coreQuads(rc)
      expect(pos.count).toBe(6 * (n + 1) * (n + 1))
      expect(pos.count).toBeLessThan(65536)
      expect(index.count).toBe(6 * n * n * 6)
      const a = new Vector3(), b = new Vector3(), c = new Vector3(), mid = new Vector3()
      for (let i = 0; i < pos.count; i++) expect(a.fromBufferAttribute(pos, i).length()).toBeCloseTo(1, 6)
      for (let t = 0; t < index.count; t += 3) {
        a.fromBufferAttribute(pos, index.getX(t)); b.fromBufferAttribute(pos, index.getX(t + 1)); c.fromBufferAttribute(pos, index.getX(t + 2))
        mid.copy(a).add(b).add(c)
        // Counter clockwise seen from outside: its normal points the way its middle does.
        expect(b.clone().sub(a).cross(c.clone().sub(a)).dot(mid)).toBeGreaterThan(0)
      }
    }
    expect(coreGeometry(3)).toBe(coreGeometry(8))
    expect(coreGeometry(1)).not.toBe(coreGeometry(4))
  })

  it('is never more than a hundredth of a gibson inside the ball you stand on, at 1 to 32 gibsons, and two hundredths at 128', () => {
    for (const rc of SIZES) {
      const g = coreGeometry(rc)
      const pos = g.getAttribute('position')
      const index = g.getIndex()!
      // The deepest point of a flat triangle is the middle of its longest side.
      let deepest = 1
      const a = new Vector3(), b = new Vector3()
      for (let t = 0; t < index.count; t += 3) for (let e = 0; e < 3; e++) {
        a.fromBufferAttribute(pos, index.getX(t + e)); b.fromBufferAttribute(pos, index.getX(t + ((e + 1) % 3)))
        deepest = Math.min(deepest, a.add(b).multiplyScalar(0.5).length())
      }
      const inset = (1 - deepest) * rc
      expect(inset).toBeLessThan(rc <= 32 ? 0.01 : 0.02)
      // Its own measure of itself is right (the mesh keeps single precision).
      expect(inset).toBeCloseTo(coreMeshInset(coreQuads(rc)) * rc, 4)
    }
    // The 40 by 20 ball it replaces was a fifth of a gibson inside a core of 32.
    expect((1 - Math.cos(Math.PI / 40) * Math.cos(Math.PI / 40)) * 32).toBeGreaterThan(0.19)
    expect(CORE_MESH_STEPS[CORE_MESH_STEPS.length - 1].upTo).toBe(Infinity)
  })
})

/** The way out of the ball at a face's coordinates s, t (-1 to 1, even by angle), as wsCell and coreGeometry both cut it. */
const way = (s: number, t: number): Vector3 => new Vector3(1, Math.tan((s * Math.PI) / 4), Math.tan((t * Math.PI) / 4)).normalize()

/** The least room, in gibsons, between a mark's middle and its cell's border, over every cell of a face and every place the jitter may set it. */
function leastRoom(rc: number, cell: number, jitter: number): number {
  const count = Math.max(1, Math.floor((rc * Math.PI) / 2 / cell + 0.5))
  let least = Infinity
  // By symmetry a quarter of the face is enough.
  for (let i = Math.floor(count / 2); i < count; i++) for (let j = Math.floor(count / 2); j < count; j++) {
    for (const ji of [-0.5, 0.5]) for (const jj of [-0.5, 0.5]) {
      const at = way(((i + 0.5 + ji * jitter) / count) * 2 - 1, ((j + 0.5 + jj * jitter) / count) * 2 - 1)
      for (let k = 0; k <= 16; k++) {
        const u = k / 16
        for (const [s, t] of [[i + u, j], [i + u, j + 1], [i, j + u], [i + 1, j + u]]) {
          least = Math.min(least, at.distanceTo(way((s / count) * 2 - 1, (t / count) * 2 - 1)) * rc)
        }
      }
    }
  }
  return least
}

/** The least distance on the ball, as a share of `k` cells, from a mark's place to a point `k` cells from it by the larger of its two lattice coordinates. */
function leastShare(rc: number, cell: number, jitter: number): number {
  const count = Math.max(1, Math.floor((rc * Math.PI) / 2 / cell + 0.5))
  const size = (rc * Math.PI) / 2 / count
  let least = Infinity
  const cells = count > 12 ? [Math.floor(count / 2), count - 2, count - 1] : [...Array(count).keys()].slice(Math.floor(count / 2))
  for (const i of cells) for (const j of cells) for (const ji of [-0.5, 0.5]) for (const jj of [-0.5, 0.5]) {
    const ci = i + 0.5 + ji * jitter, cj = j + 0.5 + jj * jitter
    const at = way((ci / count) * 2 - 1, (cj / count) * 2 - 1)
    for (const k of [0.05, 0.15, 0.3]) for (let e = 0; e <= 32; e++) {
      const u = (e / 32) * 2 - 1
      for (const [ds, dt] of [[u * k, k], [u * k, -k], [k, u * k], [-k, u * k]]) {
        const s = ((ci + ds) / count) * 2 - 1, t = ((cj + dt) / count) * 2 - 1
        if (Math.abs(s) <= 1 && Math.abs(t) <= 1) least = Math.min(least, (at.distanceTo(way(s, t)) * rc) / (k * size))
      }
    }
  }
  return least
}

describe('the marks', () => {
  it('a pixel that skips a mark is truly out of its reach: the lattice never squeezes a cell below CELL_LEAST', () => {
    for (const rc of [2.5, 3, 4, 8, 16, 32, 64, 128]) {
      expect(leastShare(rc, MARK_CELL, GRAIN_JITTER)).toBeGreaterThan(CELL_LEAST)
      if (rc >= ROSE_SMALL[0]) expect(leastShare(rc, ROSE_CELL, ROSE_JITTER)).toBeGreaterThan(CELL_LEAST)
    }
    expect(WELL_SURFACE).toContain(`* ${CELL_LEAST} > L * 1.06 + aa) return;`)
    expect(WELL_SURFACE).toContain(`* ${CELL_LEAST} > 1.5 + aa) return;`)
  })

  it('each stays inside its own cell, so no edge of the lattice ever cuts one: cores of every size that show them', () => {
    for (const rc of [2.5, 3, 3.5, 4, 5, 6, 8, 11, 16, 23, 32, 64, 128]) {
      // Its long arm and the dark seat round it (6% of the arm).
      expect(leastRoom(rc, MARK_CELL, GRAIN_JITTER)).toBeGreaterThan(GRAIN_REACH[1] * 1.06)
      expect(leastRoom(rc, MARK_CELL, STAR_JITTER)).toBeGreaterThan(STAR_REACH[1] * 1.06)
      if (rc >= ROSE_SMALL[0]) expect(leastRoom(rc, ROSE_CELL, ROSE_JITTER)).toBeGreaterThan(ROSE_REACH)
    }
  })

  it('keep their size in gibsons: the cell is the same on a core of 4 as of 128, within the rounding to a whole number a face', () => {
    for (const rc of [4, 8, 16, 32, 128]) {
      const count = Math.max(1, Math.floor((rc * Math.PI) / 2 / MARK_CELL + 0.5))
      const cell = (rc * Math.PI) / 2 / count
      expect(cell).toBeGreaterThan(MARK_CELL * 0.93)
      expect(cell).toBeLessThan(MARK_CELL * 1.07)
    }
    // Nothing in the shader scales a mark by the ball: arms are plain gibsons.
    expect(WELL_SURFACE).toContain(`mix(mix(${GRAIN_REACH[0]}, ${GRAIN_REACH[1]}, size), mix(${STAR_REACH[0]}, ${STAR_REACH[1]}, size), big)`)
    expect(GRAIN_REACH[0]).toBeGreaterThan(0.01)
    expect(STAR_SHARE).toBeLessThan(MARK_KEEP)
  })

  it('a core of one or two gibsons is plain silver, one of four or more carries them all; a rose only from five up', () => {
    expect(surfaceAmount(1)).toBe(0)
    expect(surfaceAmount(2)).toBe(0)
    expect(surfaceAmount(4)).toBe(1)
    expect(surfaceAmount(32)).toBe(1)
    expect(surfaceAmount(3)).toBeGreaterThan(0)
    expect(surfaceAmount(3)).toBeLessThan(1)
    expect(ROSE_SMALL[0]).toBeGreaterThan(4)
    expect(ROSE_SMALL[1]).toBeLessThan(16)
  })

  it('show close and are gone far off: the fine ones first', () => {
    expect(MARK_FADE[1]).toBeLessThan(ROSE_FADE[1])
    expect(ROSE_FADE[1]).toBeLessThan(60)
    for (const [from, to] of [MARK_FADE, ROSE_FADE, ROSE_SMALL, GRAIN_REACH, STAR_REACH]) expect(from).toBeLessThan(to)
    // Each mark goes as a pixel nears its own width, so the small grains go first.
    expect(WELL_SURFACE).toContain('1.0 - smoothstep(0.35, 1.0, aa / L)')
  })
})

describe('the shader keeps to the phones\' rules', () => {
  const frag = coreFragment(WELL_SURFACE)

  it('no smoothstep with its edges reversed or equal', () => {
    const found = [...frag.matchAll(/smoothstep\(\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,/g)]
    expect(found.length).toBeGreaterThan(8)
    for (const m of found) expect(Number(m[1]), m[0]).toBeLessThan(Number(m[2]))
    // Every smoothstep of the surface has plain numbers for edges, so the check above sees them all.
    expect([...WELL_SURFACE.matchAll(/smoothstep\(/g)].length).toBe([...WELL_SURFACE.matchAll(/smoothstep\(\s*-?[0-9.]+\s*,\s*-?[0-9.]+\s*,/g)].length)
  })

  it('no pow, no trigonometry, no bare sqrt or division by a pixel size in the surface', () => {
    expect(WELL_SURFACE).not.toMatch(/\bpow\(/)
    expect(WELL_SURFACE).not.toMatch(/\b(acos|asin|atan|sin|cos|tan|sqrt)\(/)
    expect(WELL_SURFACE).toContain('inversesqrt(max(dot(t, t), 0.25))')
    // Each pixel size is held away from zero before anything is divided by it.
    expect(WELL_SURFACE).not.toMatch(/\/ px\b/)
    for (const m of WELL_SURFACE.matchAll(/float aa = ([^;]+);/g)) expect(m[1]).toBe('max(px, 1e-5)')
    expect([...WELL_SURFACE.matchAll(/float aa = /g)].length).toBe(2)
    expect(frag).toContain('float px = clamp(max(length(dFdx(p)), length(dFdy(p))), 1e-5, 1e4);')
    expect(frag).toContain('highp float pl = max(length(P), 1e-6);')
    expect(frag).toContain('highp float el = max(length(toEye), 1e-6);')
  })

  it('positions are highp, the marks are weighed by uDetail, and the colour is clamped last', () => {
    expect(CORE_VERTEX).toContain('varying highp vec3 vWorld;')
    expect(frag).toContain('varying highp vec3 vWorld;')
    expect(frag).toContain('float amount = clamp(uDetail, 0.0, 1.0);')
    expect(frag.indexOf('c = clamp(c, 0.0, 1.0);')).toBeGreaterThan(frag.indexOf('wellSurface(p, out3'))
    expect(frag).toContain('if (amount > 0.0) wellSurface(p, out3, rc, el * uGib, px, -I, shade, light);')
    expect(frag.indexOf('gl_FragColor')).toBeGreaterThan(frag.indexOf('c = clamp(c, 0.0, 1.0);'))
    // The surface is called inside a branch and has branches of its own: it takes no derivative.
    expect(WELL_SURFACE).not.toMatch(/fwidth|dFdx|dFdy/)
    expect(frag.indexOf('float px = clamp(')).toBeLessThan(frag.indexOf('if (amount > 0.0) wellSurface('))
  })
})
