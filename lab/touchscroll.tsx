/**
 * workshopTouchScroll.test.tsx - a finger's drag up or down that starts on
 * anything in a workshop panel scrolls the panel (owner item #72,
 * 2026-12-11: "in the workshop i cant touch and scroll on most of the shard
 * menu elements, leaving me stuck. every element, even if disabled, should
 * allow me to drag to scroll. check every workshop menu overlay element and
 * make sure they all scroll").
 *
 * The page is the real workshop (Workshop.tsx, its sheets, the palette,
 * STAMP's picker, the view menu) bundled with esbuild and the app's own
 * stylesheet, at a 390x844 touch phone. The bench is a canvas that counts the
 * presses it hears, so a drag over a panel that reached it would show. Each
 * panel opens by its own button, then for every kind of control in it (a
 * button, a greyed button, a slider, a chip, a swatch, a row, a field, a
 * switch) a real finger (DevTools Input.dispatchTouchEvent) drags 140px from
 * the control's middle: the panel scrolls, nothing is pressed, the shard is
 * unchanged and the bench hears nothing. A tap on a stepper still steps, a
 * sideways drag on a slider still moves it, and a drag up or down on a slider
 * leaves its value alone.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { chromium, type Browser, type CDPSession, type Page } from 'playwright'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('workshopTouchScroll: Playwright Chromium is not installed here; the touch scroll test is skipped')

/** The page's script: the workshop, open on a shard with two motions, among enough shards to fill MENU and STAMP. */
const ENTRY = `
import { createRoot } from 'react-dom/client'
import { newShard } from 'sno-core/shards'
import { Workshop } from '../Workshop'
import { useWorkshop } from '../../store/useWorkshop'
import { useBeginner } from '../beginner'
localStorage.setItem('onosendai:workshop-intro', '1')
const make = (k) => {
  const s = newShard('Piece ' + k)
  const vs = [], fs = []
  for (let j = 0; j < 3; j++) {
    const i = vs.length
    for (const p of [[-2, j * 2, 2], [2, j * 2, 2], [2, j * 2 + 2, 2], [-2, j * 2 + 2, 2]]) vs.push({ p, c: [0.1, 0.9, 1] })
    fs.push([i, i + 1, i + 2], [i, i + 2, i + 3])
  }
  return { ...s, id: 'piece-' + k, vertices: vs, faces: fs }
}
const shards = Array.from({ length: 16 }, (_, k) => make(k))
shards[0].anim = [['turn', 'y', 1, 20, 0], ['slide', 'y', 15, 1, 4, 0]]
useBeginner.getState().setTools('all')
useBeginner.setState({ done: true })
useWorkshop.setState({ open: true, shards, currentId: shards[0].id, tool: 'select', selection: [0], partSel: [], past: [], future: [], openPanel: null, notice: null })
window.__ws = useWorkshop
createRoot(document.getElementById('root')).render(<Workshop />)
`

/** The bench: a canvas that writes down every press it hears (a real bench orbits or places on one). */
const BENCH = `
export function Bench() {
  return <canvas className="harness__bench" style={{ width: '100%', height: '100%', display: 'block' }}
    onPointerDown={() => { window.__benchPresses = (window.__benchPresses ?? 0) + 1 }} />
}
`

let browser: Browser | null = null
let script = ''

beforeAll(async () => {
  if (!HAVE_CHROMIUM) return
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: HERE, loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true, write: false, format: 'iife', jsx: 'automatic', target: 'es2020', minify: true,
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl', '.wasm': 'binary' },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    plugins: [{
      name: 'harness',
      setup(b) {
        // Nothing draws WebGL: the bench is the counting canvas, the compass and the thumbnails are empty.
        b.onResolve({ filter: /^\.\/Bench$/ }, () => ({ path: 'bench', namespace: 'stub' }))
        b.onResolve({ filter: /\/Compass3D$/ }, () => ({ path: 'compass', namespace: 'stub' }))
        b.onResolve({ filter: /\/ShardThumb$/ }, () => ({ path: 'thumb', namespace: 'stub' }))
        b.onLoad({ filter: /^bench$/, namespace: 'stub' }, () => ({ contents: BENCH, loader: 'tsx', resolveDir: HERE }))
        b.onLoad({ filter: /^compass$/, namespace: 'stub' }, () => ({ contents: 'export const Compass3D = () => null', loader: 'js' }))
        b.onLoad({ filter: /^thumb$/, namespace: 'stub' }, () => ({ contents: 'export const ShardThumb = ({ size }) => <span style={{ display: "inline-block", width: size, height: size }} />', loader: 'tsx', resolveDir: HERE }))
        // Vite's import.meta.glob (lib/importFolders.ts) is esbuild's plain imports here: both files exist.
        b.onLoad({ filter: /[\\/]lib[\\/]importFolders\.ts$/ }, (a) => ({
          contents: `import * as __store from '../store/useShardFolders'\nimport * as __lib from './shardFolders'\n${readFileSync(a.path, 'utf8')
            .replace(/import\.meta\.glob<[^>]+>\('\.\.\/store\/useShardFolders\.ts'[^)]*\)/, '({ s: __store })')
            .replace(/import\.meta\.glob<[^>]+>\('\.\.\/lib\/shardFolders\.ts'[^)]*\)/, '({ l: __lib })')}`,
          loader: 'ts',
        }))
        // terrain/slotPulse.ts beside terrain/SlotPulse.tsx: esbuild's lookup would take the other one.
        b.onResolve({ filter: /\/slotPulse$/ }, (a) => ({ path: fileURLToPath(new URL(`${a.path}.ts`, `file://${a.resolveDir}/`)) }))
      },
    }],
    logLevel: 'silent',
  })
  script = out.outputFiles[0].text
  browser = await chromium.launch()
}, 180_000)

afterAll(async () => { await browser?.close() })

const ORIGIN = 'http://workshop.harness/'
const html = (): string => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}</style></head><body style="margin:0"><div id="root"></div><script>${script.replace(/<\/script/g, '<\\/script')}</script></body></html>`

async function openPage(): Promise<{ page: Page; cdp: CDPSession; close: () => Promise<void> }> {
  const ctx = await browser!.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.warn(`workshopTouchScroll page error: ${e.message}`))
  // DELETE asks before it deletes: a drag that pressed it would ask, and the test fails on it.
  page.on('dialog', (d) => { void d.dismiss().then(() => page.evaluate(() => { (window as unknown as { __clicks: number }).__clicks += 100 })).catch(() => {}) })
  // A real origin, so the stores have their storage; nothing else is fetched.
  await page.route('**/*', (r) => (r.request().url() === ORIGIN ? r.fulfill({ contentType: 'text/html', body: html() }) : r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await page.goto(ORIGIN)
  await page.waitForSelector('.ws__topbar')
  const cdp = await ctx.newCDPSession(page)
  return { page, cdp, close: () => ctx.close() }
}

/** A finger, through the DevTools protocol. */
const finger = (cdp: CDPSession) => ({
  down: (x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }),
  move: (x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] }),
  up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
})

/** A finger's drag from (x, y) by (dx, dy), in ten steps a frame apart. */
async function drag(page: Page, cdp: CDPSession, x: number, y: number, dx: number, dy: number): Promise<void> {
  const f = finger(cdp)
  await f.down(x, y)
  for (let k = 1; k <= 10; k++) { await f.move(Math.round(x + (dx * k) / 10), Math.round(y + (dy * k) / 10)); await page.waitForTimeout(16) }
  await f.up()
  await page.waitForTimeout(250)
}

/** A finger's tap on the middle of the first element the selector finds (with these words, if given). */
async function tapOn(page: Page, sel: string, text?: string): Promise<void> {
  const at = await page.evaluate(([s, t]) => {
    const el = [...document.querySelectorAll(s)].find((e) => !t || (e.textContent ?? '').includes(t))
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, [sel, text ?? ''] as const)
  if (!at) throw new Error(`no ${sel} ${text ?? ''}`)
  await page.touchscreen.tap(at.x, at.y)
  await page.waitForTimeout(150)
}

/** Every panel that scrolls: how it opens, and the part of it that scrolls. */
const PANELS: Array<{ name: string; open: (p: Page) => Promise<void>; scroller: string }> = [
  { name: 'MENU', open: (p) => tapOn(p, '.ws__topbtn', 'MENU'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'SHARD', open: (p) => tapOn(p, '.ws__topbtn', 'SHARD'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'GRID', open: (p) => tapOn(p, '.ws__topbtn', 'GRID'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'AVATAR', open: (p) => tapOn(p, '.ws__topbtn', 'AVATAR'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'MOTION', open: (p) => tapOn(p, '.ws__topbtn', 'MOTION'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'MORE', open: (p) => tapOn(p, '[aria-label="More"]'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'GROUPS', open: (p) => tapOn(p, '.ws__railbtn--groups'), scroller: '.ws__sheet .ws__sheet-body' },
  { name: 'PALETTE', open: (p) => tapOn(p, '.ws__colorchip'), scroller: '.palettes.ws__sheet' },
  { name: 'STAMP', open: async (p) => { await p.evaluate(() => { const w = (window as unknown as { __ws: { getState: () => { setTool: (t: string) => void }; setState: (s: object) => void } }).__ws; w.getState().setTool('stamp'); w.setState({ stampMode: 'object', selection: [] }) }); await p.waitForSelector('.ws__slot'); await tapOn(p, '.ws__slot') }, scroller: '.stamplib__scroll' },
  { name: 'VIEW MENU', open: (p) => tapOn(p, '.ws__viewball'), scroller: '.ws__viewmenu' },
]

/** What kind of control an element is. */
const KINDS = `(el) => {
  if (el.matches('[role=slider]')) return 'slider'
  if (el.matches('[role=switch], [role=checkbox]')) return 'switch'
  if (el.matches('input, textarea')) return 'field'
  if (el.matches('.palettes__sw')) return 'swatch'
  if (el.matches('.chip, .workshop__mini, .workshop__mode, .ws__groups-icon')) return el.disabled ? 'disabled chip' : 'chip'
  if (el.matches('button')) return el.disabled ? 'disabled button' : 'button'
  if (el.matches('.workshop__row, li')) return 'row'
  return null
}`

/** The first element of each kind in the panel, marked for the drag. */
function kindsIn(page: Page, scroller: string): Promise<Array<{ kind: string; id: string }>> {
  return page.evaluate(([sel, src]) => {
    const kind = (0, eval)(src) as (el: Element) => string | null
    const s = document.querySelector(sel)!
    // Room to scroll whichever panel fits: a spacer at its foot, the test's alone.
    if (s.scrollHeight - s.clientHeight < 300 && !s.querySelector('[data-pad]')) { const pad = document.createElement('div'); pad.dataset.pad = '1'; pad.style.cssText = 'height:900px;flex:none'; s.appendChild(pad) }
    const seen = new Map<string, string>()
    let n = 0
    for (const el of s.querySelectorAll<HTMLElement>('*')) {
      const base = kind(el)
      // One of each kind, in each look it comes in (its first class).
      const k = base && `${base} ${String(el.className).split(' ')[0] || el.tagName.toLowerCase()}`
      if (!k || seen.has(k)) continue
      const r = el.getBoundingClientRect()
      if (r.width < 8 || r.height < 8) continue
      el.dataset.kindId = String(++n)
      seen.set(k, el.dataset.kindId)
    }
    return [...seen].map(([kind, id]) => ({ kind, id }))
  }, [scroller, KINDS] as const)
}

/** Brings the element to the middle of the panel; where a finger lands on it, and how far the panel can scroll. */
function aim(page: Page, scroller: string, id: string) {
  return page.evaluate(([sel, id]) => {
    const s = document.querySelector(sel)!
    const el = s.querySelector(`[data-kind-id="${id}"]`)!
    const sr = s.getBoundingClientRect()
    const r0 = el.getBoundingClientRect()
    s.scrollTop += r0.top + r0.height / 2 - (sr.top + sr.height / 2)
    const r = el.getBoundingClientRect()
    const x = Math.round(r.left + Math.min(r.width / 2, 30)), y = Math.round(r.top + r.height / 2)
    const hit = document.elementFromPoint(x, y)
    return { x, y, top: s.scrollTop, max: s.scrollHeight - s.clientHeight, onIt: !!hit && (hit === el || el.contains(hit)) }
  }, [scroller, id] as const)
}

/** What a drag may have done: the panel's scroll, the clicks, the shard and its history, the bench's presses. */
async function watch(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __clicks: number; __benchPresses: number; __shard: unknown; __past: number; __watching?: boolean; __ws: { getState: () => { current: () => unknown; past: unknown[] } } }
    if (!w.__watching) { document.addEventListener('click', () => { w.__clicks++ }, true); w.__watching = true }
    w.__clicks = 0
    w.__benchPresses = 0
    w.__shard = w.__ws.getState().current()
    w.__past = w.__ws.getState().past.length
  })
}
const after = (page: Page, scroller: string) => page.evaluate((sel) => {
  const w = window as unknown as { __clicks: number; __benchPresses: number; __shard: unknown; __past: number; __ws: { getState: () => { current: () => unknown; past: unknown[] } } }
  return { top: document.querySelector(sel)?.scrollTop ?? null, clicks: w.__clicks, bench: w.__benchPresses, changed: w.__ws.getState().current() !== w.__shard || w.__ws.getState().past.length !== w.__past }
}, scroller)

describe.skipIf(!HAVE_CHROMIUM)('a drag up or down on anything in a workshop panel scrolls the panel (390x844, touch)', () => {
  // Five at a time, each on a page of its own: a drag is mostly waiting for the finger.
  for (const panel of PANELS) {
    it.concurrent(`${panel.name}: every kind of control scrolls it, presses nothing and never reaches the bench`, async () => {
      const { page, cdp, close } = await openPage()
      try {
        await panel.open(page)
        await page.waitForSelector(panel.scroller)
        const kinds = await kindsIn(page, panel.scroller)
        expect(kinds.length).toBeGreaterThan(0)
        const report: Record<string, { scrolled: number; pressed: boolean; bench: number }> = {}
        for (const { kind, id } of kinds) {
          const at = await aim(page, panel.scroller, id)
          expect(at.onIt, `${panel.name} ${kind}: a finger lands on it`).toBe(true)
          await watch(page)
          const dy = at.top < at.max - 150 ? -140 : 140
          await drag(page, cdp, at.x, at.y, 0, dy)
          const a = await after(page, panel.scroller)
          report[kind] = { scrolled: Math.abs((a.top ?? 0) - at.top), pressed: a.clicks > 0 || a.changed, bench: a.bench }
        }
        for (const [kind, r] of Object.entries(report)) {
          expect(r.scrolled, `${panel.name} ${kind}: scrolled`).toBeGreaterThanOrEqual(60)
          expect(r.pressed, `${panel.name} ${kind}: pressed nothing`).toBe(false)
          expect(r.bench, `${panel.name} ${kind}: the bench heard nothing`).toBe(0)
        }
      } finally { await close() }
    }, 60_000)
  }
})

describe.skipIf(!HAVE_CHROMIUM)('the controls still work by touch in a panel that scrolls', () => {
  /** SHARD's OPACITY: its rail, its value read off the store. */
  const opacity = (page: Page) => page.evaluate(() => {
    const el = document.querySelector('[role=slider][aria-label="Opacity"]')!
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top + r.height / 2, w: r.width, now: Number(el.getAttribute('aria-valuenow')) }
  })

  it('a sideways drag on a slider moves it; a drag up or down on it scrolls and leaves it; a tap on it goes there', async () => {
    const { page, cdp, close } = await openPage()
    try {
      await tapOn(page, '.ws__topbtn', 'SHARD')
      await page.waitForSelector('[role=slider][aria-label="Opacity"]')
      await page.evaluate(() => { document.querySelector('[role=slider][aria-label="Opacity"]')!.scrollIntoView({ block: 'center' }) })
      const scroller = '.ws__sheet .ws__sheet-body'
      // Room to scroll either way.
      await page.evaluate((sel) => { const s = document.querySelector(sel)!; const pad = document.createElement('div'); pad.style.cssText = 'height:900px;flex:none'; s.appendChild(pad) }, scroller)
      await page.evaluate(() => { document.querySelector('[role=slider][aria-label="Opacity"]')!.scrollIntoView({ block: 'center' }) })
      const r0 = await opacity(page)
      expect(r0.now).toBe(100)
      // Sideways, from the middle of the rail to a fifth of the way along: the value follows the finger, one UNDO.
      await watch(page)
      const top0 = await page.evaluate((sel) => document.querySelector(sel)!.scrollTop, scroller)
      await drag(page, cdp, Math.round(r0.x + r0.w / 2), Math.round(r0.y), -Math.round(r0.w * 0.3), 0)
      const r1 = await opacity(page)
      expect(r1.now).toBeLessThan(100)
      expect(r1.now).toBeGreaterThan(5)
      expect(await page.evaluate((sel) => document.querySelector(sel)!.scrollTop, scroller)).toBe(top0)
      expect(await page.evaluate(() => (window as unknown as { __ws: { getState: () => { past: unknown[] } } }).__ws.getState().past.length)).toBe(1)
      // Up: the panel scrolls, the value stays.
      await watch(page)
      await drag(page, cdp, Math.round(r1.x + r1.w / 2), Math.round(r1.y), 0, -140)
      const a = await after(page, scroller)
      expect(Math.abs((a.top ?? 0) - top0)).toBeGreaterThanOrEqual(60)
      expect((await opacity(page)).now).toBe(r1.now)
      expect(a.changed).toBe(false)
      // A tap near the far end: the rail goes there.
      await page.evaluate(() => { document.querySelector('[role=slider][aria-label="Opacity"]')!.scrollIntoView({ block: 'center' }) })
      // Still again (a tap on a panel still moving only stops it, lib/flingStop).
      await page.waitForTimeout(250)
      const r2 = await opacity(page)
      await page.touchscreen.tap(Math.round(r2.x + r2.w * 0.9), Math.round(r2.y))
      await page.waitForTimeout(150)
      expect((await opacity(page)).now).toBeGreaterThanOrEqual(85)
    } finally { await close() }
  }, 60_000)

  // Review of #1238: a tap that only stops a gliding panel gets pointerdown and pointerup but no click.
  it('a tap that only stops the panel gliding presses nothing; the next tap presses', async () => {
    const { page, close } = await openPage()
    try {
      await tapOn(page, '.ws__topbtn', 'SHARD')
      await page.waitForSelector('[role=slider][aria-label="Opacity"]')
      const scroller = '.ws__sheet .ws__sheet-body'
      await page.evaluate((sel) => { const s = document.querySelector(sel)!; const pad = document.createElement('div'); pad.style.cssText = 'height:900px;flex:none'; s.appendChild(pad) }, scroller)
      const opacity = () => page.evaluate(() => Number(document.querySelector('[role=slider][aria-label="Opacity"]')!.getAttribute('aria-valuenow')))
      const solid = '[aria-label="More see-through"]'
      const pastLen = () => page.evaluate(() => (window as unknown as { __ws: { getState: () => { past: unknown[] } } }).__ws.getState().past.length)
      /** The panel moves a little, as a glide does; where the slider's far end and the − stepper are once it has. */
      const glide = () => page.evaluate(([sel, step]) => new Promise<{ rail: { x: number; y: number }; less: { x: number; y: number } }>((done) => {
        const s = document.querySelector(sel)!
        document.querySelector('[role=slider][aria-label="Opacity"]')!.scrollIntoView({ block: 'center' })
        s.addEventListener('scroll', () => {
          const r = document.querySelector('[role=slider][aria-label="Opacity"]')!.getBoundingClientRect()
          const b = document.querySelector(step)!.getBoundingClientRect()
          done({ rail: { x: r.left + r.width * 0.2, y: r.top + r.height / 2 }, less: { x: b.left + b.width / 2, y: b.top + b.height / 2 } })
        }, { once: true })
        s.scrollTop += 6
      }), [scroller, solid] as const)
      const v0 = await opacity()
      const p0 = await pastLen()
      // Right after a glide: a tap on the slider and one on the stepper stop it and press nothing.
      let at = await glide()
      await page.touchscreen.tap(Math.round(at.rail.x), Math.round(at.rail.y))
      at = await glide()
      await page.touchscreen.tap(Math.round(at.less.x), Math.round(at.less.y))
      await page.waitForTimeout(500)
      expect(await opacity()).toBe(v0)
      expect(await pastLen()).toBe(p0)
      // Still, a moment later: the same taps press.
      at = await glide()
      await page.waitForTimeout(250)
      await page.touchscreen.tap(Math.round(at.rail.x), Math.round(at.rail.y))
      await page.waitForTimeout(200)
      expect(await opacity()).toBeLessThan(v0)
      expect(await pastLen()).toBe(p0 + 1)
    } finally { await close() }
  }, 60_000)

  it('a tap on a stepper steps once; a tap on a mode chooses it', async () => {
    const { page, close } = await openPage()
    try {
      await tapOn(page, '.ws__topbtn', 'GRID')
      await page.waitForSelector('[aria-label="Larger unit"]')
      const unit = () => page.evaluate(() => (window as unknown as { __ws: { getState: () => { current: () => { unit: number } } } }).__ws.getState().current().unit)
      const u0 = await unit()
      await tapOn(page, '[aria-label="Larger unit"]')
      await page.waitForTimeout(500)
      expect(await unit()).toBe(u0 + 1)
      await tapOn(page, '[aria-label="Smaller unit"]')
      await page.waitForTimeout(500)
      expect(await unit()).toBe(u0)
    } finally { await close() }
  }, 60_000)
})

describe.skipIf(!HAVE_CHROMIUM)('a scroll that starts on a control that acts on the press never acts', () => {
  /** Marks the first element the selector finds, drags a finger up or down from it, and says what changed. */
  async function scrollFrom(page: Page, cdp: CDPSession, scroller: string, sel: string) {
    await page.evaluate(([s, q]) => {
      const box = document.querySelector(s)!
      if (box.scrollHeight - box.clientHeight < 300 && !box.querySelector('[data-pad]')) { const pad = document.createElement('div'); pad.dataset.pad = '1'; pad.style.cssText = 'height:900px;flex:none'; box.appendChild(pad) }
      ;(box.querySelector(q) as HTMLElement).dataset.kindId = 'target'
    }, [scroller, sel] as const)
    const at = await aim(page, scroller, 'target')
    expect(at.onIt).toBe(true)
    const plane = () => page.evaluate(() => JSON.stringify((window as unknown as { __ws: { getState: () => { plane: unknown } } }).__ws.getState().plane))
    const p0 = await plane()
    await watch(page)
    await drag(page, cdp, at.x, at.y, 0, at.top < at.max - 150 ? -140 : 140)
    const a = await after(page, scroller)
    return { scrolled: Math.abs((a.top ?? 0) - at.top), changed: a.changed, plane: (await plane()) !== p0, bench: a.bench }
  }

  it("MORE's move pad, GRID's steppers and the view menu's grid keys: the panel scrolls and nothing moves", async () => {
    const { page, cdp, close } = await openPage()
    try {
      await tapOn(page, '[aria-label="More"]')
      await page.waitForSelector('.ws__morepad')
      const pad = await scrollFrom(page, cdp, '.ws__sheet .ws__sheet-body', '.ws__morepad .ws__morebtn')
      expect(pad).toEqual({ scrolled: expect.any(Number), changed: false, plane: false, bench: 0 })
      expect(pad.scrolled).toBeGreaterThanOrEqual(60)
      await page.keyboard.press('Escape')
      await tapOn(page, '.ws__topbtn', 'GRID')
      await page.waitForSelector('[aria-label="Larger grid"]')
      const grid = await scrollFrom(page, cdp, '.ws__sheet .ws__sheet-body', '[aria-label="Larger grid"]')
      expect(grid).toEqual({ scrolled: expect.any(Number), changed: false, plane: false, bench: 0 })
      expect(grid.scrolled).toBeGreaterThanOrEqual(60)
      await page.keyboard.press('Escape')
      await tapOn(page, '.ws__viewball')
      await page.waitForSelector('.ws__viewmenu')
      const keys = await scrollFrom(page, cdp, '.ws__viewmenu', '[aria-label="Tip the grid up"]')
      expect(keys).toEqual({ scrolled: expect.any(Number), changed: false, plane: false, bench: 0 })
      expect(keys.scrolled).toBeGreaterThanOrEqual(60)
      // A tap on the same key still tips the grid.
      const at = await aim(page, '.ws__viewmenu', 'target')
      const before = await page.evaluate(() => JSON.stringify((window as unknown as { __ws: { getState: () => { plane: unknown } } }).__ws.getState().plane))
      await page.touchscreen.tap(at.x, at.y)
      await page.waitForTimeout(150)
      expect(await page.evaluate(() => JSON.stringify((window as unknown as { __ws: { getState: () => { plane: unknown } } }).__ws.getState().plane))).not.toBe(before)
    } finally { await close() }
  }, 60_000)
})
