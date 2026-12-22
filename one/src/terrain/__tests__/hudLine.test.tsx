/**
 * The one line MAIN and VIEW say things in (terrain/HudLine.tsx; owner, 2026-12-05: the "PLACE THIS IN VIEW" text over
 * the reticle was "bad ui design"): never over the cross, one style in both modes, and VIEW's words go to the same line.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HUD_LINE_DECK, HUD_LINE_GAP, HUD_LINE_MAX, HUD_LINE_UNDER, HUD_LINE_WATCH, HudLine, LINE_BESIDE, LINE_CLEAR, LINE_HOLD, planLine, readLine, type LineSpot } from '../HudLine'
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

/** A spot planLine found (not held, not none). */
function plan(...a: Parameters<typeof planLine>): LineSpot {
  const s = planLine(...a)
  if (s === null || s === LINE_HOLD) throw new Error(`no spot: ${String(s)}`)
  return s
}

/** The spot's box, for `text`: its height as planLine reckons it with no page to ask (a size smaller: 22px a box, 14px a line). */
function rect(s: { left: number; top: number; width: number; small?: boolean }, text = TEXT) {
  const lines = Math.max(1, Math.ceil((text.nat * (s.small ? 0.875 : 1) - text.pad) / (s.width - text.pad)))
  const h = s.small ? 22 + (lines - 1) * 14 : text.oneLine + (lines - 1) * text.lh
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
      const s = plan({ vw: 412, vh: 915 }, hotbar, under, null, [], [], text)!
      const r = rect(s, text)
      expect(under.some((u) => touches(r, u))).toBe(false)
      expect(r.top).toBeGreaterThanOrEqual(915 / 2 + LINE_CLEAR)
    }
  })

  it('a desktop: just over the hotbar, centred on it; the tools off to the side do not lift it', () => {
    const hotbar = box(408, 684, 464, 48)
    const s = plan({ vw: 1280, vh: 800 }, hotbar, [hotbar, box(982, 526, 152, 150)], null, [], [], TEXT)!
    expect(s.width).toBe(200)
    expect(s.left).toBe(640 - 100)
    expect(rect(s).bottom).toBe(684 - HUD_LINE_GAP)
  })

  it('never wider than HUD_LINE_MAX, and long words wrap', () => {
    const hotbar = box(408, 684, 464, 48)
    const s = plan({ vw: 1280, vh: 800 }, hotbar, [hotbar], null, [], [], LONG)!
    expect(s.width).toBeLessThanOrEqual(HUD_LINE_MAX)
    expect(rect(s, LONG).top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
  })

  it('a phone on its side, no room over the bar\'s middle: beside what stands there, never on it and never up by the cross', () => {
    // 568 by 320: the hotbar across the middle, the walk pad left, the tools and JUMP right, a strip over the bar's left.
    const hotbar = box(100, 270, 368, 40)
    const under = [hotbar, box(10, 150, 130, 115), box(460, 150, 98, 115), box(150, 236, 100, 30)]
    const s = plan({ vw: 568, vh: 320 }, hotbar, under, null, [], [], TEXT)!
    const r = rect(s)
    // Never on a control, nor within the gap of one.
    expect(under.some((u) => touches(r, { left: u.left - HUD_LINE_GAP + 0.5, top: u.top - HUD_LINE_GAP + 0.5, right: u.right + HUD_LINE_GAP - 0.5, bottom: u.bottom + HUD_LINE_GAP - 0.5 }))).toBe(false)
    // Under the cut, or (no room there with the gap kept) beside the cross, LINE_CLEAR from it at least.
    expect(r.top >= 160 + LINE_CLEAR || r.left >= 284 + LINE_CLEAR || r.right <= 284 - LINE_CLEAR).toBe(true)
  })

  it('the strip over the bar, reaching toward the cross: the line goes round it, never above the cut', () => {
    const hotbar = box(9, 700, 342, 44)
    const steps = box(20, 470, 320, 60)
    const s = plan({ vw: 360, vh: 800 }, hotbar, [hotbar], null, [], [{ ...steps, kind: 'steps' as const }], TEXT)!
    expect(rect(s).top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
    expect(touches(rect(s), steps)).toBe(false)
  })

  it('the placing cards up with room over them: over the deck, under the cut; with none, held for when they close', () => {
    const hotbar = box(408, 684, 464, 48)
    const deck = box(500, 560, 360, 120)
    const s = plan({ vw: 1280, vh: 800 }, hotbar, [hotbar], deck, [], [], TEXT)
    expect(touches(rect(s), deck)).toBe(false)
    expect(rect(s).top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
    // A phone: the deck from just under the cut to the hotbar, the bottom row full under the hotbar.
    const phoneBar = box(9, 816, 394, 44)
    const tall = box(12, 520, 390, 290)
    expect(planLine({ vw: 412, vh: 915 }, phoneBar, [phoneBar, box(0, 864, 412, 51)], tall, [], [], TEXT)).toBe(LINE_HOLD)
  })

  it('no room round the strip over the tools: in its place, and it gives way while the line shows', () => {
    const hotbar = box(9, 700, 342, 44)
    // The steps fill the only room under the cut; controls on either side and under them.
    const steps = box(8, 470, 344, 70)
    const under = [hotbar, box(0, 545, 360, 150)]
    const s = plan({ vw: 360, vh: 800 }, hotbar, under, null, [], [{ ...steps, kind: 'steps' as const }], LONG)!
    expect(s.yields).toEqual(['steps'])
    expect(s.top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
    expect(under.some((u) => touches(rect(s, LONG), u))).toBe(false)
  })

  it('a wide phone on its side, beside the cross: LINE_BESIDE from it, not just the least LINE_CLEAR', () => {
    // 844 by 390: the rows over and under the hotbar full, the scene beside the cross free.
    const hotbar = box(225, 300, 394, 44)
    const under = [hotbar, box(0, 248, 844, 44), box(0, 352, 844, 38)]
    const s = plan({ vw: 844, vh: 390 }, hotbar, under, null, [], [], TEXT)!
    expect(s.left >= 422 + LINE_BESIDE || s.left + s.width <= 422 - LINE_BESIDE).toBe(true)
  })

  it('the cards up: a short refusal fits the bottom row\'s gap; long words wait for the cards to close (review of #1137, round 3)', () => {
    // 412 by 915: the cards from the cut to the hotbar, the bottom row with a gap between the star and the bag.
    const phoneBar = box(9, 816, 394, 44)
    const deck = box(12, 515, 360, 300)
    const row = [box(9, 864, 42, 44), box(97, 864, 42, 44), box(273, 864, 42, 44), box(317, 864, 86, 44)]
    const short = { nat: 146, oneLine: 28, lh: 16, pad: 28 }
    const s = plan({ vw: 412, vh: 915 }, phoneBar, [phoneBar, ...row], deck, [], [], short)
    expect(touches(rect(s, short), deck)).toBe(false)
    for (const u of [phoneBar, ...row]) expect(touches(rect(s, short), { left: u.left - HUD_LINE_GAP + 0.5, top: u.top - HUD_LINE_GAP + 0.5, right: u.right + HUD_LINE_GAP - 0.5, bottom: u.bottom + HUD_LINE_GAP - 0.5 })).toBe(false)
    expect(planLine({ vw: 412, vh: 915 }, phoneBar, [phoneBar, ...row], deck, [], [], LONG)).toBe(LINE_HOLD)
    // 360 by 800: the cards reach over the cut (their top 42px under the middle): nothing goes up there, the words wait.
    const bar360 = box(6, 700, 348, 44)
    const deck360 = box(12, 442, 334, 278)
    const row360 = [box(6, 750, 36, 44), box(84, 750, 36, 44), box(240, 750, 36, 44), box(278, 750, 76, 44)]
    for (const text of [TEXT, LONG]) {
      const p = planLine({ vw: 360, vh: 800 }, bar360, [bar360, ...row360], deck360, [], [], text)
      if (p !== LINE_HOLD) expect(rect(p!, text).top).toBeGreaterThanOrEqual(400 + LINE_CLEAR)
    }
    expect(planLine({ vw: 360, vh: 800 }, bar360, [bar360, ...row360], deck360, [], [], LONG)).toBe(LINE_HOLD)
  })

  it('a phone on its side: a short message goes a size smaller into a gap before the compass gives way (review of #1137, round 3)', () => {
    // 568 by 320 as the probe measured it: the hotbar, the bottom row with a gap between the star and the bag, the walk
    // pad, the tools, JUMP and DOWN, the chips top left; the compass top right.
    const hotbar = box(87, 221, 394, 44)
    const under = [hotbar, box(87, 270, 42, 44), box(131, 270, 44, 44), box(175, 270, 42, 44), box(351, 270, 42, 44), box(395, 270, 86, 44),
      box(0, 78, 136, 150), box(358, 63, 66, 150), box(432, 104, 64, 64), box(502, 132, 52, 52), box(8, 12, 144, 43), box(8, 64, 148, 43)]
    const compass = { ...box(445, 12, 110, 111), kind: 'compass' as const }
    const survey = { nat: 210, oneLine: 28, lh: 16, pad: 28 }
    const s = plan({ vw: 568, vh: 320 }, hotbar, under, null, [], [compass], survey)
    expect(s.yields ?? []).not.toContain('compass')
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

describe('the line with the swarm pod in hand (review of #1319)', () => {
  type Held = [cls: string, left: number, top: number, width: number, height: number]
  /** A selector list's parts at its top level (commas inside :is() and :not() stay). */
  function parts(list: string): string[] {
    const out: string[] = []
    let depth = 0, from = 0
    for (let i = 0; i < list.length; i++) {
      if (list[i] === '(') depth++
      else if (list[i] === ')') depth--
      else if (list[i] === ',' && depth === 0) { out.push(list.slice(from, i).trim()); from = i + 1 }
    }
    return [...out, list.slice(from).trim()]
  }
  /** Whether classes `has` match one part: only `.a.b:not(.c)` forms (all these elements could match; the rest are other things). */
  function matchesPart(has: string[], part: string): boolean {
    const m = /^((?:\.[\w-]+)+)((?::not\(\.[\w-]+\))*)$/.exec(part)
    if (!m) return false
    const need = m[1].split('.').filter(Boolean)
    const never = [...m[2].matchAll(/:not\(\.([\w-]+)\)/g)].map((x) => x[1])
    return need.every((c) => has.includes(c)) && !never.some((c) => has.includes(c))
  }
  /** A page element of `cls` at a box of the screen, shown (no page here, so its box is given). */
  function el([cls, left, top, width, height]: Held) {
    const has = cls.split(' ')
    return {
      matches: (list: string) => parts(list).some((p) => matchesPart(has, p)),
      contains: () => false,
      parentElement: null,
      getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height, width, height }),
    }
  }
  /** The line's spot on a 1440 by 900 screen with the hotbar and whatever `held` is in hand, for the list `under`. */
  function spotWith(held: Held[], under = HUD_LINE_UNDER): LineSpot {
    const all = [el(['terrain-hotbar', 488, 784, 464, 48]), ...held.map(el)]
    const doc = { querySelectorAll: (list: string) => all.filter((e) => e.matches(list)) } as unknown as Document
    const win = { innerWidth: 1440, innerHeight: 900, getComputedStyle: () => ({ visibility: 'visible', display: 'block', opacity: '1' }) } as unknown as Window
    const s = readLine(doc, win, null, null, planLine, { under, deck: HUD_LINE_DECK })
    if (s === null || s === LINE_HOLD) throw new Error(`no spot: ${String(s)}`)
    return s
  }
  // The pod's box as HeldLaunchPanel.tsx draws it: the whole screen and 16px past every edge (styles.css .terrain-held--pod).
  const POD: Held = ['terrain-held terrain-held--pod', -16, -16, 1472, 932]

  it('the pod\'s whole-screen box is not in the line\'s way: the same spot and width as with nothing in hand', () => {
    const bare = spotWith([])
    const pod = spotWith([POD])
    expect(pod).toEqual(bare)
    // Its words on one line (240px here), not wrapped into a narrow column.
    expect(pod.width).toBeGreaterThanOrEqual(240)
    expect(pod.small).toBeFalsy()
  })

  it('counted as in the way (the list before the fix), the same box leaves the line no clear place', () => {
    const before = HUD_LINE_UNDER.replace('.terrain-held:not(.terrain-held--pod)', '.terrain-held')
    expect(before).not.toBe(HUD_LINE_UNDER)
    expect(spotWith([POD], before)).not.toEqual(spotWith([]))
  })

  it('a block or a Charge in hand still is in the way, and is still watched; the pod is neither', () => {
    // A carried thing standing where the line would be, over the hotbar's middle.
    const block: Held = ['terrain-held', 600, 560, 240, 200]
    expect(spotWith([block])).not.toEqual(spotWith([]))
    for (const list of [HUD_LINE_UNDER, HUD_LINE_WATCH]) {
      expect(el(block).matches(list)).toBe(true)
      expect(el(POD).matches(list)).toBe(false)
    }
  })

  it('the pod keeps the carried block\'s class, so its hiding rules still reach it', () => {
    expect(readFileSync(join(__dirname, '..', 'HeldLaunchPanel.tsx'), 'utf8')).toContain('className={`terrain-held terrain-held--pod')
  })
})
