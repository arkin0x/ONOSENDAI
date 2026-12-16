/**
 * codexArt.test.tsx - a CODEX entry's picture (hud/CodexArt.tsx): a landfall on Earth is a point on a fixed globe at
 * its real latitude and longitude (east of the upright line for east, west for west, up for north); a block with no
 * place on Earth is all of cyberspace head on (+Z into the screen), its point where the block's place is in the cube;
 * a nebula's colour is the scene's own (NEBULA_COLOURS), faint to core.
 */

import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { CodexArt, GLOBE_C, GLOBE_R, GRID_NEAR, cubeSpot, earthSpot, globePoint, gridPoint, nebulaSwatch } from '../CodexArt'
import { landfallEntry, NEBULA_ENTRIES } from '../../lib/codex'
import { surfacePosition } from '../../lib/earthSurface'
import { positionHex } from '../../lib/events'
import { NEBULA_COLOURS } from '../../scene/nebulaPuffs'

const on = (lat: number, lon: number): string => positionHex(surfacePosition(lat, lon), 0)
const cls = (h: Host): string => String(h.props.className ?? '')
const dot = (m: Mounted): Host | undefined => m.all().find((h) => cls(h) === 'codex-globe__dot')
const has = (m: Mounted, c: string): boolean => m.all().some((h) => cls(h).split(' ').includes(c))

describe('a landfall on the globe', () => {
  it('the place\'s real latitude and longitude, read back from the coordinate', () => {
    for (const [lat, lon] of [[44.97, -93.26], [-33.86, 151.2], [0, 90], [51.5, -0.12]] as const) {
      const s = earthSpot(on(lat, lon))!
      expect(s.lat).toBeCloseTo(lat, 3)
      expect(s.lon).toBeCloseTo(lon, 3)
    }
  })

  it('the globe stays put: a point east sits right of the upright line, west left, north up, and the rim is 180', () => {
    expect(globePoint(0, 0)).toEqual({ x: GLOBE_C, y: GLOBE_C })
    expect(globePoint(0, 90).x).toBeCloseTo(GLOBE_C + GLOBE_R / 2)
    expect(globePoint(0, -90).x).toBeCloseTo(GLOBE_C - GLOBE_R / 2)
    expect(globePoint(0, 180).x).toBeCloseTo(GLOBE_C + GLOBE_R)
    expect(globePoint(60, 0).y).toBeLessThan(GLOBE_C)
  })

  it('drawn: a block landing at 151 E has its point well east of centre, one at 93 W well west', async () => {
    const east = await mount(createElement(CodexArt, { entry: landfallEntry(901_244), found: true, coordHex: on(-33.86, 151.2) }))
    const west = await mount(createElement(CodexArt, { entry: landfallEntry(873_402), found: true, coordHex: on(44.97, -93.26) }))
    try {
      expect(has(east, 'codex-art--globe')).toBe(true)
      expect(Number(dot(east)!.props.cx)).toBeGreaterThan(GLOBE_C + 10)
      expect(Number(dot(east)!.props.cy)).toBeGreaterThan(GLOBE_C)
      expect(Number(dot(west)!.props.cx)).toBeLessThan(GLOBE_C - 8)
      expect(Number(dot(west)!.props.cy)).toBeLessThan(GLOBE_C)
    } finally { await east.unmount(); await west.unmount() }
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
        expect(m.all().some((h) => h.children.some((c) => typeof c === 'string' && c.trim() !== ''))).toBe(false)
      } finally { await m.unmount() }
    }
  })
})

describe('the point\'s glow is never cut by the picture\'s edge', () => {
  const inside = async (coordHex: string): Promise<void> => {
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(800_123), found: true, coordHex }))
    try {
      const [x0, y0, w, h] = String(m.all().find((n) => n.type === 'svg')!.props.viewBox).split(' ').map(Number) as [number, number, number, number]
      const glow = m.all().find((n) => cls(n) === 'codex-globe__glow')!
      const [cx, cy, r] = [Number(glow.props.cx), Number(glow.props.cy), Number(glow.props.r)]
      expect(cx - r, coordHex).toBeGreaterThan(x0)
      expect(cy - r, coordHex).toBeGreaterThan(y0)
      expect(cx + r, coordHex).toBeLessThan(x0 + w)
      expect(cy + r, coordHex).toBeLessThan(y0 + h)
    } finally { await m.unmount() }
  }

  it('at the poles and at 180 east and west on the globe', async () => {
    for (const [lat, lon] of [[89.9, 0], [-89.9, 0], [0, 179.9], [0, -179.9]] as const) await inside(on(lat, lon))
  })

  it('at the cube\'s near corners', async () => {
    const most = (1n << 85n) - 1n
    for (const [x, y] of [[0n, 0n], [most, most], [0n, most], [most, 0n]] as const) await inside(positionHex({ x, y, z: 0n }, 1))
  })
})

describe('the cube of cyberspace, head on', () => {
  it('a near corner is the tile\'s corner of the near face: -X left, +Y up', () => {
    expect(gridPoint(-1, 1, -1)).toEqual({ x: GLOBE_C - GRID_NEAR, y: GLOBE_C - GRID_NEAR })
    expect(gridPoint(1, -1, -1)).toEqual({ x: GLOBE_C + GRID_NEAR, y: GLOBE_C + GRID_NEAR })
  })

  it('+Z is into the screen: the far face is smaller, every line runs toward the centre, the centre line stays on it', () => {
    const near = gridPoint(1, 1, -1)
    const far = gridPoint(1, 1, 1)
    expect(far.x - GLOBE_C).toBeLessThan(near.x - GLOBE_C)
    expect(far.x - GLOBE_C).toBeGreaterThan(0)
    expect(GLOBE_C - far.y).toBeLessThan(GLOBE_C - near.y)
    for (const z of [-1, 0, 1, 5]) expect(gridPoint(0, 0, z)).toEqual({ x: GLOBE_C, y: GLOBE_C })
    // Mild: the far face is more than half the near one.
    expect((far.x - GLOBE_C) / (near.x - GLOBE_C)).toBeGreaterThan(0.5)
  })

  it('a block\'s place in ideaspace is its point in the cube: right of and above the centre, deep in, and its line drops to the floor', async () => {
    const coordHex = positionHex({ x: 7n << 82n, y: 5n << 82n, z: 3n << 83n }, 1)
    const s = cubeSpot(coordHex)!
    expect(s.x).toBeCloseTo(0.75, 6)
    expect(s.y).toBeCloseTo(0.25, 6)
    expect(s.z).toBeCloseTo(0.5, 6)
    const m = await mount(createElement(CodexArt, { entry: landfallEntry(900_001), found: true, coordHex }))
    try {
      const d = dot(m)!
      const want = gridPoint(0.75, 0.25, 0.5)
      expect(Number(d.props.cx)).toBeCloseTo(want.x, 6)
      expect(Number(d.props.cy)).toBeCloseTo(want.y, 6)
      expect(Number(d.props.cx)).toBeGreaterThan(GLOBE_C)
      expect(Number(d.props.cy)).toBeLessThan(GLOBE_C)
      const drop = m.all().find((h) => cls(h) === 'codex-grid__drop')!
      expect(Number(drop.props.y2)).toBeCloseTo(gridPoint(0.75, -1, 0.5).y, 6)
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
