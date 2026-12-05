/**
 * The one line MAIN and VIEW say things in (terrain/HudLine.tsx; owner, 2026-12-05: the "PLACE THIS IN VIEW" text over
 * the reticle was "bad ui design"): never over the cross, one style in both modes, and VIEW's words go to the same line.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HUD_LINE_GAP, HUD_LINE_MAX, HudLine, lineDock } from '../HudLine'
import { sayInView } from '../Hotbar'
import { useTerrain } from '../../store/useTerrain'
import { mount, settled, textOf } from '../../test/elementRoot'

const CSS = readFileSync(join(__dirname, '..', '..', 'styles.css'), 'utf8')
const VIEW_SRC = readFileSync(join(__dirname, '..', 'TerrainView.tsx'), 'utf8')
const BAR_SRC = readFileSync(join(__dirname, '..', 'Hotbar.tsx'), 'utf8')

function rule(selector: string): string {
  const start = CSS.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  return CSS.slice(start, CSS.indexOf('}', start))
}

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, right: left + width, bottom: top + height })

/** Whether a line docked by `d`, `h` high, would touch the cross's square (24 px, with a margin of 40 above and below). */
function overCross(d: { left: number; width: number; bottom: number }, h: number, vw: number, vh: number): boolean {
  const top = vh - d.bottom - h, bottom = vh - d.bottom
  const cx = vw / 2, cy = vh / 2
  return d.left < cx + 12 && d.left + d.width > cx - 12 && top < cy + 52 && bottom > cy - 52
}

afterEach(() => useTerrain.setState({ message: null }))

describe('where the line stands', () => {
  it('a phone held upright: over MAIN\'s tools and JUMP, which stand over the hotbar, and clear of the cross', () => {
    // The boxes the probe measured on v2 (412 by 915, a finger): the hotbar, the tools, JUMP and DOWN.
    const hotbar = box(9, 816, 394, 44)
    const d = lineDock(hotbar, [box(202, 658, 66, 150), box(276, 655, 122, 128)], 412, 915)
    expect(d.width).toBe(412 - 32)
    expect(d.left).toBe(16)
    expect(d.bottom).toBe(915 - 655 + HUD_LINE_GAP)
    // Three lines of words still stand clear of the cross.
    expect(overCross(d, 3 * 17 + 12, 412, 915)).toBe(false)
  })

  it('a desktop: just over the hotbar, centred on it; the tools off to the side do not lift it', () => {
    const hotbar = box(408, 684, 464, 48)
    const d = lineDock(hotbar, [box(982, 526, 152, 150)], 1280, 800)
    expect(d.width).toBe(HUD_LINE_MAX)
    expect(d.left).toBe(Math.round(640 - HUD_LINE_MAX / 2))
    expect(d.bottom).toBe(800 - 684 + HUD_LINE_GAP)
    expect(overCross(d, 2 * 17 + 12, 1280, 800)).toBe(false)
  })

  it('VIEW on a desktop: over NUDGE, FAR and NEAR where they stand over the bar', () => {
    const hotbar = box(408, 684, 464, 48)
    const d = lineDock(hotbar, [box(564, 615, 46, 46), box(616, 615, 46, 46), box(408, 615, 98, 42)], 1280, 800)
    expect(d.bottom).toBe(800 - 615 + HUD_LINE_GAP)
  })

  it('a deck of cards over the bar, reaching toward the cross, does not carry the line up with it', () => {
    const d = lineDock(box(9, 816, 394, 44), [box(12, 515, 360, 290)], 412, 915)
    expect(d.bottom).toBe(915 - 816 + HUD_LINE_GAP)
  })

  it('something high up the screen over the same span (a menu, the compass) never lifts it', () => {
    const d = lineDock(box(9, 816, 394, 44), [box(100, 40, 200, 60)], 412, 915)
    expect(d.bottom).toBe(915 - 816 + HUD_LINE_GAP)
  })
})

describe('one line, one style', () => {
  it('the HUD plate\'s look: the house chamfer, the plate\'s fill, white words; fixed, so words never push anything', () => {
    const line = rule('.hudline')
    expect(line).toContain('position: fixed')
    expect(line).toContain('pointer-events: none')
    expect(line).toContain('align-items: flex-end')
    const text = rule('.hudline__text')
    expect(text).toContain('var(--hudplate-chamfer)')
    expect(text).toContain('var(--hudplate-fill)')
    expect(text).toContain('color: #fff')
    expect(text).not.toMatch(/\bborder(-radius)?\s*:/)
  })

  it('the old two lines are gone: MAIN\'s line over the cross and VIEW\'s amber line, with their two letter spacings', () => {
    expect(CSS).not.toContain('.terrain-message__text {')
    expect(CSS).not.toContain('.terrain-viewline__text')
    expect(VIEW_SRC).not.toContain('terrain-message')
    expect(VIEW_SRC).toContain('<HudLine ')
    expect(BAR_SRC).toContain('<HudLine />')
    expect(BAR_SRC).not.toContain('useViewLine')
  })

  it('what MAIN says and what VIEW says show in the same element with the same class', async () => {
    const m = await mount(createElement(HudLine, { idle: null }))
    try {
      const text = () => m.all().find((h) => String(h.props.className ?? '').startsWith('hudline__text'))
      expect(text()).toBeUndefined()
      useTerrain.getState().say('Survey this chunk first.')
      await settled()
      const main = text()!
      expect(main.props.className).toBe('hudline__text chamfered')
      expect(textOf(main)).toBe('Survey this chunk first.')
      sayInView('Pick a shard to place it here.')
      await settled()
      expect(text()!.props.className).toBe('hudline__text chamfered')
      expect(textOf(text()!)).toBe('Pick a shard to place it here.')
    } finally {
      await m.unmount()
    }
  })

  it('a standing state (COMPILING) shows in the line while nothing is said, a word said takes its place', async () => {
    const m = await mount(createElement(HudLine, { idle: 'COMPILING', kind: 'compiling' }))
    try {
      const text = () => m.all().find((h) => String(h.props.className ?? '').startsWith('hudline__text'))!
      expect(text().props.className).toBe('hudline__text chamfered hudline__text--compiling')
      useTerrain.getState().say('Too far.')
      await settled()
      expect(text().props.className).toBe('hudline__text chamfered')
      expect(textOf(text())).toBe('Too far.')
    } finally {
      await m.unmount()
    }
  })
})
