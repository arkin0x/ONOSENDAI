/**
 * flareStick.test.tsx - the beacon flare as an object, the slim stick the
 * owner chose (2026-12-11): a dark stick with a strip glowing up its front,
 * a chamfered collar, a striker cap in its flare's colour and a white-hot
 * tip, the same shape on the hotbar (hud/flare/FlareFace.tsx), in your hand
 * (terrain/HeldFlare.tsx, flareModel) and standing in the world (scene/
 * flarePlume.ts flareStickGeometry), in every block's colour, its plume
 * rising from the tip. Its name to a player stays the flare's.
 */
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FLARE_PARTS, FLARE_TOP, flareModel, rgb } from '../flareModel'
import { FLARE_LOOKS, flareLook } from '../flareLook'
import { PLUME_BASE, flareStickGeometry } from '../../../scene/flarePlume'
import { FlareFace } from '../../../hud/flare/FlareFace'

const BLOCKS = Object.keys(FLARE_LOOKS).map(Number)

describe('the flare stick', () => {
  it('is a slim stick just under a gibson tall, on its cell\'s floor, in the middle', () => {
    expect(FLARE_TOP).toBeCloseTo(7.8)
    for (const p of FLARE_PARTS) {
      for (const i of [0, 2]) { expect(p.lo[i]).toBeGreaterThanOrEqual(-1.5); expect(p.hi[i]).toBeLessThanOrEqual(1.5) }
      expect(p.lo[1]).toBeGreaterThanOrEqual(0)
    }
    // Foot, body, the strip on each of the four sides, collar, cap, tip.
    expect(FLARE_PARTS.map((p) => p.paint)).toEqual(['rim', 'body', 'glow', 'glow', 'glow', 'glow', 'rim', 'glow', 'core'])
  })

  it('carries its flare\'s colour on its strip and cap, in every block\'s colour, with a white-hot tip', () => {
    expect(BLOCKS.length).toBeGreaterThan(5)
    for (const b of BLOCKS) {
      const m = flareModel(b)
      const glow = rgb(flareLook(b).color)
      expect(m.vertices).toHaveLength(FLARE_PARTS.length * 8)
      expect(m.faces).toHaveLength(FLARE_PARTS.length * 12)
      const paintAt = (part: number): number[] => m.vertices[part * 8].c as number[]
      for (const strip of [2, 3, 4, 5]) expect(paintAt(strip)).toEqual(glow)
      expect(paintAt(7)).toEqual(glow)
      expect(paintAt(8)).toEqual([1, 1, 1])
      expect(Math.max(...m.vertices.map((v) => v.p[1]))).toBeCloseTo(FLARE_TOP)
      expect(m.name).toBe('Beacon Flare')
    }
  })

  it('stands in the world as the same parts, its plume rising from the tip', () => {
    const g = flareStickGeometry(flareLook(42).color)
    g.computeBoundingBox()
    const box = g.boundingBox!
    expect(box.min.y).toBe(0)
    expect(box.max.y).toBeCloseTo(FLARE_TOP / 8)
    expect(box.min.x).toBeCloseTo(0.5 - 1.5 / 8)
    expect(box.max.x).toBeCloseTo(0.5 + 1.5 / 8)
    expect(g.getAttribute('position').count).toBe(FLARE_PARTS.length * 8)
    expect(g.getIndex()!.count).toBe(FLARE_PARTS.length * 36)
    expect(PLUME_BASE).toEqual([0.5, FLARE_TOP / 8, 0.5])
    // The shaders read it as a GLSL float.
    expect(String(PLUME_BASE[1])).toContain('.')
  })

  it('shows on the hotbar as the stick, strip and cap in its colour, a flame on the cap only while lit, and no words', () => {
    for (const b of BLOCKS) {
      const c = flareLook(b).color
      const out = renderToStaticMarkup(createElement(FlareFace, { block: b }))
      expect(out).toMatch(new RegExp(`class="flare-face__strip"[^>]*fill="${c}"`))
      expect(out).toMatch(new RegExp(`class="flare-face__cap"[^>]*fill="${c}"`))
      expect(out).toContain('flare-face__collar')
      expect(out).toContain('flare-face__tip')
      expect(out).not.toContain('flare-face__flame')
      expect(out.replace(/<[^>]*>/g, '')).toBe('')
      expect(out.toLowerCase()).not.toContain('fusee')
    }
    expect(renderToStaticMarkup(createElement(FlareFace, { block: 42, lit: true }))).toContain('flare-face__flame')
  })
})
