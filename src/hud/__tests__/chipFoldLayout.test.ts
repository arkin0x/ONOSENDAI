/**
 * chipFoldLayout.test.ts - the fold arrow right under the lowest chip, measured in a real browser (owner item 69,
 * 2026-12-11: "can we make the collapse chip (that hides every other chip) move as high up as it can while being on a
 * row below the lowest chip?").
 *
 * The top-left stack as App.tsx draws it (InstrumentStack.tsx groups, each piece's own classes, the arrow last), the
 * app's own stylesheet, the row fitted to its fullest case and the arrow placed as the app does on every change
 * (fitStatusRow, liftFoldArrow), in headless Chromium at 390x844 with a finger, 1024x768 and 1440x900 with a mouse, in
 * MAIN (TERRAIN's big compass, where a phone's row holds room for a second line) and in VIEW. The stack runs across
 * (owner, 2027-01-02: "not every chip needs to be on its own row"): in each state the arrow stands beside the last chip
 * where its row has room, else its top is the lowest chip's foot plus the stack's gap, and never over a chip:
 *   - few: CHAIN alone in the row (the held room under it empty);
 *   - row full: CHAIN, NEARBY 168 +12, who is here and NOW PLAYING (a second line beside MAIN's compass on a phone);
 *   - many: the row, a notice, the line, XOR BITS, a toast;
 *   - many with XOR BITS drawn 20px taller than v2's 44px plate (#1235 made it the row's height, so the old 44px
 *     variant became the plain case): the arrow keeps clear of the real height;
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
import { boxesIn, fitRowNow, fitStatusRow, liftFoldArrow, readFoldLift, topIn } from '../InstrumentStack'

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
/** XOR BITS: its plate as on v2 (the row's 44px, #1235), or 64px tall with its tap area grown to hold it, to see the arrow follow. */
const bits = (tall: boolean): string => `<div class="bits"><button class="bits__toggle"${tall ? ' style="height:auto"' : ''}><span class="bits__plate hudplate chamfered"${tall ? ' style="height:64px"' : ''}>XOR BITS</span></button></div>`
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

type Rect = { t: number; b: number; l: number; r: number }
type Measured = { arrow: Rect; chips: Rect[]; lowest: number | null; stackTop: number; gap: number; panel: { t: number; b: number } | null; seen: boolean }

/**
 * The app's own row fit and arrow placing (InstrumentStack.tsx), put on the page as they are, as `window.fold`: what
 * useStatusRowHeight runs on every change of the stack and ChipFold's prepareMove runs before a fold or an unfold.
 */
const LIB = `window.fold = (() => { const rowFits = new WeakMap(); ${[fitStatusRow, boxesIn, topIn, readFoldLift, liftFoldArrow, fitRowNow].map((f) => f.toString()).join('\n')}
  return { fitRowNow, liftFoldArrow, readFoldLift } })()`
type Fold = { fitRowNow: (row: HTMLElement) => void; liftFoldArrow: (stack: HTMLElement, glide?: boolean) => void }

/** The stack set, the row fitted and the arrow placed as useStatusRowHeight does, then measured. */
async function draw(tab: Page, html: string): Promise<Measured> {
  await tab.evaluate((h) => { document.querySelector('.app')!.innerHTML = h }, html)
  await tab.evaluate(() => {
    const fold = (window as unknown as { fold: Fold }).fold
    const row = document.querySelector<HTMLElement>('.statusrow')
    if (row) fold.fitRowNow(row)
    fold.liftFoldArrow(document.querySelector<HTMLElement>('.instruments')!)
  })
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
      chips: chips.map((c) => { const r = c.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right } }),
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
  await tab.evaluate(LIB)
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
          // The stack runs across (owner, 2027-01-02): the arrow stands beside the last chip where its row has room, else
          // right under the lowest chip; never lower, never over a chip.
          expect(arrow.t, `${s}: arrow top ${arrow.t}, no lower than the lowest chip's foot ${lowest} + ${gap}`).toBeLessThanOrEqual(lowest! + gap + 0.5)
          if (arrow.t > lowest! - 0.5) expect(Math.abs(arrow.t - (lowest! + gap)), `${s}: under the chips, right under the lowest`).toBeLessThanOrEqual(0.5)
          for (const c of m[s].chips) expect(c.l < arrow.r - 0.5 && arrow.l < c.r - 0.5 && c.t < arrow.b - 0.5 && arrow.t < c.b - 0.5, `${s}: the arrow over a chip ${JSON.stringify(c)}`).toBe(false)
        }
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

  /**
   * A page at 390x844 in MAIN (TERRAIN's big compass, where the row holds room for a second line), the app's fit and
   * placing on it; `reduced` asks for reduced motion.
   */
  async function phone(reduced = false): Promise<{ tab: Page; close: () => Promise<void> }> {
    const ctx = await browser!.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: reduced ? 'reduce' : 'no-preference' })
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    // Transitions off as above, but not the glide under test (the Web Animations API, which no stylesheet stops).
    await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
      + `<style>${CHAMFER}\n${CSS}\n*{transition:none !important}</style></head><body><div class="app"></div></body></html>`)
    await tab.evaluate(LIB)
    return { tab, close: () => ctx.close() }
  }
  const SCENE = '<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div><div class="terrainview"></div>'
  /** The row's other chips put in or taken out after the stack is up, and the stack placed again as its observer does. */
  const setRow = (tab: Page, full: boolean, glide: boolean): Promise<void> => tab.evaluate(([full, glide, chips]) => {
    const fold = (window as unknown as { fold: Fold }).fold
    const row = document.querySelector<HTMLElement>('.statusrow')!
    while (row.children.length > 1) row.lastElementChild!.remove()
    if (full) row.insertAdjacentHTML('beforeend', chips as string)
    fold.fitRowNow(row)
    fold.liftFoldArrow(document.querySelector<HTMLElement>('.instruments')!, glide as boolean)
  }, [full, glide, FULL_ROW] as const)
  /** The arrow's layout top (offsetTop, which a glide does not move), where it is drawn, and its glide if any. */
  const arrowNow = (tab: Page, at?: number): Promise<{ layout: number; drawn: number; anims: number; ms: number; ease: string; z: string; lowest: number }> => tab.evaluate((at) => {
    const stack = document.querySelector<HTMLElement>('.instruments')!
    const arrow = stack.querySelector<HTMLElement>(':scope > .chipfold')!
    const anims = arrow.getAnimations().filter((a) => a.id === 'fold-follow')
    if (at !== undefined) for (const a of anims) { a.pause(); a.currentTime = at }
    const timing = anims[0]?.effect?.getComputedTiming()
    const chips = [...document.querySelectorAll('.statusrow > :not(.statchip-wrap), .statusrow > .statchip-wrap > *')].filter((e) => (e as HTMLElement).offsetHeight > 0)
    return {
      layout: stack.getBoundingClientRect().top + arrow.offsetTop,
      drawn: arrow.getBoundingClientRect().top,
      anims: anims.length,
      ms: Number(timing?.duration ?? 0),
      ease: String(timing?.easing ?? ''),
      z: arrow.style.zIndex,
      lowest: Math.max(...chips.map((c) => c.getBoundingClientRect().bottom)),
    }
  }, at)

  it('390x844 MAIN: a row wrapping or unwrapping after mount glides the arrow, the fold\'s own glide, never a jump', async () => {
    const { tab, close } = await phone()
    await draw(tab, stack('few') + SCENE)
    const few = await arrowNow(tab)
    // NEARBY, who is here and NOW PLAYING come: the row wraps onto its second line.
    await setRow(tab, true, true)
    const wrapped = await arrowNow(tab, 0)
    expect(Math.abs(wrapped.layout - (wrapped.lowest + 8)), 'laid out under the second line').toBeLessThanOrEqual(0.5)
    expect(wrapped.layout - few.layout, 'a line further down').toBeGreaterThan(30)
    expect(wrapped.anims, 'one glide').toBe(1)
    expect(wrapped.ms).toBe(320)
    expect(wrapped.ease.replace(/\s/g, '')).toBe('cubic-bezier(0.65,0,0.35,1)')
    expect(Math.abs(wrapped.drawn - few.layout), 'the glide starts where the arrow was').toBeLessThanOrEqual(0.5)
    expect(wrapped.z, 'going down it slides under the chip that wrapped').toBe('-1')
    const mid = await arrowNow(tab, 160)
    expect(mid.drawn).toBeGreaterThan(few.layout + 1)
    expect(mid.drawn).toBeLessThan(wrapped.layout - 1)
    const end = await arrowNow(tab, 319.9)
    expect(Math.abs(end.drawn - wrapped.layout)).toBeLessThanOrEqual(0.5)
    // They go again: the row unwraps and the arrow glides back up, from where it is drawn.
    await tab.evaluate(() => { for (const a of document.querySelector('.chipfold')!.getAnimations()) a.finish() })
    await setRow(tab, false, true)
    const back = await arrowNow(tab, 0)
    expect(Math.abs(back.layout - few.layout)).toBeLessThanOrEqual(0.5)
    expect(back.anims).toBe(1)
    expect(Math.abs(back.drawn - wrapped.layout), 'the glide up starts where the arrow was').toBeLessThanOrEqual(0.5)
    expect(back.z).toBe('')
    // Placed again with nothing changed: no new glide.
    await tab.evaluate(() => { for (const a of document.querySelector('.chipfold')!.getAnimations()) a.finish() })
    await setRow(tab, false, true)
    expect((await arrowNow(tab)).anims).toBe(0)
    await close()
  }, 120_000)

  it('390x844 MAIN: no glide while the chips fold or unfold, nor with reduced motion; it lands in place at once', async () => {
    for (const reduced of [false, true]) {
      const { tab, close } = await phone(reduced)
      await draw(tab, stack('few') + SCENE)
      if (!reduced) await tab.evaluate(() => { document.querySelector('.instruments')!.className = 'instruments instruments--entering' })
      await setRow(tab, true, true)
      const m = await arrowNow(tab)
      expect(m.anims, reduced ? 'reduced motion' : 'entering').toBe(0)
      expect(Math.abs(m.layout - (m.lowest + 8))).toBeLessThanOrEqual(0.5)
      await close()
    }
  }, 120_000)

  it('390x844 MAIN and VIEW: on an unfold the arrow is placed for the fitted row, so its glide down starts in the corner', async () => {
    for (const main of [true, false]) {
      const { tab, close } = await phone()
      const scene = main ? SCENE : SCENE.replace('<div class="terrainview"></div>', '')
      // At rest with the row full, as the app draws it.
      await draw(tab, stack('rowFull') + scene)
      const rest = await arrowNow(tab)
      // Folded, then the row drawn again as React mounts it on the way back: no tight class, no held height yet.
      const html = stack('rowFull').replace('instruments--shown', 'instruments--arriving')
      await tab.evaluate((h) => { document.querySelector('.app')!.innerHTML = h }, html + scene)
      const m = await tab.evaluate(() => {
        const fold = (window as unknown as { fold: Fold }).fold
        const stackEl = document.querySelector<HTMLElement>('.instruments')!
        const arrow = stackEl.querySelector<HTMLElement>(':scope > .chipfold')!
        const unfitted = arrow.offsetTop
        // What prepareMove does first (hud/ChipFold.tsx): the row fitted, the arrow placed, then its glide's start.
        fold.fitRowNow(stackEl.querySelector<HTMLElement>('.statusrow')!)
        fold.liftFoldArrow(stackEl)
        const dy = 0 - arrow.offsetTop
        arrow.style.setProperty('--fold-dy', `${dy}px`)
        return { unfitted, top: stackEl.getBoundingClientRect().top, layout: stackEl.getBoundingClientRect().top + arrow.offsetTop, drawn: arrow.getBoundingClientRect().top }
      })
      expect(Math.abs(m.layout - rest.layout), `${main ? 'MAIN' : 'VIEW'}: the unfold aims at the arrow's place at rest`).toBeLessThanOrEqual(0.5)
      expect(Math.abs(m.drawn - m.top), 'its first frame in the corner, never above the screen').toBeLessThanOrEqual(0.5)
      await close()
    }
  }, 120_000)

  it('390x844 MAIN: a box laid over the row out of the flow (absolute) is not a line', async () => {
    const { tab, close } = await phone()
    await draw(tab, stack('few') + SCENE)
    const few = await arrowNow(tab)
    await tab.evaluate(() => {
      const fold = (window as unknown as { fold: Fold }).fold
      document.querySelector('.statusrow')!.insertAdjacentHTML('beforeend', '<span style="position:absolute;left:0;top:70px;width:80px;height:30px"></span>')
      fold.liftFoldArrow(document.querySelector<HTMLElement>('.instruments')!, true)
    })
    const m = await arrowNow(tab)
    expect(Math.abs(m.layout - few.layout)).toBeLessThanOrEqual(0.5)
    expect(m.anims).toBe(0)
    await close()
  }, 120_000)
})

describe('the unfold places the arrow for the fitted row (hud/ChipFold.tsx prepareMove)', () => {
  it('fits the row before it places the arrow, and both before it reads where the arrow is', () => {
    const src = readFileSync(fileURLToPath(new URL('../ChipFold.tsx', import.meta.url)), 'utf8')
    const body = src.slice(src.indexOf('function prepareMove'))
    const fit = body.indexOf('fitRowNow(row)')
    const lift = body.indexOf('liftFoldArrow(stack)')
    const read = body.indexOf('arrow.offsetTop')
    expect(fit).toBeGreaterThan(0)
    expect(lift).toBeGreaterThan(fit)
    expect(read).toBeGreaterThan(lift)
  })
})
