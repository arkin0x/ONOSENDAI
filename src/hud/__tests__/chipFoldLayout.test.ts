/**
 * chipFoldLayout.test.ts - the fold arrow right under the lowest chip, measured in a real browser (owner item 69,
 * 2026-12-11: "can we make the collapse chip (that hides every other chip) move as high up as it can while being on a
 * row below the lowest chip?").
 *
 * The top-left stack as App.tsx draws it (InstrumentStack.tsx groups, each piece's own classes, the arrow last), the
 * app's own stylesheet, the row fitted to its fullest case and the arrow placed as the app does on every change
 * (fitStatusRow, liftFoldArrow), in headless Chromium at 390x844 with a finger, 1024x768 and 1440x900 with a mouse, in
 * MAIN (TERRAIN's big compass, where a phone's row holds room for a second line) and in VIEW. In each state the arrow's
 * top is the lowest chip's foot plus the stack's gap:
 *   - few: CHAIN alone in the row (the held room under it empty);
 *   - row full: CHAIN, NEARBY 168 +12, who is here and NOW PLAYING (a second line beside MAIN's compass on a phone);
 *   - many: the row, a notice, the line, XOR BITS, a toast;
 *   - many with XOR BITS 44px tall, as the CHAIN chip (open PR #1235): the arrow follows the real height;
 *   - folded: alone where the first chip would be; and folded in BUILD, under BUILD's bar, which never folds.
 * With the CHAIN chip's panel open the arrow is out of sight with every other chip (styles.css "One chip open") and
 * keeps its box, so it never shows over or under the panel and nothing moves as the panel opens or closes.
 * Nothing is fetched: the page is set from a string. With COLLAPSECHIP_SHOTS=1 each case is also saved as a picture
 * (onosendai/screenshots-collapsechip/test-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { boxesIn, fitStatusRow, liftFoldArrow } from '../InstrumentStack'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('chipFoldLayout: Playwright Chromium is not installed here; the fold arrow layout test is skipped')
const SHOTS = process.env.COLLAPSECHIP_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/screenshots-collapsechip' : null

const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1024x768', w: 1024, h: 768, touch: false },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]

/** The chain chip as hud/ChainExplorer.tsx draws it (the icon, the word, the bar, the LOCAL dot, the chevron), taken from the app. */
const CHAIN = '<button class="explorer__toggle explorer__toggle--compact chamfered is-ok"><svg width="13" height="13" class="explorer__icon"></svg>CHAIN'
  + '<span class="explorer__bar"><i style="transform: scaleX(1);"></i></span><span class="livedot livedot--local"></span><svg width="11" height="11" class="explorer__chev"></svg></button>'
const FULL_ROW = '<button class="statchip statchip--nearby chamfered is-fresh"><svg width="13" height="13"></svg><span class="statchip__n">168</span><span class="statchip__plus">+12</span></button>'
  + '<div class="statchip-wrap" role="status"><button class="statchip statchip--presence chamfered"><svg width="13" height="13"></svg><span class="statchip__n">2</span></button></div>'
  + '<div class="statchip-wrap" role="status"><button class="statchip statchip--audio chamfered"><svg width="13" height="13"></svg><span class="statchip__n">1</span></button></div>'
/** The chain chip's panel, as hud/ChainExplorer.tsx draws it open at the head (its LOCAL / LIVE switch). */
const CHAIN_BODY = '<div class="explorer__body hudplate hudpanel chamfered"><div class="liveswitch"><span class="liveswitch__head">WHO SEES WHAT YOU DO</span>'
  + '<div class="liveswitch__row"><button class="liveswitch__opt liveswitch__opt--local chamfered">LOCAL</button><button class="liveswitch__opt liveswitch__opt--live is-on chamfered">LIVE</button></div>'
  + '<p class="liveswitch__line">LIVE: your moves and what you hide go to the relays.</p></div></div>'
const NOTICE = '<div class="hudnotices" role="status"><div class="hudnotices__first"><button class="hudnotice hudnotice--warn chamfered"><span class="hudnotice__words">PUBLISHING PAUSED</span></button></div></div>'
const LINE = '<div class="explorer linescrub"><div class="explorer__chiprow"><button class="explorer__toggle linescrub__chip chamfered"><span class="explorer__words">HYPERSPACE 105</span></button></div></div>'
/** XOR BITS: its 29px plate as on v2, or 44px tall as the CHAIN chip, its tap area no longer taken back (open PR #1235). */
const bits = (tall: boolean): string => `<div class="bits"><button class="bits__toggle"${tall ? ' style="margin:0"' : ''}><span class="bits__plate hudplate chamfered"${tall ? ' style="height:44px"' : ''}>XOR BITS</span></button></div>`
const TOAST = '<div class="hyperbar hyperbar--found hyperbar--toast" role="status"><span class="hyperbar__text"><span class="hyperbar__meta">Starred</span></span></div>'
const BUILD = '<div class="hyperbar buildbar" role="group"><div class="buildbar__head"><span class="hyperbar__text"><span class="hyperbar__label">BUILD</span></span></div></div>'

type State = 'few' | 'rowFull' | 'many' | 'manyTall' | 'chainOpen' | 'folded' | 'foldedBuild'
const STATES: readonly State[] = ['few', 'rowFull', 'many', 'manyTall', 'chainOpen', 'folded', 'foldedBuild']

/** The stack in `state`, App.tsx's order: the row group, the return group, the statuses, the toasts, then the arrow. */
function stack(state: State): string {
  const folded = state === 'folded' || state === 'foldedBuild'
  const row = folded ? '' : `<div class="explorer"><div class="explorer__chiprow statusrow">${CHAIN}${state === 'rowFull' ? FULL_ROW : ''}</div>${state === 'chainOpen' ? CHAIN_BODY : ''}</div>`
    + (state === 'many' || state === 'manyTall' ? NOTICE : '')
  const status = state === 'many' || state === 'manyTall' ? LINE + bits(state === 'manyTall') : ''
  const toast = state === 'many' || state === 'manyTall' ? TOAST : ''
  return `<div class="instruments instruments--${folded ? 'hidden' : 'shown'}">`
    + `<div class="instruments__group instruments__group--row">${row}</div>`
    + `<div class="instruments__group instruments__group--return">${state === 'foldedBuild' ? BUILD : ''}</div>`
    + `<div class="instruments__group instruments__group--status">${status}</div>`
    + `<div class="instruments__group instruments__group--toast">${toast}</div>`
    + `<button class="chipfold${folded ? ' chipfold--out' : ''}" aria-label="Fold"><span class="chipfold__plate hudplate chamfered"><span class="chipfold__body"></span></span></button></div>`
}

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await chromium.launch() }, 90_000)
afterAll(async () => { await browser?.close() })

type Measured = { arrow: { t: number; b: number; l: number; r: number }; lowest: number | null; stackTop: number; gap: number; panel: { t: number; b: number } | null; seen: boolean }

/** The stack set, the row fitted and the arrow placed as useStatusRowHeight does, then measured. */
async function draw(tab: Page, html: string): Promise<Measured> {
  await tab.evaluate((h) => { document.querySelector('.app')!.innerHTML = h }, html)
  await tab.evaluate(`(() => { const row = document.querySelector('.statusrow'); if (row) { const fit = (${fitStatusRow.toString()})(row);`
    + ` row.classList.toggle('statusrow--tight', fit.tight); row.style.minHeight = fit.reserve > 0 ? fit.reserve + 'px' : '' }`
    + ` const boxesIn = ${boxesIn.toString()}; (${liftFoldArrow.toString()})(document.querySelector('.instruments')) })()`)
  return tab.evaluate(() => {
    const stackEl = document.querySelector('.instruments')!
    const arrowEl = document.querySelector('.chipfold')!
    const a = arrowEl.getBoundingClientRect()
    // The chips: each chip of the row (through its boxless wrappers), and everything else in the groups (the row's own
    // box holds room, not a chip).
    const chips = [...document.querySelectorAll('.statusrow > :not(.statchip-wrap), .statusrow > .statchip-wrap > *, .instruments__group > *:not(.statusrow):not(:has(> .statusrow))')]
      .filter((e) => (e as HTMLElement).offsetHeight > 0)
    const panel = document.querySelector('.explorer__body')?.getBoundingClientRect() ?? null
    return {
      arrow: { t: a.top, b: a.bottom, l: a.left, r: a.right },
      lowest: chips.length ? Math.max(...chips.map((c) => c.getBoundingClientRect().bottom)) : null,
      stackTop: stackEl.getBoundingClientRect().top,
      gap: parseFloat(getComputedStyle(stackEl).rowGap),
      panel: panel ? { t: panel.top, b: panel.bottom } : null,
      seen: getComputedStyle(arrowEl.querySelector('.chipfold__plate')!).visibility === 'visible',
    }
  })
}

async function measureAll(w: number, h: number, touch: boolean, mode: 'MAIN' | 'VIEW'): Promise<Record<State, Measured>> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  if (touch) await (await ctx.newCDPSession(tab)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] })
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  // MAIN is TERRAIN: its view on the page gives the compass its big size (styles.css .app:has(.terrainview)).
  const scene = '<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div>' + (mode === 'MAIN' ? '<div class="terrainview"></div>' : '')
  await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
  const out = {} as Record<State, Measured>
  for (const s of STATES) {
    out[s] = await draw(tab, stack(s) + scene)
    if (SHOTS) await tab.screenshot({ path: `${SHOTS}/test-${w}x${h}-${mode.toLowerCase()}-${s}.png`, clip: { x: 0, y: 0, width: Math.min(w, 560), height: Math.min(h, 360) } })
  }
  await ctx.close()
  return out
}

describe.skipIf(!HAVE_CHROMIUM)('the fold arrow right under the lowest chip, in a real browser', () => {
  for (const { name, w, h, touch } of SIZES) {
    for (const mode of ['MAIN', 'VIEW'] as const) {
      it(`${name} ${mode}: the arrow's top is the lowest chip's foot plus the stack's gap, in every state`, async () => {
        const m = await measureAll(w, h, touch, mode)
        for (const s of ['few', 'rowFull', 'many', 'manyTall', 'foldedBuild'] as const) {
          const { arrow, lowest, gap } = m[s]
          expect(gap, 'the stack\'s gap').toBe(8)
          expect(lowest, `${s}: a chip above the arrow`).not.toBeNull()
          expect(Math.abs(arrow.t - (lowest! + gap)), `${s}: arrow top ${arrow.t}, lowest chip's foot ${lowest} + ${gap}`).toBeLessThanOrEqual(0.5)
        }
        // XOR BITS 44px tall (#1235) takes the arrow down by what it grew: the real height is followed.
        expect(m.manyTall.arrow.t - m.many.arrow.t).toBeGreaterThan(10)
        // Folded with nothing kept: alone where the first chip would be.
        expect(m.folded.lowest).toBeNull()
        expect(Math.abs(m.folded.arrow.t - m.folded.stackTop), 'folded: at the stack\'s top').toBeLessThanOrEqual(0.5)
        expect(Math.abs(m.folded.arrow.t - m.few.stackTop)).toBeLessThanOrEqual(0.5)
        // A row panel open: the arrow out of sight, in the box it had, so nothing moves as the panel opens or closes.
        expect(m.chainOpen.panel, 'the CHAIN panel').not.toBeNull()
        expect(m.few.seen, 'the arrow seen with no panel open').toBe(true)
        expect(m.chainOpen.seen, 'the arrow out of sight while the panel is open').toBe(false)
        expect(Math.abs(m.chainOpen.arrow.t - m.few.arrow.t), 'the arrow keeps its box').toBeLessThanOrEqual(0.5)
      }, 120_000)
    }
  }

  it('390x844 MAIN: the row\'s held room no longer pushes the arrow down when the row is the last line', async () => {
    const m = await measureAll(390, 844, true, 'MAIN')
    // The row holds room for a second line beside TERRAIN's big compass; with CHAIN alone the arrow comes up under it.
    expect(m.few.arrow.t).toBeLessThan(m.rowFull.arrow.t)
    expect(m.few.arrow.t).toBeLessThanOrEqual(12 + 44 + 8 + 0.5)
  }, 120_000)
})
