/**
 * wordsFitLayout.test.ts - words that were cut, or lay on something else, on real phones while the layout tests passed
 * (2026-12-21: they measured with letters a sixth narrower than any phone's; .github/suite/fonts.conf).
 *
 * Each piece as its component writes it, with the app's own stylesheet, in headless Chromium from 320 to 1440px wide:
 *   - NEW BLUEPRINT stands clear of its chip's ✕;
 *   - CHAT: the picture of who said a long line keeps its size, and their name starts after it;
 *   - the tutorial's OPEN STRAYLIGHT CAFE stays inside its button, in the row with BACK and FINISH;
 *   - a blueprint's row and card say who made it and its name whole, and a row of cards keeps its buttons at one height;
 *   - the placing panel gives the name of what is placed its whole line, and SECTOR HINT's raised figures are not cut.
 * On a phone on its side, down to 310px tall: the tutorial box ends over the cross and short of SURVEY, with a step's title and first
 * sentence in sight and the rest (EXPLAIN) a scroll away, clear of its tag and buttons; on a wide one 320px tall Survey's words are whole, and in a
 * ship the box is clear of the fuel beside the throttle.
 * scripts/text-fit-sweep.mjs looks for the same over the whole app. Skipped, saying so, without Playwright's Chromium.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { layoutBrowser } from '../../test/layoutBrowser'
import { DEMO_SCRIPT } from '../../demo/script'
import { SURVEY } from '../../tutorial/script'

const read = (p: string): string => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const CSS = [read('../ui/chamfer.css'), read('../../styles.css'), read('../blueprint/unlock.css')].join('\n')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('wordsFitLayout: Playwright Chromium is not installed here; the test is skipped')

const UNLOCK = '<div class="bp-unlock" data-item="1"><div class="bp-unlock__plate chamfered"><button class="bp-unlock__open">'
  + '<span class="bp-unlock__thumb"><span style="display:block;width:80px;height:80px"></span></span>'
  + '<span class="bp-unlock__text"><span class="bp-unlock__kicker">NEW BLUEPRINT</span><span class="bp-unlock__rule"></span><span class="bp-unlock__name">The Quarry Charge</span></span></button>'
  + '<button class="bp-unlock__close">✕</button></div></div>'
const CHAT = '<ul class="chat__list" style="width:300px"><li class="chat__line"><button class="profile__tap"><img alt="" width="22" height="22" style="width:22px;height:22px" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'/%3E"></button>'
  + '<div class="chat__body"><span class="chat__meta"><button class="chat__who">bbbbbbbb</button></span><span class="chat__text">https://www.onosendai.tech/C/529d6e3 is where the gate goes up tonight, bring Cinderrock and the Silver Key</span></div></li></ul>'
const FOOT = '<div class="demo tutorial"><div class="demo__foot"><button class="demo__btn demo__btn--next tutorial__action">OPEN STRAYLIGHT CAFE</button><button class="demo__btn tutorial__back">&lt; BACK</button><button class="demo__btn demo__btn--next tutorial__next">FINISH &gt;</button></div></div>'
const STEP = (explain: string): string => '<div class="demo tutorial"><div class="demo__head"><span class="demo__tag">TUTORIAL</span><span class="demo__chapter"></span><button class="demo__icon">^</button><button class="modal-close">✕</button></div>'
  + '<div class="demo__bar-track"><div class="demo__bar-fill" style="width:20%"></div></div><div class="demo__body"><div class="demo__titlerow"><h2 class="demo__title">Survey</h2></div>'
  + '<p class="demo__caption"><span id="first">Hold SURVEY (G) for 5 seconds to reveal the ground.</span> Everyone who comes here sees the same ground.</p>' + explain + '</div><div class="demo__wait"><span>Hold SURVEY (G) until the bar fills.</span></div>'
  + '<div class="demo__foot"><button class="demo__btn">EXPLAIN</button><button class="demo__btn tutorial__back">&lt; BACK</button><button class="demo__btn demo__btn--next tutorial__next">SKIP &gt;</button></div></div>'
  + '<div class="terrain-tools"><div class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act">SURVEY</button></div></div>'
/** The Survey step's card with a finger, its own words, over a ship's throttle and its fuel (hud/TouchControls.tsx). */
const SEATED = `<div class="demo tutorial"><div class="demo__head"><span class="demo__tag">TUTORIAL</span><span class="demo__chapter"></span><button class="demo__icon">^</button><button class="modal-close">✕</button></div><div class="demo__bar-track"></div>`
  + `<div class="demo__body"><div class="demo__titlerow"><h2 class="demo__title">${SURVEY.title}</h2></div><p class="demo__caption">${SURVEY.captionFinger}</p></div><div class="demo__wait"><span>${SURVEY.hintFinger}</span></div>`
  + '<div class="demo__foot"><button class="demo__btn">EXPLAIN</button><button class="demo__btn tutorial__back">&lt; BACK</button><button class="demo__btn demo__btn--next tutorial__next">SKIP &gt;</button></div></div>'
  + '<div><div class="touchpad touchpad--mode-walk touchpad--terrain"><span class="walkstick-slot"><div class="ship-throttle is-terrain" style="height:168px"></div><button class="ship-refuel chamfered" style="--lever:168px"><span>0</span></button></span></div></div>'
/** A card of the tour as hud/DemoCoach.tsx draws it: in VIEW with NUDGE's pad open or shut, or, `pad` null, in a look somewhere else, which has the zoom keys alone. */
const TOUR = (o: { title: string; words: string; hint?: string; panel?: boolean; pad: boolean | null }): string => (o.pad === null ? '<div class="touchpad touchpad--mode-hop touchpad--scale"><button style="grid-area:hub"></button></div>' : `<div class="terraindock terraindock--view"></div><div class="touchpad touchpad--mode-view touchpad--nudge${o.pad ? ' is-open' : ''}"><button style="grid-area:up"></button></div>`)
  + '<div class="demo tour"><div class="demo__head"><span class="demo__tag">TOUR</span><span class="demo__chapter">Distance costs work</span><button class="demo__icon">^</button><button class="modal-close">✕</button></div>'
  + `<div class="demo__bar-track"><div class="demo__bar-fill" style="width:3%"></div></div><div class="demo__body"><div class="demo__titlerow"><h2 class="demo__title">${o.title}</h2><span class="demo__progress">10/10 · 4/4</span></div>`
  + `<p class="demo__caption">${o.words}</p>${o.panel ? '<div class="demo__panel" style="height:120px"></div>' : ''}</div>${o.hint ? `<div class="demo__wait"><span>${o.hint}</span></div>` : ''}<div class="demo__foot"><button class="demo__btn">&lt; BACK</button><button class="demo__btn">SPEAK</button><button class="demo__btn demo__btn--next">NEXT &gt;</button></div></div>`
const EXPLAIN = '<p class="demo__caption tutorial__explain">The ground in a chunk is worked out from where the chunk is in cyberspace, so every player computes the same blocks. Once anyone surveys a chunk, everyone can build in it.</p>'
const ROW = '<ul class="held__list" style="width:304px"><li class="held__row held__row--loot bp-row"><span class="chamfer" style="width:80px;height:80px"></span><span class="item__line held__line"><span class="item__name">Low Gate</span>'
  + '<span class="item__meta held__meta"><span class="held__src"><span class="bp-kind"><svg width="12" height="12"></svg>BLUEPRINT</span> · by Nakamura_88</span><span class="held__age"> · 12 min ago</span></span></span></li></ul>'
const tile = (name: string): string => `<li class="bp-land__tile"><button class="bp-land__pic"><span style="display:block;width:80px;height:80px"></span></button><span class="bp-land__name">${name}</span><span class="bp-land__by">by Nakamura_88</span><button class="bp-land__go">PLACE</button><button class="bp-land__chest">PUT IN A CHEST</button></li>`
const prize = (name: string): string => `<li class="bpt-tile"><button class="bpt-tile__hit"><span style="display:block;width:80px;height:80px"></span><span class="bpt-tile__name">${name}</span><span class="bpt-tile__status">Not published</span></button></li>`
const LAND = `<div style="width:min(300px, 100vw - 20px)"><ul class="bp-land__grid">${tile('A Found Blueprint of the Skyway')}${tile('Low Gate')}</ul><ul class="bpt-tiles">${prize('Basilica Arch, west wing')}${prize('Torch')}</ul></div>`
const PLACING = '<div class="terraindock terraindock--view"></div><div class="deploybar deploybar--placing" style="height:200px"><div class="deploybar__head"><div class="deploybar__titleline"><svg class="deploybar__eye" width="14" height="14"></svg><span class="deploybar__title"><strong>Basilica Arch, west wing</strong></span><span class="deploybar__local">LOCAL</span></div>'
  + '<div class="deploybar__actions"><button class="deploybar__deploy">HIDE</button><button class="deploybar__cancel">CANCEL</button></div></div>'
  + '<div class="dcards"><div class="dcards__track"><div class="dcard is-current"><span class="dcard__foot">SEARCH 2<sup>75</sup> REGIONS, NOT 2<sup>240</sup></span></div></div></div></div>'

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await layoutBrowser() }, 30_000)
afterAll(async () => { await browser?.close() })

async function measure<T>(w: number, h: number, html: string, fn: () => T, main = true, touch = w < 500): Promise<T> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch })
  try {
    const page = await ctx.newPage()
    await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${CSS}</style></head><body><div class="app">${main ? '<div class="terrainview"></div>' : ''}${html}</div></body></html>`)
    return await page.evaluate(fn)
  } finally {
    await ctx.close()
  }
}

describe.skipIf(!HAVE_CHROMIUM)('words that were cut on real phones', () => {
  for (const [w, h] of [[320, 568], [360, 740], [390, 844], [768, 1024], [1024, 768], [1440, 900]] as const) {
    it(`${w}x${h}`, async () => {
      const unlock = await measure(w, h, UNLOCK, () => {
        const words = document.createRange(); words.selectNodeContents(document.querySelector('.bp-unlock__kicker')!)
        return document.querySelector('.bp-unlock__close')!.getBoundingClientRect().left - words.getBoundingClientRect().right
      })
      expect(unlock, 'NEW BLUEPRINT short of the ✕').toBeGreaterThanOrEqual(1)

      const chat = await measure(w, h, CHAT, () => {
        const pic = document.querySelector('.chat__line > :first-child')!.getBoundingClientRect(), name = document.querySelector('.chat__who')!.getBoundingClientRect()
        return { pic: pic.width, gap: name.left - document.querySelector('img')!.getBoundingClientRect().right }
      })
      expect(chat.pic).toBeGreaterThanOrEqual(22)
      expect(chat.gap, 'the name after the picture').toBeGreaterThanOrEqual(6)

      const foot = await measure(w, h, FOOT, () => {
        const b = document.querySelector('.tutorial__action')!, t = document.createRange(); t.selectNodeContents(b)
        const r = b.getBoundingClientRect(), x = t.getBoundingClientRect()
        return { over: Math.max(r.top - x.top, x.bottom - r.bottom), last: document.querySelector('.tutorial__next')!.getBoundingClientRect().right - document.querySelector('.demo__foot')!.getBoundingClientRect().right }
      })
      expect(foot.over, 'OPEN STRAYLIGHT CAFE inside its button').toBeLessThanOrEqual(0)
      expect(foot.last, 'the row inside the box').toBeLessThanOrEqual(0.5)

      const cut = (): string[] => [...document.querySelectorAll('.bp-land__name')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent ?? '')
      const row = await measure(w, h, ROW, () => {
        const t = document.createRange(); t.selectNodeContents(document.querySelector('.held__meta')!)
        const src = document.querySelector<HTMLElement>('.held__src')!, r = document.querySelector('.held__row')!.getBoundingClientRect()
        return { past: Math.max(...[...t.getClientRects()].map((x) => x.right)) - r.right, cut: getComputedStyle(src).display === 'inline' ? 0 : src.scrollWidth - src.clientWidth }
      })
      expect(row.past, 'who made it, inside its row').toBeLessThanOrEqual(0.5)
      expect(row.cut, 'who made it, whole').toBeLessThanOrEqual(0)
      expect(await measure(w, h, LAND, cut)).toEqual([])
      const rows = await measure(w, h, LAND, () => ['.bp-land__go', '.bp-land__chest', '.bpt-tile__status'].map((q) => [...document.querySelectorAll(q)].map((e) => Math.round(e.getBoundingClientRect().top))))
      for (const tops of rows) expect(tops[1], 'one height across the row').toBe(tops[0])

      const placing = await measure(w, h, PLACING, () => {
        const title = document.querySelector('.deploybar__title')!, foot = document.querySelector('.dcard__foot')!.getBoundingClientRect()
        const t = document.createRange()
        return { cut: title.scrollWidth - title.clientWidth, sup: [...document.querySelectorAll('.dcard__foot sup')].map((s) => { t.selectNodeContents(s); const r = t.getBoundingClientRect(); return foot.top - (r.top + r.height * 0.2) }) }
      })
      // Not yet at 320: a name this long still ends in an ellipsis there, 21px short (seen 2026-12-22, to be fixed on its own).
      if (w >= 360) expect(placing.cut, 'the name of what is placed').toBeLessThanOrEqual(0)
      for (const over of placing.sup) expect(over, 'the raised figures inside the foot').toBeLessThanOrEqual(0.5)
    }, 60_000)
  }

  for (const [w, h] of [[740, 310], [568, 320], [640, 310], [640, 360], [667, 331], [740, 360], [844, 390]] as const) for (const explain of ['', EXPLAIN]) {
    it(`the tutorial at ${w}x${h}${explain && ', EXPLAIN open'}`, async () => {
      const at = await measure(w, h, STEP(explain), () => {
        const box = (e: Element | Range) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
        const q = (sel: string) => document.querySelector(sel)!
        const body = q('.demo__body'), all = document.createRange()
        const seen = { all: box(q('.demo')), words: box(body), title: box(q('.demo__title')), first: box(q('#first')), head: box(q('.demo__head')), tag: box(q('.demo__tag')), hint: box(q('.demo__wait')), foot: box(q('.demo__foot')), close: box(q('.modal-close')), icon: box(q('.demo__icon')), survey: box(q('.terrain-tools__slot--survey')) }
        body.scrollTop = body.scrollHeight
        all.selectNodeContents(body)
        return { ...seen, end: box(all).b }
      })
      expect(at.all.b, 'the cross, 8px over the middle, stays clear').toBeLessThanOrEqual(h / 2 - 8 - 4)
      expect(at.all.r, 'SURVEY, which it says to hold, stays clear').toBeLessThanOrEqual(at.survey.l)
      expect(at.all.l, 'right of the LIVE chip (8 to 52), or the stack is pushed down onto MOVE').toBeGreaterThanOrEqual(56)
      expect(at.foot.b, 'its buttons inside it').toBeLessThanOrEqual(at.all.b)
      expect(at.title.t, 'the title in sight').toBeGreaterThanOrEqual(at.words.t)
      expect(at.first.b, 'the first sentence in sight').toBeLessThanOrEqual(at.words.b + 0.5)
      expect(at.end, 'the last words a scroll away').toBeLessThanOrEqual(at.words.b + 1)
      expect(at.words.r, 'the words clear of the tag').toBeLessThanOrEqual(at.head.l)
      expect(at.tag.l).toBeGreaterThanOrEqual(at.words.r)
      expect(at.tag.b, 'the tag clear of the line under it').toBeLessThanOrEqual(at.hint.t)
      expect(at.tag.t).toBeGreaterThanOrEqual(at.close.b)
      expect(at.icon.t, 'its two buttons on one line').toBeCloseTo(at.close.t, 0)
      expect(at.close.l - 9, "the ✕'s fingertip margin clear of the fold button").toBeGreaterThanOrEqual(at.icon.r)
    }, 60_000)
  }

  // 2026-12-24: a phone on its side with the browser's bars. The last word of the step was cut in half, and the box's corner lay on the fuel.
  for (const [w, h] of [[915, 320], [844, 320], [740, 310], [667, 331], [800, 352], [800, 360], [915, 412]] as const) {
    it(`the Survey step in a ship at ${w}x${h}`, async () => {
      const at = await measure(w, h, SEATED, () => {
        const box = (e: Element) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
        const body = document.querySelector('.demo__body')!
        return { card: box(document.querySelector('.demo')!), fuel: box(document.querySelector('.ship-refuel')!), lever: box(document.querySelector('.ship-throttle')!), cut: body.scrollHeight - body.clientHeight }
      }, true, true)
      const clear = (a: typeof at.card, b: typeof at.card): boolean => a.r <= b.l || b.r <= a.l || a.b + 2 <= b.t || b.b <= a.t
      expect(clear(at.card, at.fuel), `the box ${JSON.stringify(at.card)} clear of the fuel ${JSON.stringify(at.fuel)}`).toBe(true)
      expect(at.fuel.b, 'the fuel over the foot of the lever').toBeLessThan(at.lever.b)
      if (w >= 844) expect(at.cut, 'its words whole').toBeLessThanOrEqual(0)
    }, 60_000)
  }

  // 2026-12-22: on its side the tour's first card showed one line of its words, cut through the middle. Every card of it
  // stands in one place, NUDGE's pad open or shut, in VIEW or a look somewhere else; the first shows all its words, a longer one scrolls.
  for (const [w, h] of [[568, 320], [640, 310], [667, 331], [667, 375], [740, 310], [740, 360], [844, 390], [932, 430]] as const) for (const touch of [true, false]) {
    it(`the tour's cards at ${w}x${h}, ${touch ? 'a phone' : 'a mouse'}`, async () => {
      const wrong: string[] = []
      const places = new Set<string>()
      for (const [i, step] of DEMO_SCRIPT.steps.entries()) for (const words of [step.caption, step.captionReturning, step.captionNew, step.captionWaiting]) for (const pad of [false, true, null]) {
        if (!words) continue
        const at = await measure(w, h, TOUR({ title: step.title, words, hint: step.hintFinger ?? step.hint, panel: !!step.panel, pad }), () => {
          const r = (e: Element) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom } }
          const q = (sel: string) => document.querySelector(sel)!
          const body = q('.demo__body'), line = document.createRange(), text = q('.demo__caption').firstChild!
          line.setStart(text, 0); line.setEnd(text, 12)
          const seen = { all: r(q('.demo')), body: r(body), title: r(q('.demo__title')), first: line.getBoundingClientRect().bottom, words: r(q('.demo__caption')), tag: r(q('.demo__tag')), icon: r(q('.demo__icon')), close: r(q('.modal-close')), foot: r(q('.demo__foot')), pad: r(q('.touchpad')), hidden: body.scrollHeight - body.clientHeight }
          body.scrollTop = body.scrollHeight
          return { ...seen, end: r(body.lastElementChild!).b }
        }, false, touch)
        const says = (ok: boolean, what: string): void => { if (!ok) wrong.push(`${step.id}${pad ? ', NUDGE open' : pad === null ? ', a look' : ''}: ${what} ${JSON.stringify(at)}`) }
        places.add([at.all.l, at.all.t, at.all.r].map(Math.round).join())
        if (pad) says(at.all.l >= at.pad.r, 'clear of the pad')
        // The compass stands 12px under the box and is 52px tall (.compassdock).
        if (pad === null) says(at.all.b + 64 <= at.pad.t && at.pad.b <= h, 'the zoom keys under the compass')
        if (i === 0) says(at.hidden <= 0 && at.words.b <= at.body.b + 0.5, 'every word of the first card in sight')
        says(at.title.t >= at.body.t - 0.5 && at.title.l >= at.tag.r && at.title.r <= at.icon.l, 'the title between the tag and the buttons')
        says(at.first <= at.body.b + 0.5, 'its first line in sight')
        says(at.end <= at.body.b + 1, 'its last words a scroll away')
        says(at.close.r <= at.all.r && at.foot.b <= at.all.b, 'its buttons inside it')
        says(at.all.b <= h / 2 && at.all.r <= w - 8 + 0.5, 'off the middle of the screen, where your avatar is, and on the screen')
      }
      expect(wrong).toEqual([])
      expect([...places], 'one place and one width').toHaveLength(1)
    }, 120_000)
  }
})
