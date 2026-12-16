/**
 * codexArt.test.tsx - a CODEX entry's picture (hud/CodexArt.tsx): a landfall on Earth is a point on the globe in the
 * CODEX's 45 degree view (+Z and the sun to the upper right), turned to show a place on the far side, always the same
 * way for the same place; a block with no place on Earth is all of cyberspace in the same view, its point where the
 * block's place is in the cube;
 * a nebula's colour is the scene's own (NEBULA_COLOURS), faint to core.
 */

import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { CodexArt, GLOBE_C, GLOBE_R, SUN_MARK, cubeSpot, earthSpot, globePoint, gridPoint, nebulaSwatch } from '../CodexArt'
import { DEFAULT_VIEW, FRONT_MIN, GLOBE_VIEWS, earthUnit, globeViewFor, viewOf, type Vec } from '../../lib/codexView'
import { landfallEntry, NEBULA_ENTRIES } from '../../lib/codex'
import { surfacePosition } from '../../lib/earthSurface'
import { positionHex } from '../../lib/events'
import { NEBULA_COLOURS } from '../../scene/nebulaPuffs'

const on = (lat: number, lon: number): string => positionHex(surfacePosition(lat, lon), 0)
const cls = (h: Host): string => String(h.props.className ?? '')
const dot = (m: Mounted): Host | undefined => m.all().find((h) => cls(h) === 'codex-globe__dot')
const is = (h: Host, c: string): boolean => cls(h).split(' ').includes(c)
const has = (m: Mounted, c: string): boolean => m.all().some((h) => cls(h).split(' ').includes(c))

describe('a landfall on the globe', () => {
  it('the place\'s real latitude and longitude, read back from the coordinate', () => {
    for (const [lat, lon] of [[44.97, -93.26], [-33.86, 151.2], [0, 90], [51.5, -0.12]] as const) {
      const s = earthSpot(on(lat, lon))!
      expect(s.lat).toBeCloseTo(lat, 3)
      expect(s.lon).toBeCloseTo(lon, 3)
    }
  })

  it('the 45 degree view: +Z (the sun) to the upper right on the diagonal, north straight up, in every view +Z stays there', () => {
    const z = viewOf(DEFAULT_VIEW, [0, 0, 1])
    expect(z.x).toBeGreaterThan(0)
    expect(z.y).toBeCloseTo(z.x, 9)
    expect(Math.hypot(z.x, z.y)).toBeCloseTo(Math.SQRT1_2, 9)
    const north = viewOf(DEFAULT_VIEW, [0, 1, 0])
    expect(north.x).toBeCloseTo(0, 9)
    expect(north.y).toBeGreaterThan(0.5)
    for (const v of GLOBE_VIEWS) {
      const t = viewOf(v, [0, 0, 1])
      expect(t.x).toBeCloseTo(z.x, 9)
      expect(t.y).toBeCloseTo(z.y, 9)
    }
    // The sun's mark: outside the globe, up and right, on the same diagonal.
    expect(SUN_MARK.x - GLOBE_C).toBeCloseTo(GLOBE_C - SUN_MARK.y, 9)
    expect(Math.hypot(SUN_MARK.x - GLOBE_C, SUN_MARK.y - GLOBE_C)).toBeGreaterThan(GLOBE_R + SUN_MARK.r)
  })

  it('the axes are the code\'s own Earth mapping: 90 E on the equator is +Z, the north pole +Y, 0 E +X', () => {
    const near = (a: readonly number[], b: readonly number[]): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))
    near(earthUnit(0, 90), [0, 0, 1])
    near(earthUnit(90, 0), [0, 1, 0])
    near(earthUnit(0, 0), [1, 0, 0])
  })

  it('a place on the near side keeps the default view, its point where the view puts it', async () => {
    const mpls = earthUnit(44.97, -93.26)
    expect(globeViewFor(mpls)).toEqual(DEFAULT_VIEW)
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(873_402), found: true, coordHex: on(44.97, -93.26) }))
    try {
      const art = m.all().find((h) => is(h, 'codex-art--globe'))!
      expect(art.props['data-view']).toBe('0b')
      const want = globePoint(DEFAULT_VIEW, mpls)
      expect(Number(dot(m)!.props.cx)).toBeCloseTo(want.x, 6)
      expect(Number(dot(m)!.props.cy)).toBeCloseTo(want.y, 6)
    } finally { await m.unmount() }
  })

  it('a place on the far side gets another view, with its point on the front and the equator and the sun still drawn', async () => {
    for (const [lat, lon] of [[-33.86, 151.2], [35.7, 139.7], [0, 90], [39.9, 116.4]] as const) {
      const p = earthUnit(lat, lon)
      expect(viewOf(DEFAULT_VIEW, p).toward, `${lat},${lon}`).toBeLessThan(0)
      const v = globeViewFor(p)
      expect(v).not.toEqual(DEFAULT_VIEW)
      expect(viewOf(v, p).toward).toBeGreaterThanOrEqual(FRONT_MIN)
      const m = await mount(createElement(CodexArt, { entry: landfallEntry(901_244), found: true, coordHex: on(lat, lon) }))
      try {
        expect(dot(m), `${lat},${lon}`).toBeDefined()
        const equator = m.all().find((h) => is(h, 'codex-globe__equator'))!
        expect(String(equator.props.d).length).toBeGreaterThan(20)
        expect(m.all().some((h) => is(h, 'codex-sun__disc'))).toBe(true)
      } finally { await m.unmount() }
    }
  })

  it('the same place always gets the same view and the same point', async () => {
    const coordHex = on(-33.86, 151.2)
    const a = await mount(createElement(CodexArt, { entry: landfallEntry(1), found: true, coordHex }))
    const b = await mount(createElement(CodexArt, { entry: landfallEntry(2), found: true, coordHex }))
    try {
      const view = (m: Mounted): unknown => m.all().find((h) => is(h, 'codex-art--globe'))!.props['data-view']
      expect(view(a)).toBe(view(b))
      expect(dot(a)!.props.cx).toBe(dot(b)!.props.cx)
      expect(dot(a)!.props.cy).toBe(dot(b)!.props.cy)
      expect(globeViewFor(earthUnit(-33.86, 151.2))).toEqual(globeViewFor(earthUnit(-33.86, 151.2)))
    } finally { await a.unmount(); await b.unmount() }
  })

  it('the equator and the prime meridian are picked out from the grid, and no tile has words', async () => {
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(873_402), found: true, coordHex: on(44.97, -93.26) }))
    try {
      expect(m.all().some((h) => is(h, 'codex-globe__equator'))).toBe(true)
      expect(m.all().some((h) => is(h, 'codex-globe__prime'))).toBe(true)
      expect(m.all().some((h) => h.children.some((c) => typeof c === 'string' && c.trim() !== ''))).toBe(false)
    } finally { await m.unmount() }
  })

  it('a block with no place on Earth (none known, ideaspace, or off the surface) is the cube, no globe, no words; a point only where its place is known', async () => {
    const far = '0'.repeat(64)
    expect(earthSpot(far)).toBeNull()
    expect(earthSpot(positionHex(surfacePosition(10, 10), 1))).toBeNull()
    for (const [coordHex, point] of [[null, false], [far, true], [positionHex(surfacePosition(10, 10), 1), true]] as const) {
      const m = await mount(createElement(CodexArt, { entry: landfallEntry(700_000), found: true, coordHex }))
      try {
        expect(has(m, 'codex-art--grid'), String(coordHex)).toBe(true)
        expect(has(m, 'codex-art--globe')).toBe(false)
        expect(dot(m) !== undefined, String(coordHex)).toBe(point)
        expect(m.all().some((h) => is(h, 'codex-sun__disc'))).toBe(true)
        expect(m.all().some((h) => h.children.some((c) => typeof c === 'string' && c.trim() !== ''))).toBe(false)
      } finally { await m.unmount() }
    }
  })
})

describe('the point\'s glow is never cut by the picture\'s edge', () => {
  const box = (m: Mounted): [number, number, number, number] => String(m.all().find((n) => n.type === 'svg')!.props.viewBox).split(' ').map(Number) as [number, number, number, number]
  const inside = async (coordHex: string): Promise<void> => {
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(800_123), found: true, coordHex }))
    try {
      const [x0, y0, w, h] = box(m)
      for (const c of ['codex-globe__glow', 'codex-sun__glow']) {
        const glow = m.all().find((n) => cls(n) === c)!
        const [cx, cy, r] = [Number(glow.props.cx), Number(glow.props.cy), Number(glow.props.r)]
        expect(cx - r, `${c} ${coordHex}`).toBeGreaterThan(x0)
        expect(cy - r, `${c} ${coordHex}`).toBeGreaterThan(y0)
        expect(cx + r, `${c} ${coordHex}`).toBeLessThan(x0 + w)
        expect(cy + r, `${c} ${coordHex}`).toBeLessThan(y0 + h)
      }
    } finally { await m.unmount() }
  }

  it('at the poles and at 180 east and west on the globe', async () => {
    for (const [lat, lon] of [[89.9, 0], [-89.9, 0], [0, 179.9], [0, -179.9]] as const) await inside(on(lat, lon))
  })

  it('at the cube\'s corners', async () => {
    const most = (1n << 85n) - 1n
    for (const x of [0n, most]) for (const y of [0n, most]) for (const z of [0n, most]) await inside(positionHex({ x, y, z }, 1))
  })

  it('the globe and the cube are drawn at the same scale, in the same padded box', async () => {
    const g = await mount(createElement(CodexArt, { entry: landfallEntry(1), found: true, coordHex: on(44.97, -93.26) }))
    const c = await mount(createElement(CodexArt, { entry: landfallEntry(2), found: true, coordHex: null }))
    try {
      expect(box(g)).toEqual(box(c))
      const size = (m: Mounted): unknown[] => { const svg = m.all().find((n) => n.type === 'svg')!; return [svg.props.width, svg.props.height] }
      expect(size(g)).toEqual(size(c))
    } finally { await g.unmount(); await c.unmount() }
  })
})

describe('the cube of cyberspace in the same view', () => {
  it('+Z runs to the upper right, toward the sun; +Y up; the far side smaller than the near', () => {
    const o = gridPoint([0, 0, 0])
    const z = gridPoint([0, 0, 1])
    expect(z.x).toBeGreaterThan(o.x)
    expect(z.y).toBeLessThan(o.y)
    expect(gridPoint([0, 1, 0]).y).toBeLessThan(o.y)
    // Perspective: the edge nearest the viewer is drawn longer than the one farthest away.
    const len = (a: Vec, b: Vec): number => { const p = gridPoint(a); const q = gridPoint(b); return Math.hypot(p.x - q.x, p.y - q.y) }
    const nearest = [1, 1, -1] as const
    const farthest = [-1, -1, 1] as const
    expect(viewOf(DEFAULT_VIEW, nearest).toward).toBeGreaterThan(viewOf(DEFAULT_VIEW, farthest).toward)
    expect(len([1, -1, -1], [1, 1, -1])).toBeGreaterThan(len([-1, -1, 1], [-1, 1, 1]))
  })

  it('the cube keeps clear of the sun mark and inside the tile', () => {
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const c = gridPoint([x, y, z])
      expect(Math.hypot(c.x - SUN_MARK.x, c.y - SUN_MARK.y), `${x},${y},${z}`).toBeGreaterThan(SUN_MARK.r + 1.6 + 0.5)
      expect(c.x).toBeGreaterThan(0)
      expect(c.x).toBeLessThan(52)
      expect(c.y).toBeGreaterThan(0)
      expect(c.y).toBeLessThan(52)
    }
  })

  it('a block\'s place in ideaspace is its point in the cube, and its line drops to the floor below it', async () => {
    const coordHex = positionHex({ x: 7n << 82n, y: 5n << 82n, z: 3n << 83n }, 1)
    const s = cubeSpot(coordHex)!
    expect(s.x).toBeCloseTo(0.75, 6)
    expect(s.y).toBeCloseTo(0.25, 6)
    expect(s.z).toBeCloseTo(0.5, 6)
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(900_001), found: true, coordHex }))
    try {
      const d = dot(m)!
      const want = gridPoint([0.75, 0.25, 0.5])
      expect(Number(d.props.cx)).toBeCloseTo(want.x, 6)
      expect(Number(d.props.cy)).toBeCloseTo(want.y, 6)
      const drop = m.all().find((h) => cls(h) === 'codex-grid__drop')!
      const floor = gridPoint([0.75, -1, 0.5])
      expect(Number(drop.props.x2)).toBeCloseTo(floor.x, 6)
      expect(Number(drop.props.y2)).toBeCloseTo(floor.y, 6)
      expect(Number(drop.props.y2)).toBeGreaterThan(Number(d.props.cy))
    } finally { await m.unmount() }
  })
})

describe('a nebula\'s colour', () => {
  const lin = (c: readonly number[]): number[] => c.map((v) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2)))

  it('is NEBULA_COLOURS\' own: faint haze its faint, core its core, the two between by the square of the step', () => {
    for (const side of ['blue', 'red'] as const) {
      const { faint, core } = NEBULA_COLOURS[side]
      expect(nebulaSwatch(side, 1)).toEqual(lin(faint))
      expect(nebulaSwatch(side, 4)).toEqual(lin(core))
      // The shader's mix(faint, core, t * t): a third of the way is a ninth of the colour.
      expect(nebulaSwatch(side, 2)).toEqual(lin(faint.map((f, i) => f + (core[i]! - f) / 9)))
      expect(nebulaSwatch(side, 3)).toEqual(lin(faint.map((f, i) => f + (core[i]! - f) * 4 / 9)))
    }
  })

  it('drawn in that colour and no other', async () => {
    for (const e of NEBULA_ENTRIES) {
      if (e.kind !== 'nebula') continue
      const m = await mount(createElement(CodexArt, { entry: e, found: true }))
      try {
        const art = m.all().find((h) => cls(h).includes('codex-art--nebula'))!
        const [r, g, b] = nebulaSwatch(e.side, e.tier)
        expect(art.props['data-colour']).toBe(`${r},${g},${b}`)
        const bg = String((art.props.style as Record<string, string>).backgroundImage)
        expect(bg.match(/rgba?\([^)]*\)/g)!.every((c) => c === `rgb(${r}, ${g}, ${b})`)).toBe(true)
      } finally { await m.unmount() }
    }
  })
})
