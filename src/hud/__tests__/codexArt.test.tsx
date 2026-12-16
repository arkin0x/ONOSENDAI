/**
 * codexArt.test.tsx - a CODEX entry's picture (hud/CodexArt.tsx): a landfall on Earth is a point on a fixed globe at
 * its real latitude and longitude (east of the upright line for east, west for west, up for north); a block with no
 * place on Earth is the plain ring, no globe; a nebula's colour is the scene's own (NEBULA_COLOURS), faint to core.
 */

import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { CodexArt, GLOBE_C, GLOBE_R, earthSpot, globePoint, nebulaSwatch } from '../CodexArt'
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

  it('a block with no place on Earth (none known, ideaspace, or off the surface) is the plain ring: no globe, no point, no words', async () => {
    const far = '0'.repeat(64)
    expect(earthSpot(far)).toBeNull()
    expect(earthSpot(positionHex(surfacePosition(10, 10), 1))).toBeNull()
    for (const coordHex of [null, far, positionHex(surfacePosition(10, 10), 1)]) {
      const m = await mount(createElement(CodexArt, { entry: landfallEntry(700_000), found: true, coordHex }))
      try {
        expect(has(m, 'codex-art--ring'), String(coordHex)).toBe(true)
        expect(has(m, 'codex-art--globe')).toBe(false)
        expect(dot(m)).toBeUndefined()
        expect(m.all().some((h) => h.children.some((c) => typeof c === 'string' && c.trim() !== ''))).toBe(false)
      } finally { await m.unmount() }
    }
  })
})

describe('a nebula\'s colour', () => {
  const lin = (c: readonly number[]): number[] => c.map((v) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2)))

  it('is NEBULA_COLOURS\' own: faint haze its faint, core its core, the two between evenly', () => {
    for (const side of ['blue', 'red'] as const) {
      const { faint, core } = NEBULA_COLOURS[side]
      expect(nebulaSwatch(side, 1)).toEqual(lin(faint))
      expect(nebulaSwatch(side, 4)).toEqual(lin(core))
      expect(nebulaSwatch(side, 2)).toEqual(lin(faint.map((f, i) => f + (core[i]! - f) / 3)))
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
