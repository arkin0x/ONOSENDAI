/**
 * airStripLayout.test.ts - the ghost block's distance in MAIN (terrain/AirStepper.tsx, the − / distance / + strip),
 * measured in a real browser (owner, 2026-12-05: "why is the air placement button overlapping the gravity button? there
 * should be consistent spacing between the air placement button and the gravity/jump buttons ... it looks like there is
 * enough room to bump down the air placement button to the same row as the hotbar").
 *
 * At phones upright and on their side, tablets and desktops, with a finger, a mouse, and a desktop with a touch screen as
 * well (terrain/TerrainDock.tsx touchCapable), with no safe-area inset and with a phone's (34px under and 47px over held
 * upright, 47px each side and 21px under on its side), DOWN's face reading DOWN and GRAVITY, and the menu's columns open
 * where they open (1101px and up): the strip never stands on JUMP, DOWN, the right thumb's column (SMASH, SURVEY,
 * PLACE), the stick, the hotbar, the bottom row (MENU, CHAT, the star, BAG, VIEW) or the compass, and JUMP and DOWN never
 * stand on the compass or the LOOK ball. The strip is three 44px cells, its right edge DOWN's. Where the hotbar leaves
 * room on its right it lies on the hotbar's row, its bottom the hotbar's; else, where the corner right of the bottom rows
 * is free, it stands upright there, its bottom the bottom row's, at least the gap (8px) under DOWN; else it lies exactly
 * the gap under DOWN, the gap right of PLACE and at least the gap over the hotbar. On a phone on its side it never stands
 * in the middle third of the screen nor on TERRAIN's message box beside the cross, and the coach's caption pushing the
 * compass down (/demo, the first visit's tutorial) is read too. While the menu's columns open and shut, nothing crosses,
 * frame by frame.
 *
 * MAIN's bottom is drawn as the app draws it (the classes TerrainView, Hotbar, AirStepper, TouchControls, TerrainDock
 * and Compass3D render), with the app's own stylesheet, in headless Chromium (playwright). The menu's columns are stood
 * in for as desktopTouchLayout.test.ts does: a .hud__col in the page and --hud-cover-l / --hud-cover-r on the root.
 * Nothing is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('airStripLayout: Playwright Chromium is not installed here; the layout test is skipped')

/** The gap the column keeps from JUMP and DOWN, and the strip from both. */
const GAP = 8

/** How the screen is used: a finger only (a phone, a tablet), a mouse only, or a desktop with a touch screen as well. */
type Input = 'touch' | 'mouse' | 'desktop-touch'
/** A phone's safe-area insets in px (headless Chromium has none, so env() is set in the stylesheet itself). */
interface Insets { top?: number; right?: number; bottom?: number; left?: number }
const NONE: Insets = {}
const UPRIGHT: Insets = { top: 47, bottom: 34 }
const SIDEWAYS: Insets = { left: 47, right: 47, bottom: 21 }
const insetName = (i: Insets): string => (Object.keys(i).length ? Object.entries(i).map(([k, v]) => `${k} ${v}`).join(', ') : 'no inset')

/** The stylesheet with env(safe-area-inset-*) set to the given insets. */
const cssWith = (i: Insets): string => CSS.replace(/env\(\s*safe-area-inset-(top|right|bottom|left)\s*(?:,[^()]*(?:\([^()]*\)[^()]*)*)?\)/g, (_m, side: keyof Insets) => `${i[side] ?? 0}px`)

const slot = (n: number, cls = ''): string => `<button class="terrain-slot${cls}"><span class="terrain-slot__num">${n}</span><span class="terrain-slot__count"></span></button>`

function page(touchDock: boolean, gravity: boolean, menu: boolean, insets: Insets, coach = 0): string {
  const slots = [slot(1, ' terrain-slot--compiler'), slot(2, ' is-on'), ...[3, 4, 5, 6, 7, 8, 9].map((n) => slot(n))].join('')
  const root = (menu ? '--hud-cover-l: 336px; --hud-cover-r: 316px; --terrain-keys-h: 33px;' : '--terrain-keys-h: 14px;') + (coach ? ` --demo-coach-c: ${coach}px;` : '')
  const down = gravity
    ? '<button class="touchpad__key touchpad__key--down is-gravity"><span class="touchpad__sub">GRAVITY</span><span class="touchpad__keyhint">C</span></button>'
    : '<button class="touchpad__key touchpad__key--down"><span class="touchpad__sub">DOWN</span><span class="touchpad__keyhint">C</span></button>'
  return `<!doctype html><html style="${root}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${cssWith(insets)}</style></head><body>`
    + '<div class="app">'
    + `<div class="hud hud--menu" style="display:none">${menu ? '<div class="hud__col hud__col--left"></div><div class="hud__col hud__col--right"></div>' : ''}</div>`
    + '<div class="compassdock"><div class="compass-3d"></div></div>'
    + '<div class="terrainview">'
    + '<div class="terrain-message"><span class="terrain-message__text">Too far: come closer to place it</span></div>'
    + `<div class="terrain-hotbar">${slots}<button type="button" class="terrain-gravity chamfered">GRAVITY<kbd class="terrain-key">Z</kbd></button></div>`
    + '<div class="terrain-tools">'
    + '<button class="terrain-act terrain-act--place">PLACE<kbd class="terrain-key">E</kbd></button>'
    + '<span class="terrain-tools__slot terrain-tools__slot--smash"><button class="terrain-act terrain-act--smash is-bare">SMASH<kbd class="terrain-key">F</kbd><span class="terrain-act__bar"></span></button></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--air"><span class="terrain-air"><button class="terrain-air__btn"></button><button class="terrain-air__value">3</button><button class="terrain-air__btn"></button></span><span class="terrain-air__hint">WHEEL</span></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act terrain-act--survey">SURVEY<kbd class="terrain-key">G</kbd><span class="terrain-act__bar"></span></button></span>'
    + '</div>'
    + `<div class="terraindock${touchDock ? ' terraindock--touch' : ''}">`
    + '<span class="terraindock__plate terraindock__plate--menu chamfered"></span><span class="terraindock__plate terraindock__plate--chat chamfered"></span>'
    + '<button class="terraindock__btn terraindock__btn--star chamfered"></button><span class="terraindock__cell terraindock__cell--back"></span><span class="terraindock__cell terraindock__cell--stop"></span>'
    + '<button class="terraindock__btn terraindock__btn--bag chamfered"></button><button class="terraindock__btn terraindock__btn--view chamfered"><span class="terraindock__word">VIEW</span></button>'
    + '</div>'
    + '</div>'
    + '<div><div class="touchpad touchpad--mode-walk touchpad--terrain"><span class="walkstick-slot"><div class="walkstick-home is-terrain"><span class="walkstick-home__word">MOVE</span></div></span></div></div>'
    + `<div><div class="walkside"><button class="touchpad__key touchpad__key--jump"><span class="touchpad__sub">JUMP</span><span class="touchpad__keyhint">SPACE</span></button>${down}</div></div>`
    + '<button class="orbsquare walklook"><span class="benchorb benchorb--inside"><span class="benchorb__sub">LOOK</span></span></button>'
    + '</div></body></html>'
}

interface Box { name: string; left: number; top: number; right: number; bottom: number }
interface Seen {
  strip: Box | null
  cells: number[]
  hint: Box | null
  jump: Box | null
  down: Box | null
  place: Box | null
  look: Box | null
  compass: Box | null
  message: Box | null
  row: Box
  hotbar: Box
  others: Box[]
  vw: number
  vh: number
}

/** Every box this test reads, in the page. */
function measure(): Seen {
  const box = (e: Element | null, name: string): Box | null => {
    if (!e) return null
    const s = getComputedStyle(e)
    const b = e.getBoundingClientRect()
    if (s.display === 'none' || s.visibility === 'hidden' || b.width === 0 || b.height === 0) return null
    return { name, left: b.left, top: b.top, right: b.right, bottom: b.bottom }
  }
  const all = (sel: string, name: string): Box[] => Array.from(document.querySelectorAll(sel))
    .map((e) => box(e, `${name} ${String(e.className).split(' ').slice(0, 2).join('.')}`))
    .filter((b): b is Box => b !== null)
  const slots = all('.terrain-hotbar > .terrain-slot', 'hotbar')
  const hotbar: Box = {
    name: 'hotbar',
    left: Math.min(...slots.map((b) => b.left)),
    top: Math.min(...slots.map((b) => b.top)),
    right: Math.max(...slots.map((b) => b.right)),
    bottom: Math.max(...slots.map((b) => b.bottom)),
  }
  return {
    strip: box(document.querySelector('.terrain-tools__slot--air .terrain-air'), 'strip'),
    cells: Array.from(document.querySelectorAll('.terrain-air > button')).map((e) => e.getBoundingClientRect().width),
    hint: box(document.querySelector('.terrain-air__hint'), 'wheel hint'),
    jump: box(document.querySelector('.touchpad__key--jump'), 'JUMP'),
    down: box(document.querySelector('.touchpad__key--down'), 'DOWN'),
    place: box(document.querySelector('.terrain-act--place'), 'PLACE'),
    look: box(document.querySelector('.orbsquare.walklook'), 'LOOK'),
    compass: box(document.querySelector('.compass-3d'), 'compass'),
    message: box(document.querySelector('.terrain-message'), 'message'),
    row: (() => { const r = all('.terraindock > *', 'row'); return { name: 'row', left: Math.min(...r.map((b) => b.left)), top: Math.min(...r.map((b) => b.top)), right: Math.max(...r.map((b) => b.right)), bottom: Math.max(...r.map((b) => b.bottom)) } })(),
    hotbar,
    others: [
      ...all('.touchpad__key--jump, .touchpad__key--down', 'thumb'),
      ...all('.terrain-tools > .terrain-act--place, .terrain-tools > .terrain-tools__slot--smash, .terrain-tools > .terrain-tools__slot--survey', 'column'),
      ...all('.walkstick-home', 'stick'),
      ...slots,
      ...all('.terrain-hotbar > .terrain-gravity', 'hotbar'),
      ...all('.terraindock > *', 'row'),
      ...all('.compass-3d', 'compass'),
    ],
    vw: innerWidth,
    vh: innerHeight,
  }
}

const meet = (a: Box, b: Box): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
const overlaps = (seen: Seen): string[] => {
  const out: string[] = []
  for (const a of [seen.strip, seen.hint]) if (a) for (const b of seen.others) if (meet(a, b)) out.push(`${a.name} on ${b.name}`)
  for (const a of [seen.jump, seen.down]) if (a) for (const b of [seen.compass, seen.look]) if (b && meet(a, b)) out.push(`${a.name} on ${b.name}`)
  return out
}
const onScreen = (b: Box, seen: Seen): boolean => b.left >= 0 && b.top >= 0 && b.right <= seen.vw && b.bottom <= seen.vh

type Where = 'row' | 'upright' | 'under'

describe.skipIf(!HAVE_CHROMIUM)('the ghost block\'s distance in MAIN, in a real browser', () => {
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch() }, 30_000)
  afterAll(async () => { await browser?.close() })

  const look = async (viewport: { width: number; height: number }, input: Input, gravity: boolean, menu: boolean, insets: Insets = NONE, coach = 0): Promise<Seen> => {
    const phone = input === 'touch'
    const ctx = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone })
    try {
      const p = await ctx.newPage()
      await p.route('**/*', (r) => r.abort())
      await p.setContent(page(input !== 'mouse', gravity, menu, insets, coach))
      return await p.evaluate(measure)
    } finally {
      await ctx.close()
    }
  }

  /** A finger's screen (a phone, a tablet, a desktop with a touch screen as well): the strip by JUMP and DOWN. */
  const checkThumbs = (seen: Seen, allow: string[] = []): Where => {
    const { strip, jump, down, place, hotbar } = seen
    if (!strip || !jump || !down || !place) throw new Error('the strip, JUMP, DOWN or PLACE is missing')
    expect(overlaps(seen).filter((o) => !allow.includes(o))).toEqual([])
    expect(onScreen(strip, seen)).toBe(true)
    // Three 44px cells; its right edge DOWN's (the HUD's margin from the screen's edge).
    expect(seen.cells.length).toBe(3)
    for (const c of seen.cells) expect(c).toBeGreaterThanOrEqual(44 - 0.5)
    expect(strip.right).toBeCloseTo(down.right, 0)
    const w = strip.right - strip.left
    const h = strip.bottom - strip.top
    const where: Where = w < 60 ? 'upright' : Math.abs(strip.bottom - hotbar.bottom) < 0.5 ? 'row' : 'under'
    // On the hotbar's row exactly when it fits there (the gap past the hotbar's end).
    expect(where === 'row').toBe(down.right - 132 - hotbar.right >= GAP - 0.5)
    if (where === 'upright') {
      expect(w).toBeCloseTo(44, 0)
      expect(h).toBeCloseTo(132, 0)
      expect(strip.bottom).toBeCloseTo(seen.row.bottom, 0)
      expect(strip.left - Math.max(hotbar.right, seen.row.right)).toBeGreaterThanOrEqual(GAP - 0.5)
      expect(strip.top - down.bottom).toBeGreaterThanOrEqual(GAP - 0.5)
    } else {
      expect(w).toBeCloseTo(132, 0)
      expect(h).toBeCloseTo(44, 0)
    }
    if (where === 'row') {
      expect(strip.left - hotbar.right).toBeGreaterThanOrEqual(GAP - 0.5)
      expect(strip.top - down.bottom).toBeGreaterThanOrEqual(GAP - 0.5)
    } else if (where === 'under') {
      // Exactly the gap under DOWN and right of PLACE, at least the gap over the hotbar.
      expect(strip.top - down.bottom).toBeCloseTo(GAP, 0)
      expect(strip.left - place.right).toBeCloseTo(GAP, 0)
      expect(hotbar.top - strip.bottom).toBeGreaterThanOrEqual(GAP - 0.5)
    }
    // A phone on its side (a desktop's short window keeps its own layout): never in the middle third of the screen, never on TERRAIN's message box beside the cross.
    if (seen.vh <= 520 && seen.vw <= 932) {
      const mid: Box = { name: 'middle third', left: seen.vw / 3, right: (2 * seen.vw) / 3, top: seen.vh / 3, bottom: (2 * seen.vh) / 3 }
      for (const b of [strip, jump, down]) expect(meet(b, mid), `${b.name} in the middle third`).toBe(false)
      expect(seen.message).toBeTruthy()
      expect(meet(strip, seen.message!), 'strip on the message box').toBe(false)
    }
    return where
  }

  const SIZES = [[390, 844], [412, 915], [360, 740], [568, 320], [640, 360], [667, 375], [844, 390], [768, 1024], [928, 969], [1024, 768], [1280, 800], [1920, 1080]] as const
  for (const [w, h] of SIZES) {
    const phoneInsets = w < h ? UPRIGHT : SIDEWAYS
    // No phone as small as 568x320 has a home bar or a notch: no inset there.
    for (const insets of w <= 932 && w !== 568 ? [NONE, phoneInsets] : [NONE]) {
      for (const menu of w > 1100 ? [false, true] : [false]) {
        for (const gravity of [false, true]) {
          it(`a finger at ${w}x${h}, ${insetName(insets)}, ${gravity ? 'GRAVITY' : 'DOWN'} shown, the menu ${menu ? 'open' : 'closed'}: on nothing, the gap kept`, async () => {
            // 568x320: JUMP stood on the compass on v2 already (lower now, by 6px: see the places test below).
            checkThumbs(await look({ width: w, height: h }, 'touch', gravity, menu, insets), w === 568 ? ['JUMP on compass'] : [])
          }, 30_000)
        }
      }
    }
  }

  for (const [w, h] of [[680, 800], [1024, 768], [1280, 500], [1280, 800], [1920, 1080]] as const) {
    for (const menu of w > 1100 ? [false, true] : [false]) {
      it(`a desktop with a touch screen at ${w}x${h}, the menu ${menu ? 'open' : 'closed'}: on nothing, the gap kept`, async () => {
        checkThumbs(await look({ width: w, height: h }, 'desktop-touch', true, menu))
      }, 30_000)
    }
  }

  for (const [w, h] of [[1024, 768], [1280, 800], [1920, 1080]] as const) {
    for (const menu of w > 1100 ? [false, true] : [false]) {
      it(`a mouse at ${w}x${h}, the menu ${menu ? 'open' : 'closed'}: beside PLACE's cell, on nothing`, async () => {
        const seen = await look({ width: w, height: h }, 'mouse', false, menu)
        expect(seen.strip).toBeTruthy()
        expect(seen.jump).toBeNull()
        expect(overlaps(seen)).toEqual([])
        expect(onScreen(seen.strip!, seen)).toBe(true)
      }, 30_000)
    }
  }

  it('where it goes: on the row on the owner\'s tablet (about 928x969) and a phone on its side, upright at the corner on smaller phones on their side, under DOWN on phones upright', async () => {
    expect(checkThumbs(await look({ width: 928, height: 969 }, 'touch', true, false))).toBe('row')
    expect(checkThumbs(await look({ width: 844, height: 390 }, 'touch', false, false, SIDEWAYS))).toBe('row')
    expect(checkThumbs(await look({ width: 667, height: 375 }, 'touch', false, false))).toBe('upright')
    expect(checkThumbs(await look({ width: 640, height: 360 }, 'touch', false, false, SIDEWAYS))).toBe('upright')
    expect(checkThumbs(await look({ width: 568, height: 320 }, 'touch', false, false), ['JUMP on compass'])).toBe('upright')
    expect(checkThumbs(await look({ width: 412, height: 915 }, 'touch', true, false))).toBe('under')
    expect(checkThumbs(await look({ width: 390, height: 844 }, 'touch', false, false, UPRIGHT))).toBe('under')
    expect(checkThumbs(await look({ width: 1280, height: 800 }, 'touch', false, true))).toBe('upright')
  }, 60_000)

  it('the coach\'s caption pushing the compass down (/demo, the first visit\'s tutorial): JUMP never rises into it', async () => {
    for (const [w, h] of [[412, 915], [928, 969], [844, 390], [667, 375]] as const) {
      const plain = await look({ width: w, height: h }, 'touch', false, false)
      const coached = await look({ width: w, height: h }, 'touch', false, false, NONE, 96)
      // On a short screen the pushed compass meets JUMP where it already stood (v2's own overlap): never higher for the strip.
      checkThumbs(coached, ['JUMP on compass', 'DOWN on compass'])
      expect(coached.jump!.top).toBeGreaterThanOrEqual(Math.min(plain.jump!.top, coached.compass!.bottom + GAP) - 0.5)
    }
  }, 60_000)

  it('JUMP and DOWN keep v2\'s places wherever the strip needs no lift, and rise only as far as the compass leaves room', async () => {
    // DOWN's bottom edge as v2 draws it with a finger and no inset (measured before this change).
    for (const [w, h, downBottom] of [[390, 844, 664], [412, 915, 735], [844, 390, 254], [928, 969, 833], [1280, 800, 664]] as const) {
      const seen = await look({ width: w, height: h }, 'touch', false, false)
      expect(seen.down!.bottom).toBeCloseTo(downBottom, 0)
    }
    // Phones on their side: JUMP the gap or more under the compass.
    // (A 34px home bar under a phone on its side is an iPhone's upright inset; 667x375 is checked with it as the review asked.)
    for (const [w, h, more] of [[640, 360, []], [667, 375, [{ bottom: 34 }]]] as const) {
      for (const insets of [NONE, SIDEWAYS, ...more] as Insets[]) {
        const seen = await look({ width: w, height: h }, 'touch', false, false, insets)
        expect(seen.jump!.top - seen.compass!.bottom).toBeGreaterThanOrEqual(GAP - 0.5)
      }
    }
    // 568x320: JUMP stood 20px over the compass's bottom on v2 (top 104); smaller here, it stands no higher.
    const small = await look({ width: 568, height: 320 }, 'touch', false, false)
    expect(small.jump!.top).toBeGreaterThanOrEqual(104)
    expect(small.jump!.bottom - small.jump!.top).toBeCloseTo(52, 0)
    // An upright phone with a home bar's inset: JUMP and DOWN lift for the strip, and the LOOK ball keeps its gap over them.
    const tall = await look({ width: 412, height: 915 }, 'touch', false, false, UPRIGHT)
    expect(tall.jump!.top - tall.look!.bottom).toBeCloseTo(10, 0)
  }, 60_000)

  // The menu's columns open and shut while the strip moves from the hotbar's row to under DOWN (or back) and JUMP and DOWN
  // rise for it (or come down): sampled every frame, DOWN never crosses the strip, nor the column, nor the hotbar.
  for (const [input, w, h] of [['touch', 1280, 800], ['desktop-touch', 1280, 800], ['touch', 1101, 800], ['touch', 1180, 820], ['desktop-touch', 1280, 500]] as const) {
    it(`the menu opening and shutting at ${w}x${h} with ${input === 'touch' ? 'a finger' : 'a touch-screen desktop'}: nothing crosses, frame by frame`, async () => {
      const phone = input === 'touch'
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone })
      try {
        const p = await ctx.newPage()
        await p.route('**/*', (r) => r.abort())
        await p.setContent(page(true, true, false, NONE))
        const frames = await p.evaluate(async (fn: string) => {
          const take = new Function(`return (${fn})`)() as () => Seen
          const root = document.documentElement
          const hud = document.querySelector('.hud')!
          const out: Seen[] = [take()]
          const run = async (open: boolean): Promise<void> => {
            root.setAttribute('data-hud-slide', '')
            if (open) {
              hud.innerHTML = '<div class="hud__col hud__col--left"></div><div class="hud__col hud__col--right"></div>'
              root.style.setProperty('--hud-cover-l', '336px'); root.style.setProperty('--hud-cover-r', '316px')
            } else {
              hud.innerHTML = ''
              root.style.removeProperty('--hud-cover-l'); root.style.removeProperty('--hud-cover-r')
            }
            const t0 = performance.now()
            // As hooks/useMenuInset.ts: the slide's attribute goes 400ms (SLIDE_MS) after the change.
            while (performance.now() - t0 < 600) {
              await new Promise((r) => requestAnimationFrame(r))
              if (performance.now() - t0 >= 400) root.removeAttribute('data-hud-slide')
              out.push(take())
            }
          }
          await run(true)
          await run(false)
          return out
        }, measure.toString())
        expect(frames.length).toBeGreaterThan(20)
        const bad: string[] = []
        frames.forEach((f, i) => { for (const o of overlaps(f)) bad.push(`frame ${i}: ${o}`) })
        expect(bad).toEqual([])
      } finally {
        await ctx.close()
      }
    }, 30_000)
  }
})
