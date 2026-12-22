/**
 * chipOpenLayout.test.tsx - a top chip's panel open, measured in a real browser (owner, 2026-12-05).
 *
 * "When I open hyperspace from the overlay from the 3D compass, I feel like this could be moved up closer to the top
 * of the screen. There's a lot of wasted space. ... We should still see the hyperspace button at the very top and the
 * overlay just below it." Then, of the CHAIN chip's panel beside the small compass: "I do like that the panel is larger
 * ... and the 3D compass shrinks. ... That could be the default behavior and then the compass comes back to full size
 * when the chip is closed." And of the I-SPACE plate that showed under the small compass: "that probably shouldn't
 * happen."
 *
 * The top-left stack as App.tsx draws it (InstrumentStack.tsx groups, each piece's own classes) with the real line
 * scrubber (hud/LineScrubber.tsx) and the real plane mark (hud/PlaneChip.tsx), the app's own stylesheet, in headless
 * Chromium at 412x915, 360x800 and 390x844 upright and 844x390 and 740x360 on its side with a finger, and 1280x800 with a
 * mouse, in MAIN (TERRAIN's big compass) and in VIEW. With the HYPERSPACE chip open:
 *   - the chip's top is the status row's top, the first chip's place while the chips show;
 *   - the overlay starts right under the chip and fits on screen (what does not fit scrolls inside it);
 *   - the compass is at its small size (VIEW's), and the overlay ends short of it, never under it;
 *   - upright, the overlay ends above the reticle; on its side, it stops short of it.
 * With the CHAIN chip's panel open: the compass is small and the panel reaches to just short of it. In MAIN, with any
 * panel open or none, the plane is the letter on the compass's corner, inside the compass's box, never a plate of its
 * own (in VIEW too, owner, 2026-12-05). Closed again, every chip in the stack and the compass are back in the boxes
 * they had before.
 * scripts/hyperspace-top-layout.mjs checks the same in the whole app.
 * Nothing is fetched: the page is set from a string. With CHIPOPEN_SHOTS=1 each case is also saved as a picture
 * (onosendai/hyperspace-top/shots/test-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { LineScrubber } from '../LineScrubber'
import { PlaneChip } from '../PlaneChip'
import { useHyperspace } from '../../store/useHyperspace'
import { useCyberspace } from '../../store/useCyberspace'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('chipOpenLayout: Playwright Chromium is not installed here; the open chip layout test is skipped')
const SHOTS = process.env.CHIPOPEN_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/hyperspace-top/shots' : null

const SIZES = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '360x800', w: 360, h: 800, touch: true },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '740x360', w: 740, h: 360, touch: true },
  { name: '1280x800', w: 1280, h: 800, touch: false },
]

/** The chain chip's panel, as hud/ChainExplorer.tsx draws it open at the head (its LOCAL / LIVE switch). */
const CHAIN_BODY = '<div class="explorer__body hudplate hudpanel chamfered"><div class="liveswitch"><span class="liveswitch__head">WHO SEES WHAT YOU DO</span>'
  + '<div class="liveswitch__row"><button class="liveswitch__opt liveswitch__opt--local chamfered">LOCAL</button><button class="liveswitch__opt liveswitch__opt--live is-on chamfered">LIVE</button></div>'
  + '<p class="liveswitch__line">LIVE: your moves and what you hide go to the relays.</p></div></div>'

/**
 * The stack, App.tsx's order: the status row (the chain chip, NEARBY and who is here), a notice under it, in VIEW the
 * VIEWING bar, the line scrubber among the statuses, a toast, and the fold arrow under all of it.
 */
const stack = (scrub: string, chainOpen: boolean, view: boolean): string => '<div class="instruments instruments--shown">'
  + '<div class="instruments__group instruments__group--row"><div class="explorer"><div class="explorer__chiprow statusrow">'
  + '<button class="explorer__toggle explorer__toggle--compact chamfered is-ok"><span class="explorer__words">CHAIN</span></button>'
  + '<button class="statchip statchip--nearby chamfered"><span class="statchip__n">4</span></button>'
  + '<div class="statchip-wrap" role="status"><button class="statchip statchip--presence chamfered"><span class="statchip__n">2</span></button></div>'
  + `</div>${chainOpen ? CHAIN_BODY : ''}</div>`
  + '<div class="hudnotices" role="status"><div class="hudnotices__first"><button class="hudnotice hudnotice--warn chamfered"><span class="hudnotice__words">PUBLISHING PAUSED</span></button></div></div></div>'
  + `<div class="instruments__group instruments__group--return">${view ? '<div class="hyperbar" role="status"><span class="hyperbar__text"><span class="hyperbar__label">VIEWING</span><span class="hyperbar__meta">BLOCK 105</span></span><button class="hyperbar__end">RETURN</button></div>' : ''}</div>`
  + `<div class="instruments__group instruments__group--status">${scrub}</div>`
  + '<div class="instruments__group instruments__group--toast"><div class="hyperbar hyperbar--toast"><span class="hyperbar__text"><span class="hyperbar__meta">Starred</span></span></div></div>'
  + '<button class="chipfold chamfered" aria-label="Fold">‹</button></div>'

const markup: Record<string, string> = {}

beforeAll(async () => {
  // The line ready, its tip known, a destination set so the chip shows closed too (HYPERSPACE 105 in its slot).
  useHyperspace.setState((s) => ({ sync: { ...s.sync, status: 'ready', loaded: 978896, total: 978896 }, tipHeight: 978895, destination: 105, scrubHeight: null }))
  markup.scrubClosed = renderToString(createElement(LineScrubber))
  useHyperspace.setState({ scrubHeight: 978895 })
  markup.scrubOpen = renderToString(createElement(LineScrubber))
  useHyperspace.setState({ scrubHeight: null })
  // MAIN walks (TERRAIN's first person): the plane as a letter; VIEW has a cursor: its plate.
  useCyberspace.setState({ walking: true })
  markup.planeMain = renderToString(createElement(PlaneChip))
  useCyberspace.setState({ walking: false })
  markup.planeView = renderToString(createElement(PlaneChip))
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 90_000)
let browser: Browser | null = null
afterAll(async () => { await browser?.close() })

type Box = { l: number; t: number; r: number; b: number }
type Measured = {
  row: Box; chip: Box | null; body: Box | null; scrolls: boolean; chain: Box | null
  compass: Box; plate: Box | null; letter: Box | null; kids: (Box | null)[]; vw: number; vh: number; small: number
}

/** The page in each state: closed, the line scrubber open, the chain chip's panel open, closed again. */
async function measureAll(w: number, h: number, touch: boolean, mode: 'MAIN' | 'VIEW'): Promise<Record<'closed' | 'scrub' | 'chain' | 'again', Measured>> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  if (touch) await (await ctx.newCDPSession(tab)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] })
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  const view = mode === 'VIEW'
  const scene = (scrub: string, chainOpen: boolean): string => stack(scrub, chainOpen, view)
    + `<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div>${view ? markup.planeView : markup.planeMain}</div>`
    // MAIN is TERRAIN: its view on the page is what gives the compass its big size (styles.css .app:has(.terrainview)).
    + (view ? '' : '<div class="terrainview"></div>')
  await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important}</style></head><body><div class="app">${scene(markup.scrubClosed!, false)}</div></body></html>`)
  const read = async (): Promise<Measured> => tab.evaluate(() => {
    const box = (e: Element | null): { l: number; t: number; r: number; b: number } | null => {
      if (!e || getComputedStyle(e).display === 'none') return null
      const r = e.getBoundingClientRect()
      return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null
    }
    const body = document.querySelector('.linescrub .explorer__body') as HTMLElement | null
    // The scrubber's body measures its own top as the app's ref does (statusPanels.ts trackPanelTop), for its height cap.
    const stackEl = document.querySelector('.instruments')!
    if (body) body.style.setProperty('--hudpanel-top', `${Math.max(0, Math.round(body.getBoundingClientRect().top - stackEl.getBoundingClientRect().top))}px`)
    const kids = [...document.querySelectorAll('.instruments__group > *:not(.linescrub), .instruments > .chipfold, .statusrow > *')]
    return {
      row: box(document.querySelector('.statusrow'))!,
      chip: box(document.querySelector('.linescrub__chip')),
      body: box(body),
      scrolls: body ? body.scrollHeight > body.clientHeight + 1 && getComputedStyle(body).overflowY === 'auto' : false,
      chain: box(document.querySelector('.explorer__chiprow ~ .explorer__body')),
      compass: box(document.querySelector('.compass-3d'))!,
      plate: box(document.querySelector('.planechip')),
      letter: box(document.querySelector('.planeletter')),
      kids: kids.map(box),
      vw: innerWidth,
      vh: innerHeight,
      // The compass's size outside TERRAIN (VIEW's), on the root.
      small: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--compass-size')),
    }
  })
  const set = async (scrub: string, chainOpen: boolean): Promise<void> => {
    await tab.evaluate((html) => { document.querySelector('.app')!.innerHTML = html }, scene(scrub, chainOpen))
  }
  const shot = async (what: string): Promise<void> => { if (SHOTS) await tab.screenshot({ path: `${SHOTS}/test-${w}x${h}-${mode.toLowerCase()}-${what}.png` }) }
  const closed = await read(); await shot('closed')
  await set(markup.scrubOpen!, false)
  const scrub = await read(); await shot('hyperspace')
  await set(markup.scrubClosed!, true)
  const chain = await read(); await shot('chain')
  await set(markup.scrubClosed!, false)
  const again = await read()
  await ctx.close()
  return { closed, scrub, chain, again }
}

describe.skipIf(!HAVE_CHROMIUM)('a top chip open, in a real browser', () => {
  for (const { name, w, h, touch } of SIZES) {
    for (const mode of ['MAIN', 'VIEW'] as const) {
      it(`${name} ${mode}: HYPERSPACE at the top with its overlay under it, the compass small while any chip is open, back after`, async () => {
        const m = await measureAll(w, h, touch, mode)
        const { closed, scrub, chain, again } = m
        // The compass's small size is VIEW's, whatever the mode.
        const small = closed.small
        expect(small).toBeGreaterThan(40)
        if (mode === 'VIEW') expect(closed.compass.r - closed.compass.l).toBeCloseTo(small, 0)
        else expect(closed.compass.r - closed.compass.l, 'MAIN\'s compass full size, closed').toBeGreaterThan(small + 20)

        // HYPERSPACE open: the chip at the row's top, the overlay right under it, on screen, short of the compass.
        expect(scrub.chip, 'the HYPERSPACE chip').not.toBeNull()
        expect(scrub.body, 'the overlay').not.toBeNull()
        const chip = scrub.chip!, body = scrub.body!
        expect(Math.abs(chip.t - closed.row.t), `chip top ${chip.t}, the row's ${closed.row.t}`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(chip.l - closed.row.l), 'chip left on the row\'s').toBeLessThanOrEqual(0.5)
        expect(Math.abs(body.t - (chip.b + 6)), `overlay top ${body.t}, chip foot ${chip.b}`).toBeLessThanOrEqual(1)
        expect(body.l).toBeGreaterThanOrEqual(0)
        expect(body.r).toBeLessThanOrEqual(scrub.vw)
        expect(body.b, 'the overlay\'s foot on screen').toBeLessThanOrEqual(scrub.vh)
        if (body.b - body.t < 200) expect(scrub.scrolls, 'a short overlay scrolls inside').toBe(true)
        expect(body.r, `overlay right ${body.r}, compass left ${scrub.compass.l}`).toBeLessThanOrEqual(scrub.compass.l - 4)
        // The reticle: upright, the overlay ends above it; on its side, it stops short of it.
        const mx = scrub.vw / 2, my = scrub.vh / 2
        if (h > w) expect(body.b, 'overlay foot above the reticle').toBeLessThan(my - 12)
        else expect(body.r, 'overlay right short of the reticle').toBeLessThan(mx - 12)

        // Any chip open: the compass small (VIEW's size), and the open panel reaching to just short of it.
        for (const [k, s] of [['hyperspace', scrub], ['chain', chain]] as const) {
          const size = s.compass.r - s.compass.l
          expect(Math.abs(size - small), `${k}: compass ${size}, VIEW's ${small}`).toBeLessThanOrEqual(0.5)
          expect(Math.abs(s.compass.r - closed.compass.r), `${k}: the compass keeps its right edge`).toBeLessThanOrEqual(0.5)
          expect(Math.abs(s.compass.t - closed.compass.t), `${k}: the compass keeps its top`).toBeLessThanOrEqual(0.5)
        }
        expect(chain.chain, 'the chain panel').not.toBeNull()
        const gap = chain.compass.l - chain.chain!.r
        if (w < 600) expect(gap, `chain panel ${chain.chain!.r} to just short of the compass ${chain.compass.l}`).toBeLessThanOrEqual(10)
        expect(gap).toBeGreaterThanOrEqual(4)

        // The plane is the letter inside the compass's box, in MAIN and in VIEW, open or closed: never a plate of its own.
        {
          for (const [k, s] of [['closed', closed], ['hyperspace', scrub], ['chain', chain], ['again', again]] as const) {
            expect(s.plate, `${k}: no plane plate`).toBeNull()
            expect(s.letter, `${k}: the plane letter`).not.toBeNull()
            const l = s.letter!, c = s.compass
            expect(l.l >= c.l && l.r <= c.r && l.t >= c.t && l.b <= c.b, `${k}: letter ${JSON.stringify(l)} inside the compass ${JSON.stringify(c)}`).toBe(true)
          }
        }

        // Closed again: every chip and the compass where they were.
        expect(again.chip, 'the chip back in its slot (a destination is set)').not.toBeNull()
        expect(again.chip).toEqual(closed.chip)
        expect(again.compass).toEqual(closed.compass)
        expect(again.kids).toEqual(closed.kids)
        expect(again.row).toEqual(closed.row)
      }, 60_000)
    }
  }
})
