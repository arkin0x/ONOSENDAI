/**
 * tutorialBoxLayout.test.tsx - the first visit's step box ("1 of 3 Mine a block: tap or click it (Q).") always stands
 * in clear space (owner, 2026-12-05: "we are refining a product... always be improving the ui"; at 640x360 and 568x320
 * it covered the top-left stack: HYPERSPACE RETRYING, the back button and the stack's fold arrow), measured in a real
 * browser at 568x320, 640x360, 667x375, 844x390, 915x412 and 932x430 on their side, 412x915 and 360x800 upright, and
 * a 1280x800 desktop: it touches none of the cross (and the air round it), the top-left stack, the compass, the tools,
 * the right column, the walk pad, the hotbar or the bottom row, with each of the three steps in it.
 *
 * And it never moves while a step shows (review of #1140): the top-left stack's chips come and go (who is here shows
 * "…" while it looks and then goes; NEARBY comes when someone is), and the box stands where it stood through all of
 * it: entered with CHAIN and who is here scanning, who is here gone, then NEARBY and who is here both up, at their
 * widest. A stack too wide for any room at the top sends the box to the bottom row's middle, still touching nothing.
 *
 * TERRAIN is drawn as the app draws it (TerrainScreen: the tools, the hotbar, the bottom row, the cross and the step
 * box, server-rendered), with the top-left stack (CHAIN at its real width, the count chips, HYPERSPACE RETRYING, the
 * fold arrow) and the compass in their own markup and classes, the walk pad and JUMP and DOWN likewise, and the app's
 * own stylesheet, in headless Chromium. The box's room on a short screen is measured in the page by the app's own code
 * (terrain/hintRoom.ts placeHint, built for the page). Nothing is fetched. With TUTBOX_SHOTS=<dir>, a screenshot of
 * each size is saved there.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { transformWithEsbuild } from 'vite'

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { HINT_STEPS, TerrainScreen } from '../TerrainView'
import { RETICLE_AIR } from '../hintRoom'
import { useTerrain } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const ROOM_SRC = readFileSync(fileURLToPath(new URL('../hintRoom.ts', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('tutorialBoxLayout: Playwright Chromium is not installed here; the layout test is skipped')
const SHOTS = process.env.TUTBOX_SHOTS ?? null

/** An icon as lucide draws one, `n` pixels square. */
const icon = (cls: string, n: number): string => `<svg class="${cls}" width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true"></svg>`
/** CHAIN as hud/ChainExplorer.tsx draws it: the link icon, the word, the fill bar, the LIVE dot and the chevron. */
const CHAIN = (style = ''): string => `<button type="button" class="explorer__toggle explorer__toggle--compact chamfered is-ok"${style ? ` style="${style}"` : ''}>`
  + `${icon('explorer__icon', 13)}<span class="aheadchip__words">CHAIN</span><span class="explorer__bar"><i style="transform:scaleX(0.6)"></i></span><span class="livedot livedot--live"></span>${icon('explorer__chev', 12)}</button>`
/** NEARBY with a count and new arrivals (hud/NearbyChip.tsx), at its widest. */
const NEARBY = `<button type="button" class="statchip statchip--nearby chamfered">${icon('', 13)}<span class="statchip__n">15</span><span class="statchip__plus">+3</span></button>`
/** Who is here (hud/PresenceChip.tsx), saying `n`: "…" while it looks. */
const PRESENCE = (n: string): string => `<div class="statchip-wrap" role="status"><button type="button" class="statchip statchip--presence chamfered">${icon('', 13)}<span class="statchip__n">${n}</span></button></div>`

/**
 * The top-left stack as the app draws it in TERRAIN (App.tsx .instruments, hud/ChipFold.tsx): the status row holding
 * `row`, HYPERSPACE RETRYING under it, the fold arrow.
 */
const STACK = (row: string): string => '<div class="instruments instruments--shown">'
  + `<div class="explorer"><div class="explorer__chiprow statusrow">${row}</div></div>`
  + '<div class="explorer linescrub"><button type="button" class="hudnotice hudnotice--warn chamfered linescrub__chip"><span class="hudnotice__text">HYPERSPACE RETRYING</span></button></div>'
  + '<button type="button" class="chipfold" aria-label="Fold the chips"><span class="chipfold__plate hudplate chamfered"><span class="chipfold__body">&lt;</span></span></button>'
  + '</div>'
/** The compass at the top right (scene/Compass3D, its WebGL canvas aside). */
const COMPASS = '<div class="compassdock"><div class="compass-3d compass-3d--tappable compass-3d--terrain"><span class="compass-3d__plate hudplate chamfered"></span></div></div>'
/** The walk pad, and JUMP and DOWN (hud/TouchControls.tsx, hud/WalkStick.tsx). */
const PAD = '<div><div class="touchpad touchpad--mode-walk touchpad--terrain"><span class="walkstick-slot"><div class="walkstick-home is-terrain"><span class="walkstick-home__word">MOVE</span></div></span></div></div>'
  + '<div><div class="walkside"><button class="touchpad__key touchpad__key--jump"><span class="touchpad__sub">JUMP</span></button><button class="touchpad__key touchpad__key--down"><span class="touchpad__sub">DOWN</span></button></div></div>'

const page = (screen: string, room: string, row: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head>`
  + `<body><div class="app">${STACK(row)}${COMPASS}${PAD}${screen}`
  + '<button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button></div>'
  + `<script>${room}</script></body></html>`

const SIZES: Array<[string, number, number, boolean]> = [
  ['568x320', 568, 320, true], ['640x360', 640, 360, true], ['667x375', 667, 375, true],
  ['844x390', 844, 390, true], ['915x412', 915, 412, true], ['932x430', 932, 430, true],
  ['412x915', 412, 915, true], ['360x800', 360, 800, true], ['1280x800', 1280, 800, false],
]

/** Everything the box must not touch, by name: the HUD's parts, and the cross with RETICLE_AIR round it. */
const HUD: Record<string, string> = {
  stack: '.instruments button, .instruments .hudnotice, .instruments .chipfold__plate, .instruments .hudpanel',
  compass: '.compassdock .compass-3d',
  tools: '.terrain-tools > *',
  hotbar: '.terrain-hotbar',
  // Every cell of the bottom row but the two columns held empty for HOP HERE (STOP's column counts: STOP comes and goes).
  row: '.terraindock > :not(.terraindock__cell--back)',
  pad: '.touchpad',
  side: '.walkside > *',
  menu: '.hamburger-menu',
}

type Rect = [number, number, number, number]
interface Seen { box: Rect | null; hits: string[]; lines: number; room: string | null }

let browser: Browser | null = null
const screens: string[] = []
let room = ''

beforeAll(async () => {
  useTerrain.setState({ active: true, loading: false, sheet: false, message: null, inventory: { ...emptyInventory(), counts: { 1: 12 }, hotbar: [1, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 } })
  for (let i = 0; i < HINT_STEPS.length; i++) {
    useTerrain.setState({ hint: i })
    screens.push(renderToString(createElement(TerrainScreen, { covered: false })))
  }
  // The app's own measuring, built for the page: placeHint on the step box's slot, after layout.
  const built = await transformWithEsbuild(ROOM_SRC, 'hintRoom.ts', { loader: 'ts', format: 'iife', globalName: 'HintRoom' })
  room = `${built.code}\naddEventListener('load', () => { HintRoom.placeHint(document.querySelector('.terrain-hint')); document.documentElement.dataset.placed = '1' })`
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 60_000)
afterAll(async () => { await browser?.close() })

/** What the page's step box touches now, where it stands, how many lines its words take and the room it is in. */
function measureBox(arg: { hud: Record<string, string>; air: number }): Seen {
  const shown = (e: Element): boolean => { const s = getComputedStyle(e); const b = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && b.width > 0 && b.height > 0 }
  const slot = document.querySelector<HTMLElement>('.terrain-hint')
  const el = document.querySelector('.terrain-hint__box')
  const roomNow = innerHeight <= 520 ? slot?.dataset.room ?? null : null
  if (!el || !shown(el)) return { box: null, hits: [], lines: 0, room: roomNow }
  const b = el.getBoundingClientRect()
  const meet = (r: { left: number; top: number; right: number; bottom: number }): boolean => b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom
  const hits: string[] = []
  for (const [name, sel] of Object.entries(arg.hud)) for (const e of document.querySelectorAll(sel)) if (shown(e) && meet(e.getBoundingClientRect())) hits.push(`${name} ${String(e.className).split(' ')[0]}`)
  const cross = document.querySelector('.terrain-crosshair')?.getBoundingClientRect()
  if (cross && meet({ left: cross.left - arg.air, top: cross.top - arg.air, right: cross.right + arg.air, bottom: cross.bottom + arg.air })) hits.push('the cross')
  if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) hits.push('off the screen')
  // The words on show: the short ones in the row, else the full ones.
  const short = el.querySelector('.terrain-hint__short')
  const words = short && getComputedStyle(short).display !== 'none' ? [...short.children].find((c) => getComputedStyle(c).display !== 'none') : el.querySelector('.terrain-hint__words')
  const range = document.createRange()
  range.selectNodeContents(words as Node)
  const lines = new Set([...range.getClientRects()].filter((r) => r.height > 2).map((r) => Math.round(r.top))).size
  return { box: [b.left, b.top, b.right, b.bottom], hits, lines, room: roomNow }
}

/**
 * Opens a page at `w` by `h` with `screen` and the stack's row holding `row`, then runs each of `then` in turn (a change
 * to the stack, and the app measuring again), measuring the box at the start and after each.
 */
async function look(screen: string, w: number, h: number, touch: boolean, row: string, then: string[], shot: string | null): Promise<Seen[]> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    await tab.setContent(page(screen, room, row))
    await tab.waitForFunction(() => document.documentElement.dataset.placed === '1')
    const arg = { hud: HUD, air: RETICLE_AIR }
    const seen = [await tab.evaluate(measureBox, arg)]
    if (shot) await tab.screenshot({ path: shot })
    for (const step of then) {
      await tab.evaluate((js) => { new Function(js)(); (window as unknown as { HintRoom: { placeHint: (e: Element) => void } }).HintRoom.placeHint(document.querySelector('.terrain-hint')!) }, step)
      seen.push(await tab.evaluate(measureBox, arg))
    }
    return seen
  } finally {
    await ctx.close()
  }
}

/** Who is here stops looking and goes; then NEARBY and who is here come, both at their widest. */
const PRESENCE_GOES = "document.querySelector('.statchip-wrap').remove()"
const BOTH_COME = `document.querySelector('.statusrow').insertAdjacentHTML('beforeend', ${JSON.stringify(NEARBY + PRESENCE('12'))})`
/**
 * The line scrubber opened (hud/LineScrubber.tsx): its chip with the overlay under it, as tall as its cap lets it be
 * (what does not fit scrolls inside), and where its ref measures its top (statusPanels.ts trackPanelTop).
 */
const SCRUB_OPENS = `document.querySelector('.linescrub').innerHTML = ${JSON.stringify('<button type="button" class="hudnotice hudnotice--info chamfered linescrub__chip"><span class="hudnotice__text">HYPERSPACE READY</span></button>'
  + '<div class="explorer__body hudplate hudpanel chamfered" style="--hudpanel-top: 50px"><span class="linescrub__headline">FROM YOUR STATION</span><div style="height: 400px"></div></div>')}`

describe.skipIf(!HAVE_CHROMIUM)('the first visit\'s step box in a real browser', () => {
  for (const [name, w, h, touch] of SIZES) {
    it(`${name}: each step's box shows, on the screen, touching nothing of the HUD, clear of the cross, and never moves as the chips come and go`, async () => {
      for (const [i, screen] of screens.entries()) {
        const all = await look(screen, w, h, touch, CHAIN() + PRESENCE('…'), [PRESENCE_GOES, BOTH_COME], SHOTS && i === 0 ? `${SHOTS}/after-test-${name}.png` : null)
        for (const [j, seen] of all.entries()) {
          const at = `step ${i + 1}, ${['who is here looking', 'who is here gone', 'NEARBY and who is here up'][j]}`
          expect(seen.box, at).not.toBeNull()
          expect(seen.hits, `${at} at ${JSON.stringify(seen.box)} in ${seen.room}`).toEqual([])
          // Whole words on few lines: never a sliver of a column; in the row, a line or two.
          expect(seen.lines, at).toBeLessThanOrEqual(seen.room === 'row' ? 2 : 4)
          // In the row, the row's own cell height.
          if (seen.room === 'row' && seen.box) expect(Math.round(seen.box[3] - seen.box[1]), at).toBe(44)
          // Where it stood when the step showed.
          expect(seen.box, at).toEqual(all[0].box)
        }
      }
    }, 90_000)
  }

  for (const [name, w, h, touch] of SIZES.filter(([, , h]) => h <= 520)) {
    it(`${name}: a stack wider than any room at the top sends the box to the bottom row's middle, touching nothing`, async () => {
      for (const [i, screen] of screens.entries()) {
        const [seen] = await look(screen, w, h, touch, CHAIN(`width:${w}px`) + NEARBY + PRESENCE('12'), [], null)
        expect(seen.room, `step ${i + 1}`).toBe('row')
        expect(seen.hits, `step ${i + 1} at ${JSON.stringify(seen.box)}`).toEqual([])
        expect(seen.lines, `step ${i + 1}`).toBeLessThanOrEqual(2)
      }
    }, 90_000)
  }

  // The HYPERSPACE chip opened over the stack (review of #1152): the chip goes to the stack's top and its overlay hangs
  // under it, across the top room on a phone on its side; the box steps clear of both, and touches nothing else.
  for (const [name, w, h] of [['740x360', 740, 360], ['844x390', 844, 390]] as const) {
    it(`${name}: the box standing at the top steps clear of the HYPERSPACE chip's overlay as it opens`, async () => {
      for (const [i, screen] of screens.entries()) {
        const [before, open] = await look(screen, w, h, true, CHAIN() + PRESENCE('…'), [SCRUB_OPENS], SHOTS && i === 0 ? `${SHOTS}/after-test-${name}-scrub.png` : null)
        expect(before.room, `step ${i + 1} before`).toBe('top')
        expect(open.hits, `step ${i + 1} open at ${JSON.stringify(open.box)} in ${open.room}`).toEqual([])
        expect(open.box, `step ${i + 1} open`).not.toBeNull()
      }
    }, 90_000)
  }

  it('CHAIN is drawn at its real width here (about 140px, as the app draws it)', async () => {
    const ctx = await browser!.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true })
    try {
      const tab = await ctx.newPage()
      await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
      await tab.setContent(page(screens[0], room, CHAIN() + NEARBY + PRESENCE('12')))
      const widths = await tab.evaluate(() => [...document.querySelectorAll('.statusrow > *')].map((e) => Math.round(e.getBoundingClientRect().width)))
      expect(widths[0]).toBeGreaterThanOrEqual(125)
      expect(widths[1]).toBeGreaterThanOrEqual(50)
    } finally {
      await ctx.close()
    }
  }, 30_000)
})
