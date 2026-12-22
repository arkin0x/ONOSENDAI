/**
 * hyperspaceReadyGap.test.ts - HYPERSPACE READY right under the status row on first load, measured in a real browser
 * (owner, 2026-12-11).
 *
 * "When I first load the app and hyperspace gets ready, it has this awkward gap between the other chips and the
 * hyperspace chip. Can you please fix this?" Beside the big compass on a phone the status row keeps room for its
 * fullest case's second line (InstrumentStack.tsx fitStatusRow `reserve`). Only the fold arrow took that room back
 * while the row was the last line above it (owner item 69), so HYPERSPACE READY, the first thing drawn under the row
 * once the line is ready, stood under an empty row. Now the row's box gives the room back to whatever follows it
 * (liftFoldArrow, styles.css .instruments__group--row).
 *
 * The first load as the app runs it: the stack drawn (CHAIN, who is here, NOW PLAYING or not, the fold arrow), the row
 * fitted and placed (useStatusRowHeight), then the line turns ready and the notice line mounts HYPERSPACE READY under
 * the row, and the stack is placed again (its MutationObserver). In headless Chromium at 390x844 and 412x915 upright,
 * in GO (MAIN, the big compass) and VIEW: the notice's top is the foot of the row's lowest chip plus the stack's 8px
 * gap, and the arrow's top is the notice's foot plus the gap. During WALK the fluid pause's word lies over the notice
 * (styles.css .explorer > .fluidnote): over whatever is drawn under the row (a notice, a status chip, a toast) it
 * starts where that does, as on v2, and never covers the fold arrow; with nothing but the arrow under the row it keeps
 * v2's place under the row's held room. And a panel lower in the stack (XOR BITS opened)
 * counts its height cap from its layout place when the row wraps while it is open, not from where the glide under
 * way draws it (statusPanels.ts trackPanelTop). Nothing is fetched: the page is set from a string. With
 * NEARBYGAP_SHOTS=before|after each case is also saved as a picture (onosendai/screenshots-nearbygap/). Skipped, saying
 * so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'
import { boxesIn, fitRowNow, fitStatusRow, liftFoldArrow, readFoldLift, topIn } from '../InstrumentStack'
import { trackPanelTop } from '../statusPanels'
import { FLUID_PAUSED_TEXT } from '../FluidPauseNotice'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('hyperspaceReadyGap: Playwright Chromium is not installed here; the first-load layout test is skipped')
const SHOTS = process.env.NEARBYGAP_SHOTS ? { dir: '/data/Sync/agents/claude/onosendai/screenshots-nearbygap', tag: process.env.NEARBYGAP_SHOTS } : null

const SIZES = [
  { name: '390x844', w: 390, h: 844 },
  { name: '412x915', w: 412, h: 915 },
]

const CHAIN = '<button class="explorer__toggle explorer__toggle--compact chamfered is-ok"><svg width="13" height="13" class="explorer__icon"></svg><span class="explorer__words">CHAIN</span>'
  + '<span class="explorer__bar"><i style="transform: scaleX(1);"></i></span><span class="livedot livedot--live"></span><svg width="12" height="12" class="explorer__chev"></svg></button>'
const PEOPLE = '<div class="statchip-wrap" role="status"><button class="statchip statchip--presence chamfered"><svg width="13" height="13"></svg><span class="statchip__n">2</span></button></div>'
const AUDIO = '<div class="statchip-wrap" role="status"><button class="statchip statchip--audio chamfered"><svg width="13" height="13"></svg><span class="statchip__n">1</span></button></div>'
/** The notice line as hud/NoticeLine.tsx draws HYPERSPACE READY (hud/LineScrubber.tsx, kind line-ready). */
const READY = '<div class="hudnotices" role="status" aria-live="polite"><div class="hudnotices__first"><button type="button" class="hudnotice hudnotice--info chamfered">'
  + '<svg class="hudnotice__icon" width="12" height="12"></svg><span class="hudnotice__words">HYPERSPACE READY</span></button></div></div>'

/** The stack as App.tsx draws it on load: the row group (the CHAIN chip's .explorer, then the notice line), the other groups, the arrow. */
const stack = (audio: boolean): string => '<div class="instruments instruments--shown">'
  + `<div class="instruments__group instruments__group--row"><div class="explorer"><div class="explorer__chiprow statusrow">${CHAIN}${PEOPLE}${audio ? AUDIO : ''}</div></div></div>`
  + '<div class="instruments__group instruments__group--return"></div><div class="instruments__group instruments__group--status"></div><div class="instruments__group instruments__group--toast"></div>'
  + '<button class="chipfold" aria-label="Fold"><span class="chipfold__plate hudplate chamfered"><span class="chipfold__body"></span></span></button></div>'
  + '<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div>'

/** The app's own row fit and stack placing (InstrumentStack.tsx), put on the page as they are. */
const LIB = `window.place = (() => { const rowFits = new WeakMap(); ${[fitStatusRow, boxesIn, topIn, readFoldLift, liftFoldArrow, fitRowNow].map((f) => f.toString()).join('\n')}
  return (glide) => { const stack = document.querySelector('.instruments'); const row = stack.querySelector('.statusrow'); if (row) fitRowNow(row); liftFoldArrow(stack, glide) } })()`

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await layoutBrowser() }, 90_000)
afterAll(async () => { await browser?.close() })

describe.skipIf(!HAVE_CHROMIUM)('HYPERSPACE READY right under the status row on first load, in a real browser', () => {
  for (const { name, w, h } of SIZES) {
    for (const mode of ['GO', 'VIEW'] as const) {
      it(`${name} ${mode}: the notice's top is the row's lowest chip's foot plus the stack's gap, with NOW PLAYING and without`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
          + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
        await tab.evaluate(LIB)
        const seen: string[] = []
        for (const audio of [false, true]) {
          const scene = mode === 'GO' ? '<div class="terrainview"></div>' : ''
          // Load: the stack drawn and placed.
          await tab.evaluate((html) => { document.querySelector('.app')!.innerHTML = html }, stack(audio) + scene)
          await tab.evaluate(() => (window as unknown as { place: (g: boolean) => void }).place(false))
          // The line turns ready: the notice line mounts under the row, and the stack is placed again.
          await tab.evaluate((html) => { document.querySelector('.explorer')!.insertAdjacentHTML('afterend', html) }, READY)
          await tab.evaluate(() => (window as unknown as { place: (g: boolean) => void }).place(true))
          // Layout boxes (offsetTop), which a glide does not move.
          const m = await tab.evaluate(() => {
            const stackEl = document.querySelector<HTMLElement>('.instruments')!
            const top = stackEl.getBoundingClientRect().top
            const at = (el: HTMLElement): number => {
              let t = 0
              let e: HTMLElement | null = el
              while (e && e !== stackEl) { t += e.offsetTop; e = e.offsetParent as HTMLElement | null }
              return top + t
            }
            const chips = [...document.querySelectorAll<HTMLElement>('.statusrow > :not(.statchip-wrap), .statusrow > .statchip-wrap > *')].filter((e) => e.offsetHeight > 0)
            const notice = document.querySelector<HTMLElement>('.hudnotices')!
            const arrow = document.querySelector<HTMLElement>('.chipfold')!
            return {
              foot: Math.max(...chips.map((c) => at(c) + c.offsetHeight)),
              notice: at(notice), noticeFoot: at(notice) + notice.offsetHeight,
              arrow: at(arrow),
              gap: parseFloat(getComputedStyle(stackEl).rowGap),
              kept: (document.querySelector('.statusrow') as HTMLElement).style.minHeight,
            }
          })
          seen.push(`${audio ? 'with' : 'without'} NOW PLAYING: chips' foot ${m.foot}, HYPERSPACE READY top ${m.notice}, arrow ${m.arrow}, row kept ${m.kept || 'none'}`)
          if (SHOTS) {
            await tab.evaluate(() => { for (const a of document.getAnimations()) a.finish() })
            await tab.screenshot({ path: `${SHOTS.dir}/${SHOTS.tag}-hyperspace-${name}-${mode.toLowerCase()}-${audio ? 'nowplaying' : 'no-nowplaying'}.png` })
          }
          expect(m.gap, 'the stack\'s gap').toBe(8)
          expect(m.notice, `${audio ? 'with' : 'without'} NOW PLAYING: HYPERSPACE READY's top`).toBeCloseTo(m.foot + m.gap, 1)
          expect(m.arrow, 'the arrow under it').toBeCloseTo(m.noticeFoot + m.gap, 1)
        }
        console.log(`hyperspaceReady ${name} ${mode}:\n  ${seen.join('\n  ')}`)
        await ctx.close()
      }, 60_000)
    }
  }
})

const TOAST = '<div class="hyperbar hyperbar--found hyperbar--toast" role="status"><span class="hyperbar__text"><span class="hyperbar__meta">Starred</span></span></div>'
const NOTE = `<span class="fluidnote is-paused is-on" role="status" aria-live="polite">${FLUID_PAUSED_TEXT}</span>`
const NEARBY = '<button class="statchip statchip--nearby chamfered is-fresh"><svg width="13" height="13"></svg><span class="statchip__n">168</span><span class="statchip__plus">+12</span></button>'
/** XOR BITS open (hud/BitReadout.tsx): the chip stays in the stack's flow, its readout laid under it. (The line scrubber's
 * open body leaves the flow for the stack's top, styles.css .linescrub:has(> .explorer__body), so a wrap never moves it.) */
const BITS = '<div class="bits"><button class="bits__toggle"><span class="bits__plate hudplate chamfered">XOR BITS</span></button>'
  + '<div class="bits__grid hudplate hudpanel chamfered"><div style="height: 900px"></div></div></div>'

/** A status chip under the row: the line with a destination set (hud/LineScrubber.tsx, closed). */
const LINE = '<div class="explorer linescrub"><div class="explorer__chiprow"><button class="hudnotice hudnotice--info chamfered linescrub__chip"><span class="hudnotice__words">HYPERSPACE 105</span></button></div></div>'

/** The stack with the fluid pause's word on, during WALK: a notice under the row or not, a status chip or not, a toast or not. */
const walkStack = (notice: boolean, toast: boolean, status = false): string => '<div class="instruments instruments--shown">'
  + `<div class="instruments__group instruments__group--row"><div class="explorer"><div class="explorer__chiprow statusrow">${CHAIN}${PEOPLE}</div>${NOTE}</div>${notice ? READY : ''}</div>`
  + `<div class="instruments__group instruments__group--return"></div><div class="instruments__group instruments__group--status">${status ? LINE : ''}</div><div class="instruments__group instruments__group--toast">${toast ? TOAST : ''}</div>`
  + '<button class="chipfold" aria-label="Fold"><span class="chipfold__plate hudplate chamfered"><span class="chipfold__body"></span></span></button></div>'
  + '<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div><div class="terrainview"></div>'

async function page(w: number, h: number): Promise<{ tab: import('playwright').Page; close: () => Promise<void> }> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
  await tab.evaluate(LIB)
  return { tab, close: () => ctx.close() }
}

type Rect = { t: number; b: number; l: number; r: number }
const overlaps = (a: Rect, b: Rect): boolean => a.t < b.b - 0.5 && b.t < a.b - 0.5 && a.l < b.r - 0.5 && b.l < a.r - 0.5

describe.skipIf(!HAVE_CHROMIUM)('the fluid pause\'s word in GO, over what is under the row or not', () => {
  for (const { name, w, h } of [...SIZES, { name: '390x664', w: 390, h: 664 }]) {
    it(`${name} GO: over whatever is under the row it starts where that does and never covers the arrow; with nothing, v2's place`, async () => {
      const { tab, close } = await page(w, h)
      const CASES = [
        { notice: true, toast: false, status: false },
        { notice: true, toast: true, status: false },
        { notice: false, toast: true, status: false },
        { notice: false, toast: false, status: true },
        { notice: false, toast: false, status: false },
      ]
      for (const { notice, toast, status } of CASES) {
        await tab.evaluate((html) => { document.querySelector('.app')!.innerHTML = html }, walkStack(notice, toast, status))
        await tab.evaluate(() => (window as unknown as { place: (g: boolean) => void }).place(false))
        const m = await tab.evaluate(() => {
          const r = (q: string): { t: number; b: number; l: number; r: number } | null => {
            const e = document.querySelector(q)
            if (!e) return null
            const b = e.getBoundingClientRect()
            return { t: b.top, b: b.bottom, l: b.left, r: b.right }
          }
          const explorer = document.querySelector<HTMLElement>('.instruments__group--row > .explorer')!
          return {
            note: r('.fluidnote')!, arrow: r('.chipfold__plate')!, toast: r('.hyperbar--toast'),
            // The first thing drawn under the row: the notice line, the status chip or the toast.
            first: r('.hudnotices') ?? r('.linescrub') ?? r('.hyperbar--toast'),
            explorerFoot: explorer.getBoundingClientRect().top + explorer.offsetHeight,
          }
        })
        const what = `${notice ? 'a notice' : 'no notice'}, ${status ? 'a status chip' : 'no status chip'}, ${toast ? 'a toast' : 'no toast'}`
        if (SHOTS) await tab.screenshot({ path: `${SHOTS.dir}/${SHOTS.tag}-fluidnote-${name}-go-${notice ? 'notice' : 'no-notice'}-${status ? 'status' : 'no-status'}-${toast ? 'toast' : 'no-toast'}.png` })
        expect(overlaps(m.note, m.arrow), `${what}: the word over the arrow (${m.note.t}-${m.note.b} / ${m.arrow.t}-${m.arrow.b})`).toBe(false)
        if (m.first) {
          // Over what is under the row, as on v2: starting where it does.
          expect(m.note.t, `${what}: the word starts with what is under the row`).toBeCloseTo(m.first.t - 2, 0)
          if (notice && m.toast) expect(overlaps(m.note, m.toast), `${what}: the word over the toast`).toBe(false)
        } else {
          // Nothing but the arrow under the row: v2's place, under the row's whole box, its held room and all.
          expect(m.note.t, `${what}: v2's place`).toBeCloseTo(m.explorerFoot + 6, 0)
        }
      }
      await close()
    }, 60_000)
  }
})

describe.skipIf(!HAVE_CHROMIUM)('a lower panel\'s height cap when the row wraps while it is open (XOR BITS)', () => {
  for (const { name, w, h } of SIZES) {
    it(`${name} GO: XOR BITS's readout counts its cap from its layout place, not where the glide draws it`, async () => {
      const { tab, close } = await page(w, h)
      const html = '<div class="instruments instruments--shown">'
        + `<div class="instruments__group instruments__group--row"><div class="explorer"><div class="explorer__chiprow statusrow">${CHAIN}${PEOPLE}</div></div></div>`
        + `<div class="instruments__group instruments__group--return"></div><div class="instruments__group instruments__group--status">${BITS}</div><div class="instruments__group instruments__group--toast"></div>`
        + '<button class="chipfold" aria-label="Fold"><span class="chipfold__plate hudplate chamfered"><span class="chipfold__body"></span></span></button></div>'
        + '<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div><div class="terrainview"></div>'
      await tab.evaluate((h) => { document.querySelector('.app')!.innerHTML = h }, html)
      await tab.evaluate(() => (window as unknown as { place: (g: boolean) => void }).place(false))
      // The readout measures its top as its ref does (usePanelTop), and again on every stack change.
      await tab.evaluate(`window.panels = (() => { const panelMeasures = new Set(); ${trackPanelTop.toString()}
        trackPanelTop(document.querySelector('.bits__grid')); return { again: () => { for (const m of panelMeasures) m() } } })()`)
      const before = await tab.evaluate(() => document.querySelector<HTMLElement>('.bits__grid')!.style.getPropertyValue('--hudpanel-top'))
      // NEARBY and NOW PLAYING come: the row wraps; the stack is placed with its glide, then measured again (its ResizeObserver).
      const m = await tab.evaluate(([nearby, audio]) => {
        const row = document.querySelector('.statusrow')!
        row.insertAdjacentHTML('beforeend', nearby + audio)
        ;(window as unknown as { place: (g: boolean) => void }).place(true)
        const body = document.querySelector<HTMLElement>('.bits__grid')!
        const anims = document.getAnimations().filter((a) => (a as Animation).id === 'fold-follow')
        for (const a of anims) { a.pause(); a.currentTime = 0 }
        ;(window as unknown as { panels: { again: () => void } }).panels.again()
        const stackEl = document.querySelector<HTMLElement>('.instruments')!
        const cap = parseFloat(body.style.getPropertyValue('--hudpanel-top'))
        const drawn = body.getBoundingClientRect().top - stackEl.getBoundingClientRect().top
        for (const a of anims) a.finish()
        const rest = body.getBoundingClientRect().top - stackEl.getBoundingClientRect().top
        return { cap, drawn, rest, anims: anims.length }
      }, [NEARBY, AUDIO] as const)
      expect(m.anims, 'the row wrapped, and what is under it glides').toBeGreaterThan(0)
      expect(m.rest - parseFloat(before), `the readout laid out a line further down: before ${before}, ${JSON.stringify(m)}`).toBeGreaterThan(30)
      expect(Math.abs(m.drawn - m.rest), 'drawn where it was as the glide starts').toBeGreaterThan(30)
      expect(Math.abs(m.cap - Math.round(m.rest)), `the cap from ${m.cap}, laid out at ${m.rest}, drawn at ${m.drawn}`).toBeLessThanOrEqual(0.5)
      await close()
    }, 60_000)
  }
})
