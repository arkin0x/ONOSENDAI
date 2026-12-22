/**
 * codexArt.test.tsx - a CODEX entry's picture (hud/CodexArt.tsx): a landfall on Earth is a point on the globe in the
 * CODEX's view (+Z and the sun to the upper right by default, north always up), the camera turned round the
 * north-south axis to face a place on the far side, the sun's mark wherever +Z then points, always the same view for
 * the same place; a block with no place on Earth is all of cyberspace in the same view, its point where the
 * block's place is in the cube;
 * a nebula's colour is the scene's own (nebulaColour), the weak haze's light tint to the core's full hue.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { CUBE_SUN_PAST, CodexArt, EQUATOR_INK, GLOBE_C, GLOBE_R, MERIDIAN_INK, cubeSpot, earthSpot, globePoint, gridPoint, nebulaOpacity, nebulaSwatch, sunMark } from '../CodexArt'
import { DEFAULT_VIEW, FRONT_MIN, GLOBE_VIEWS, earthUnit, globeViewFor, viewName, viewOf, type Vec } from '../../lib/codexView'
import { landfallEntry, NEBULA_ENTRIES } from '../../lib/codex'
import { surfacePosition } from '../../lib/earthSurface'
import { positionHex } from '../../lib/events'
import { NEBULA_COLOURS, nebulaColour } from '../../scene/nebulaPuffs'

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

  it('the default view: +Z (the sun) to the upper right on the diagonal, 45 degrees off the line of sight; north up', () => {
    const z = viewOf(DEFAULT_VIEW, [0, 0, 1])
    expect(z.x).toBeGreaterThan(0)
    expect(z.y).toBeCloseTo(z.x, 9)
    expect(z.toward).toBeCloseTo(-Math.SQRT1_2, 9)
  })

  it('north is straight up in every view, from above and from below', () => {
    for (const v of GLOBE_VIEWS) {
      const n = viewOf(v, [0, 1, 0])
      expect(n.x, viewName(v)).toBeCloseTo(0, 9)
      expect(n.y, viewName(v)).toBeGreaterThan(0.5)
    }
  })

  it('the sun mark sits where +Z projects in each view: outside the rim on the near side, across the rim and dimmed behind', async () => {
    const seen = new Set<string>()
    for (const v of GLOBE_VIEWS) {
      const z = viewOf(v, [0, 0, 1])
      const s = sunMark(v)
      const dx = s.x - GLOBE_C
      const dy = GLOBE_C - s.y
      // The same direction on screen as +Z.
      expect(dx * z.y - dy * z.x, viewName(v)).toBeCloseTo(0, 6)
      expect(dx * z.x + dy * z.y, viewName(v)).toBeGreaterThan(0)
      expect(s.behind).toBe(z.toward < 0)
      const out = Math.hypot(dx, dy)
      // Behind: across the rim, partly hidden by the globe. In front: clear of it.
      if (s.behind) { expect(out - s.r).toBeLessThan(GLOBE_R); expect(out + s.r).toBeGreaterThan(GLOBE_R) }
      else expect(out - s.r).toBeGreaterThan(GLOBE_R)
      seen.add(`${s.x.toFixed(1)},${s.y.toFixed(1)}`)
    }
    // It moves as the globe turns.
    expect(seen.size).toBeGreaterThan(4)
    // Drawn: dimmed and under the globe when behind (before the disc); over it, with its glow, in front.
    for (const [lat, lon, behind] of [[44.97, -93.26, true], [35.68, 139.69, false]] as const) {
      const m = await mount(createElement(CodexArt, { entry: landfallEntry(1), found: true, coordHex: on(lat, lon) }))
      try {
        const order = m.all().map((h) => cls(h)).filter((c) => c.startsWith('codex-sun ') || c === 'codex-sun' || c === 'codex-globe__disc')
        expect(order[0]!.startsWith('codex-sun'), `${lat},${lon}`).toBe(behind)
        expect(m.all().some((h) => is(h, 'codex-sun--behind'))).toBe(behind)
        expect(m.all().some((h) => is(h, 'codex-sun__glow'))).toBe(!behind)
      } finally { await m.unmount() }
    }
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
      expect(art.props['data-view']).toBe('0d')
      const want = globePoint(DEFAULT_VIEW, mpls)
      expect(Number(dot(m)!.props.cx)).toBeCloseTo(want.x, 6)
      expect(Number(dot(m)!.props.cy)).toBeCloseTo(want.y, 6)
    } finally { await m.unmount() }
  })

  it('a place off the default\'s front (Tokyo, Honolulu, Sydney, 90 E) gets the camera turned round to face it, north still up', async () => {
    for (const [lat, lon] of [[35.68, 139.69], [21.31, -157.86], [-33.86, 151.21], [0, 90]] as const) {
      const p = earthUnit(lat, lon)
      expect(viewOf(DEFAULT_VIEW, p).toward, `${lat},${lon}`).toBeLessThan(FRONT_MIN)
      const v = globeViewFor(p)
      expect(v).not.toEqual(DEFAULT_VIEW)
      expect(v.below).toBe(false)
      expect(viewOf(v, p).toward, `${lat},${lon}`).toBeGreaterThanOrEqual(FRONT_MIN)
      const m = await mount(createElement(CodexArt, { entry: landfallEntry(901_244), found: true, coordHex: on(lat, lon) }))
      try {
        expect(dot(m), `${lat},${lon}`).toBeDefined()
        const equator = m.all().find((h) => is(h, 'codex-globe__equator'))!
        expect(String(equator.props.d).length).toBeGreaterThan(20)
        expect(m.all().some((h) => is(h, 'codex-sun__disc'))).toBe(true)
      } finally { await m.unmount() }
    }
  })

  it('a place too far south for a camera looking down is seen from below, north still up', () => {
    const p = earthUnit(-77.8, 166.7)
    const v = globeViewFor(p)
    expect(v.below).toBe(true)
    expect(viewOf(v, p).toward).toBeGreaterThanOrEqual(FRONT_MIN)
  })

  it('the equator and the prime meridian are told apart by colour, neither the grid\'s nor the point\'s', async () => {
    expect(EQUATOR_INK).not.toBe(MERIDIAN_INK)
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(1), found: true, coordHex: on(44.97, -93.26) }))
    try {
      const stroke = (c: string): unknown => m.all().find((h) => is(h, c))!.props.stroke
      expect(stroke('codex-globe__equator')).toBe(EQUATOR_INK)
      expect(stroke('codex-globe__prime')).toBe(MERIDIAN_INK)
      // Their back halves carry the same colours, faint (styles.css).
      expect(m.all().filter((h) => is(h, 'codex-globe__ref--back')).map((h) => h.props.stroke)).toEqual([EQUATOR_INK, MERIDIAN_INK])
      // A stylesheet stroke on these would beat the colours set on the paths, and both would draw grey.
      const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
      for (const rule of css.match(/\.codex-globe__(?:ref|equator|prime)[^{]*\{[^}]*\}/g) ?? []) expect(rule).not.toMatch(/(^|[;{\s])stroke\s*:/)
    } finally { await m.unmount() }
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
      for (const c of ['codex-globe__glow', 'codex-sun__glow', 'codex-sun__disc']) {
        const glow = m.all().find((n) => cls(n) === c)
        if (!glow) continue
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

  it('the cube stays inside the tile, and its sun mark is +Z\'s in the default view: behind, dimmed, drawn first', async () => {
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const c = gridPoint([x, y, z])
      expect(c.x).toBeGreaterThan(0)
      expect(c.x).toBeLessThan(52)
      expect(c.y).toBeGreaterThan(0)
      expect(c.y).toBeLessThan(52)
    }
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(2), found: true, coordHex: null }))
    try {
      const s = sunMark(DEFAULT_VIEW, CUBE_SUN_PAST)
      // In +Z's direction, past every corner of the cube, inside the padded box.
      const z = viewOf(DEFAULT_VIEW, [0, 0, 1])
      expect((s.x - GLOBE_C) * z.y - (GLOBE_C - s.y) * z.x).toBeCloseTo(0, 6)
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const zz of [-1, 1]) {
        const c = gridPoint([x, y, zz])
        expect(Math.hypot(c.x - s.x, c.y - s.y)).toBeGreaterThan(s.r + 1.5)
      }
      expect(s.x + s.r).toBeLessThan(55)
      expect(s.y - s.r).toBeGreaterThan(-3)
      const disc = m.all().find((h) => is(h, 'codex-sun__disc'))!
      expect(Number(disc.props.cx)).toBeCloseTo(s.x, 9)
      expect(Number(disc.props.cy)).toBeCloseTo(s.y, 9)
      expect(m.all().some((h) => is(h, 'codex-sun--behind'))).toBe(true)
    } finally { await m.unmount() }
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
  const enc = (v: number): number => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))

  it('is the scene\'s own since nebula pass 2 (nebulaColour): the weak haze a light tint, deeper each tier, the core the full hue; never white', () => {
    for (const side of ['blue', 'red'] as const) {
      const sign = side === 'blue' ? -1 : 1
      for (const tier of [1, 2, 3, 4]) expect(nebulaSwatch(side, tier)).toEqual(nebulaColour(tier, sign).map(enc))
      expect(nebulaSwatch(side, 4)).toEqual(NEBULA_COLOURS[side].core.map(enc))
      // Its hue's channel full at every tier, the others falling toward the core: never toward white.
      const hue = side === 'blue' ? 2 : 0
      const rest = (c: number[]): number => c.reduce((s, v, i) => (i === hue ? s : s + v), 0)
      const sw = [2, 3, 4].map((t) => nebulaSwatch(side, t))
      for (const c of sw) expect(c[hue]).toBe(255)
      expect(rest(sw[0]!)).toBeGreaterThan(rest(sw[1]!))
      expect(rest(sw[1]!)).toBeGreaterThan(rest(sw[2]!))
      for (const t of [1, 2, 3, 4]) expect(Math.min(...nebulaSwatch(side, t)), `${side} ${t} not white`).toBeLessThan(200)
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
        expect(bg.match(/rgba?\([^)]*\)/g)!.every((c) => c === `rgba(${r}, ${g}, ${b}, ${nebulaOpacity(e.tier)})`)).toBe(true)
      } finally { await m.unmount() }
    }
  })
})
