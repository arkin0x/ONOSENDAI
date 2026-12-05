/**
 * The one line MAIN and VIEW say things in (terrain/HudLine.tsx; owner, 2026-12-05: the "PLACE THIS IN VIEW" text over
 * the reticle was "bad ui design"): never over the cross, one style in both modes, and VIEW's words go to the same line.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HUD_LINE_GAP, HUD_LINE_MAX, HudLine, LINE_CLEAR, planLine } from '../HudLine'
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

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height })
/** Words in a box 200px wide on one line (its padding in that), a 28px box then, 16px a line, 28px of padding. */
const TEXT = { nat: 200, oneLine: 28, lh: 16, pad: 28 }
const LONG = { nat: 760, oneLine: 28, lh: 16, pad: 28 }

/** The spot's box, for `text`: its height as planLine reckons it. */
function rect(s: { left: number; top: number; width: number }, text = TEXT) {
  const h = text.oneLine + (Math.max(1, Math.ceil((text.nat - text.pad) / (s.width - text.pad))) - 1) * text.lh
  return { left: s.left, top: s.top, right: s.left + s.width, bottom: s.top + h }
}
const touches = (a: ReturnType<typeof rect>, b: ReturnType<typeof box>): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5

afterEach(() => useTerrain.setState({ message: null }))

describe('where the line stands (planLine)', () => {
  it('a phone held upright: over MAIN\'s tools and JUMP, clear of them, its top edge 60px or more under the middle', () => {
    // The boxes the probe measured (412 by 915, a finger): the hotbar, the tools, JUMP and DOWN.
    const hotbar = box(9, 816, 394, 44)
    const under = [hotbar, box(202, 658, 66, 150), box(276, 655, 122, 128)]
    for (const text of [TEXT, LONG]) {
      const s = planLine({ vw: 412, vh: 915 }, hotbar, under, null, [], [], text)!
      const r = rect(s, text)
      expect(under.some((u) => touches(r, u))).toBe(false)
      expect(r.top).toBeGreaterThanOrEqual(915 / 2 + LINE_CLEAR)
      expect(s.over).toBe(false)
    }
  })

  it('a desktop: just over the hotbar, centred on it; the tools off to the side do not lift it', () => {
    const hotbar = box(408, 684, 464, 48)
    const s = planLine({ vw: 1280, vh: 800 }, hotbar, [hotbar, box(982, 526, 152, 150)], null, [], [], TEXT)!
    expect(s.width).toBe(200)
    expect(s.left).toBe(640 - 100)
    expect(rect(s).bottom).toBe(684 - HUD_LINE_GAP)
  })

  it('never wider than HUD_LINE_MAX, and long words wrap', () => {
    const hotbar = box(408, 684, 464, 48)
    const s = planLine({ vw: 1280, vh: 800 }, hotbar, [hotbar], null, [], [], LONG)!
    expect(s.width).toBeLessThanOrEqual(HUD_LINE_MAX)
    expect(rect(s, LONG).top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
  })

  it('a phone on its side, no room over the bar\'s middle: beside what stands there, never on it and never up by the cross', () => {
    // 568 by 320: the hotbar across the middle, the walk pad left, the tools and JUMP right, a strip over the bar's left.
    const hotbar = box(100, 270, 368, 40)
    const under = [hotbar, box(10, 150, 130, 115), box(460, 150, 98, 115), box(150, 236, 100, 30)]
    const s = planLine({ vw: 568, vh: 320 }, hotbar, under, null, [], [], TEXT)!
    const r = rect(s)
    expect(under.some((u) => touches(r, u))).toBe(false)
    expect(r.top).toBeGreaterThanOrEqual(160 + LINE_CLEAR)
  })

  it('a first visit\'s steps over the bar, reaching toward the cross: the line goes round them, never above the cut', () => {
    const hotbar = box(9, 700, 342, 44)
    const steps = box(20, 470, 320, 60)
    const s = planLine({ vw: 360, vh: 800 }, hotbar, [hotbar], null, [], [{ ...steps, kind: 'steps' as const }], TEXT)!
    expect(rect(s).top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
    expect(touches(rect(s), steps)).toBe(false)
  })

  it('the placing cards up with room over them: over the deck, under the cut; with none, inside its top, drawn over it', () => {
    const hotbar = box(408, 684, 464, 48)
    const deck = box(500, 560, 360, 120)
    const s = planLine({ vw: 1280, vh: 800 }, hotbar, [hotbar], deck, [], [], TEXT)!
    expect(s.over).toBe(false)
    expect(touches(rect(s), deck)).toBe(false)
    // A phone: the deck from just under the middle to the hotbar, the bottom row under the hotbar.
    const phoneBar = box(9, 816, 394, 44)
    const tall = box(12, 515, 390, 290)
    const p = planLine({ vw: 412, vh: 915 }, phoneBar, [phoneBar, box(0, 864, 412, 51)], tall, [], [], TEXT)!
    expect(p.over).toBe(true)
    expect(p.top).toBeGreaterThanOrEqual(515)
    expect(p.top).toBeGreaterThanOrEqual(915 / 2 + LINE_CLEAR)
  })

  it('no room round the first visit\'s steps: in their place, and they give way while it shows', () => {
    const hotbar = box(9, 700, 342, 44)
    // The steps fill the only room under the cut; controls on either side and under them.
    const steps = box(8, 470, 344, 70)
    const under = [hotbar, box(0, 545, 360, 150)]
    const s = planLine({ vw: 360, vh: 800 }, hotbar, under, null, [], [{ ...steps, kind: 'steps' as const }], LONG)!
    expect(s.yields).toEqual(['steps'])
    expect(s.top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
    expect(under.some((u) => touches(rect(s, LONG), u))).toBe(false)
  })

  it('no hotbar on the page: nowhere to stand', () => {
    expect(planLine({ vw: 412, vh: 915 }, null, [], null, [], [], TEXT)).toBeNull()
  })
})

describe('one line, one style', () => {
  it('the HUD plate\'s look: the house chamfer, the plate\'s fill, white words; fixed, so words never push anything', () => {
    const line = rule('.hudline')
    expect(line).toContain('position: fixed')
    expect(line).toContain('pointer-events: none')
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
      const text = () => m.all().find((h) => String(h.props.className ?? '').startsWith('hudline__text chamfered'))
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
      const text = () => m.all().find((h) => String(h.props.className ?? '').startsWith('hudline__text chamfered'))!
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
