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
 * gap, and the arrow's top is the notice's foot plus the gap. Nothing is fetched: the page is set from a string. With
 * NEARBYGAP_SHOTS=before|after each case is also saved as a picture (onosendai/screenshots-nearbygap/). Skipped, saying
 * so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { boxesIn, fitRowNow, fitStatusRow, liftFoldArrow, readFoldLift, topIn } from '../InstrumentStack'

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
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await chromium.launch() }, 90_000)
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
