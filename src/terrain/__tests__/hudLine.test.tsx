/**
 * The one line MAIN and VIEW say things in (terrain/HudLine.tsx; owner, 2026-12-05: the "PLACE THIS IN VIEW" text over
 * the reticle was "bad ui design"): never over the cross, one style in both modes, and VIEW's words go to the same line.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HUD_LINE_GAP, HUD_LINE_MAX, HudLine, LINE_BESIDE, LINE_CLEAR, planLine } from '../HudLine'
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
    // Never on a control, nor within the gap of one.
    expect(under.some((u) => touches(r, { left: u.left - HUD_LINE_GAP + 0.5, top: u.top - HUD_LINE_GAP + 0.5, right: u.right + HUD_LINE_GAP - 0.5, bottom: u.bottom + HUD_LINE_GAP - 0.5 }))).toBe(false)
    // Under the cut, or (no room there with the gap kept) beside the cross, LINE_CLEAR from it at least.
    expect(r.top >= 160 + LINE_CLEAR || r.left >= 284 + LINE_CLEAR || r.right <= 284 - LINE_CLEAR).toBe(true)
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

  it('a wide phone on its side, beside the cross: LINE_BESIDE from it, not just the least LINE_CLEAR', () => {
    // 844 by 390: the rows over and under the hotbar full, the scene beside the cross free.
    const hotbar = box(225, 300, 394, 44)
    const under = [hotbar, box(0, 248, 844, 44), box(0, 352, 844, 38)]
    const s = planLine({ vw: 844, vh: 390 }, hotbar, under, null, [], [], TEXT)!
    expect(s.left >= 422 + LINE_BESIDE || s.left + s.width <= 422 - LINE_BESIDE).toBe(true)
  })

  it('the cards up with no room round them: in their title row, never on HIDE, CANCEL or a word of theirs (review of #1137, round 2)', () => {
    // 412 by 915: the deck from just under the cut to the hotbar, its title row, then HIDE and CANCEL, then the rest.
    const phoneBar = box(9, 816, 394, 44)
    const deck = box(12, 543, 360, 290)
    const title = { ...box(24, 555, 336, 20), kind: 'title' as const }
    const cards = [box(24, 556, 60, 18), box(300, 556, 50, 18), box(23, 581, 248, 40), box(277, 581, 84, 40), box(23, 628, 338, 22), box(23, 690, 324, 135)]
    const s = planLine({ vw: 412, vh: 915 }, phoneBar, [phoneBar, box(0, 864, 412, 51)], deck, cards, [title], LONG)!
    expect(s.over).toBe(true)
    expect(s.yields).toEqual(['title'])
    // Its box stands clear of HIDE, CANCEL and everything under them, and never nearer the cross than the cut.
    // Its height as planLine reckons it with no page to ask (a size smaller: 22px a line's box, 14px a line).
    const h = s.small ? 22 + (Math.min(s.lines ?? 99, Math.ceil((LONG.nat * 0.875 - LONG.pad) / (s.width - LONG.pad))) - 1) * 14 : 28 + (Math.ceil((LONG.nat - LONG.pad) / (s.width - LONG.pad)) - 1) * 16
    for (const c of cards.slice(2)) expect(Math.min(s.left + s.width, c.right) - Math.max(s.left, c.left) > 0.5 && Math.min(s.top + h, c.bottom) - Math.max(s.top, c.top) > 0.5).toBe(false)
    expect(s.top).toBeGreaterThanOrEqual(915 / 2 + LINE_CLEAR - 0.5)
  })

  it('looked at again on known events only: no timer, one ResizeObserver while the words show (review of #1137, round 2)', () => {
    const src = readFileSync(join(__dirname, '..', 'HudLine.tsx'), 'utf8')
    expect(src).not.toMatch(/setInterval\(/)
    expect(src.match(/new ResizeObserver\(/g)?.length).toBe(1)
    expect(src).toMatch(/addEventListener\('transitionend'/)
    expect(src).toMatch(/addEventListener\('animationend'/)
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
