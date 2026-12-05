/**
 * bagDragBrowser.test.tsx - dragging a BAG tile onto the hotbar in a real browser (terrain/bagDrag.ts,
 * terrain/BagDragGhost.tsx; owner, 2026-12-05: "touch-hold-drag from bag modal to hotbar should be a feature"), at a
 * 412x915 touch phone and a 1280x800 desktop with a mouse, with the app's own stylesheet.
 *
 * The page is the drag itself, bundled from the real modules (esbuild, nothing fetched): a scrolling list of tiles
 * wired as the bag's are (bagDragProps, useBagDragGuards, useLifted), the hotbar's nine slots lit as Hotbar.tsx lights
 * them (data-hotbar-slot, bagDropTakes, slot 1 the Compiler and slot 2 the charges), and the real ghost. Each tile's
 * tap and drop only write down what they were asked, so what is measured is the gesture: by touch, a hold picks up,
 * the ghost stands over the finger, the slot under it lights (never a tool's for a block), a let-go over a slot drops
 * there and nowhere else, the ghost clear above the lit slot and its number, a quick swipe scrolls the list and drops
 * nothing, a tap is a tap (a quick one right after a drop too), a slow tap equips as a tap and raises no menu and
 * selects nothing, and the page never scrolls; with a mouse, a drag picks up and drops, the ghost just over
 * the pointer, a click is a tap, and a drag let go over its own tile is not one. Real touches go in through the
 * DevTools protocol (Input.dispatchTouchEvent), as a finger's would.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { chromium, type Browser, type Page, type CDPSession } from 'playwright'
import { HOLD_MS } from '../bagDrag'
import { GHOST_PX } from '../BagDragGhost'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('bagDragBrowser: Playwright Chromium is not installed here; the drag test is skipped')

/** The page's script: the real drag, a list of tiles and the hotbar's slots. */
const ENTRY = `
import { createRoot } from 'react-dom/client'
import { bagDragProps, bagDropTakes, useBagDrag, useBagDragGuards, useLifted } from '../bagDrag'
import { BagDragGhost } from '../BagDragGhost'
import { Chamfer } from '../../hud/ui/Chamfer'
import { Swatch } from '../Swatch'
import { COMPILER_ID, QUARRY_ID } from '../../lib/terrain/terrainDb'
const log = (window.__log = [])
const HOTBAR = [COMPILER_ID, QUARRY_ID, 0, 0, 0, 0, 0, 0, 0]
const IDS = Array.from({ length: 24 }, (_, k) => 1 + (k % 12))
function Tile({ k, id }) {
  const lifted = useLifted((l) => l.kind === 'block' && l.id === k)
  return (
    <button type="button" className={'terrain-kind' + (lifted ? ' is-lifted' : '')} data-tile={k}
      onClick={() => log.push('tap ' + k)} {...bagDragProps({ kind: 'block', id: k }, (slot) => log.push('drop ' + k + ' ' + slot), () => log.push('tap ' + k))}>
      <Chamfer size={64}><Swatch id={id} size={34} /></Chamfer>
      <span className="terrain-kind__name">Block {k}</span>
    </button>
  )
}
// SHARDS' tile as the bag draws it (terrain/BagShards.tsx), on its side on a short screen (styles.css).
function ShardTile({ k }) {
  const entry = { kind: 'shard', id: 's' + k, name: 'Shard ' + k }
  const lifted = useLifted((l) => l.kind === 'held' && l.entry.id === entry.id)
  return (
    <li className="bagshard">
      <button type="button" className={'terrain-kind bagshard__hit' + (lifted ? ' is-lifted' : '')} data-tile={k}
        onClick={() => log.push('tap ' + k)} {...bagDragProps({ kind: 'held', entry }, (slot) => log.push('drop ' + k + ' ' + slot), () => log.push('tap ' + k))}>
        <Chamfer size={80}><Swatch id={1 + (k % 12)} size={40} /></Chamfer>
        <span className="terrain-kind__name bagshard__name">Shard {k}</span>
        <span className="bagshard__status"></span>
      </button>
    </li>
  )
}
function Slot({ i }) {
  const load = useBagDrag((d) => (d.phase === 'dragging' && d.over === i ? d.load : null))
  const lit = !!load && bagDropTakes(load, { hotbar: HOTBAR }, i)
  return <button type="button" className={'terrain-slot chamfered' + (lit ? ' is-over' : '')} data-hotbar-slot={i} onClick={() => log.push('slot ' + i)}><span className="terrain-slot__num">{i + 1}</span></button>
}
function App() {
  useBagDragGuards()
  return (
    <>
      <div className="harness__list" data-list>
        {window.__shards
          ? <div className="bagshards"><ul className="bagshards__grid">{IDS.map((_, k) => <ShardTile key={k} k={k} />)}</ul></div>
          : <div className="terrain-sheet__grid">{IDS.map((id, k) => <Tile key={k} k={k} id={id} />)}</div>}
      </div>
      <div className="terrain-hotbar harness__bar">{HOTBAR.map((_, i) => <Slot key={i} i={i} />)}</div>
      <BagDragGhost />
    </>
  )
}
window.addEventListener('contextmenu', (e) => { setTimeout(() => log.push(e.defaultPrevented ? 'menu stopped' : 'menu shown'), 0) })
createRoot(document.getElementById('root')).render(<App />)
`

/** Where the harness puts things: the list over the top two thirds, scrolling; the hotbar at the bottom. */
const HARNESS = `
html, body { margin: 0; height: 100%; overflow: hidden; background: linear-gradient(160deg,#0a2a3a,#03070c); color: #fff; font-family: monospace; }
.harness__list { position: fixed; left: 12px; right: 12px; top: 12px; height: 60vh; overflow-y: auto; }
.harness__bar { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); display: flex; gap: 4px; --terrain-slot: 44px; }
.harness__bar .terrain-slot { position: relative; }
`

let browser: Browser | null = null
let script = ''

beforeAll(async () => {
  if (!HAVE_CHROMIUM) return
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: HERE, loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true, write: false, format: 'iife', jsx: 'automatic', target: 'es2020', minify: true,
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    // The ghost's face for a shard reads the workshop (SlotStrip.tsx): a block's needs none of it.
    plugins: [{ name: 'no-slotstrip', setup(b) { b.onResolve({ filter: /\/SlotStrip$/ }, () => ({ path: 'slotstrip', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const HeldFace = () => null', loader: 'js' })) } }],
    logLevel: 'silent',
  })
  script = out.outputFiles[0].text
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => { await browser?.close() })

const html = (shards = false): string => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}\n${HARNESS}</style></head><body><div id="root"></div><script>window.__shards = ${shards}</script><script>${script.replace(/<\/script/g, '<\\/script')}</script></body></html>`

async function openPage(w: number, h: number, touch: boolean, shards = false): Promise<{ page: Page; cdp: CDPSession; close: () => Promise<void> }> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const page = await ctx.newPage()
  await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await page.setContent(html(shards))
  await page.waitForSelector('[data-tile="0"]')
  const cdp = await ctx.newCDPSession(page)
  return { page, cdp, close: () => ctx.close() }
}

const centre = async (page: Page, sel: string): Promise<{ x: number; y: number }> => {
  const r = await page.locator(sel).boundingBox()
  if (!r) throw new Error(`no ${sel}`)
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }
}
const log = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __log: string[] }).__log.slice())
const clearLog = (page: Page): Promise<void> => page.evaluate(() => { (window as unknown as { __log: string[] }).__log.length = 0 })
const pause = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms)
/** What the screen shows mid-drag: the ghost's box, which slots are lit, the list's and the page's scroll, any selection. */
const seen = (page: Page) => page.evaluate(() => {
  const g = document.querySelector('.bagdrag-ghost .chamfer')?.getBoundingClientRect()
  return {
    ghost: g ? { x: g.left + g.width / 2, y: g.top + g.height / 2, w: g.width, h: g.height, bottom: g.bottom } : null,
    // The lit slot's box and its number's, and whether the ghost's box meets either.
    litBox: (() => {
      const el = document.querySelector('.terrain-slot.is-over')
      if (!el) return null
      const r = el.getBoundingClientRect()
      const n = el.querySelector('.terrain-slot__num')!.getBoundingClientRect()
      const meets = (a: DOMRect, b: { left: number; right: number; top: number; bottom: number }) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
      return { top: r.top, coversSlot: !!g && meets(g, r), coversNumber: !!g && meets(g, n) }
    })(),
    lit: [...document.querySelectorAll('.terrain-slot.is-over')].map((e) => Number(e.getAttribute('data-hotbar-slot'))),
    lifted: [...document.querySelectorAll('.terrain-kind.is-lifted')].map((e) => Number(e.getAttribute('data-tile'))),
    listTop: (document.querySelector('[data-list]') as HTMLElement).scrollTop,
    pageTop: document.scrollingElement?.scrollTop ?? 0,
    selected: getSelection()?.toString() ?? '',
    ghostTakesTouch: g ? getComputedStyle(document.querySelector('.bagdrag-ghost')!).pointerEvents !== 'none' : false,
  }
})

/** A finger, through the DevTools protocol. */
const finger = (cdp: CDPSession) => ({
  down: (p: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] }),
  move: (p: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] }),
  up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
})
async function glide(move: (p: { x: number; y: number }) => Promise<unknown>, from: { x: number; y: number }, to: { x: number; y: number }, steps: number, page: Page, gap = 16): Promise<void> {
  for (let k = 1; k <= steps; k++) {
    await move({ x: Math.round(from.x + ((to.x - from.x) * k) / steps), y: Math.round(from.y + ((to.y - from.y) * k) / steps) })
    await pause(page, gap)
  }
}

describe.skipIf(!HAVE_CHROMIUM)('a SHARDS tile on its side (a phone held sideways, 740x360) onto the hotbar, by touch', () => {
  it('lies on its side; a hold picks it up, the slot under it lights, let go there it drops there; a tap is a tap', async () => {
    const { page, cdp, close } = await openPage(740, 360, true, true)
    try {
      // On its side: the 80px picture with its name beside it, not under it.
      const side = await page.evaluate(() => {
        const hit = document.querySelector('[data-tile="4"]')!
        const pic = hit.querySelector('.chamfer')!.getBoundingClientRect()
        const name = hit.querySelector('.bagshard__name')!.getBoundingClientRect()
        return { beside: name.left >= pic.right, h: hit.getBoundingClientRect().height }
      })
      expect(side).toEqual({ beside: true, h: 80 })
      const f = finger(cdp)
      const tile = await centre(page, '[data-tile="4"]')
      const slot = await centre(page, '[data-hotbar-slot="6"]')
      await f.down(tile)
      await pause(page, HOLD_MS + 120)
      expect((await seen(page)).lifted).toEqual([4])
      await glide(f.move, tile, slot, 10, page)
      expect((await seen(page)).lit).toEqual([6])
      await f.up()
      await pause(page, 150)
      expect(await log(page)).toEqual(['drop 4 6'])
      const next = await centre(page, '[data-tile="5"]')
      await page.touchscreen.tap(next.x, next.y)
      await pause(page, 150)
      expect(await log(page)).toEqual(['drop 4 6', 'tap 5'])
    } finally { await close() }
  })
})

describe.skipIf(!HAVE_CHROMIUM)('a BAG tile onto the hotbar, by touch at 412x915', () => {
  it('a hold picks it up; the ghost stands over the finger; the slot under it lights; let go there, it drops there only', async () => {
    const { page, cdp, close } = await openPage(412, 915, true)
    try {
      const f = finger(cdp)
      // The list scrolled partway first, so a scroll either way would show.
      await page.evaluate(() => { (document.querySelector('[data-list]') as HTMLElement).scrollTop = 120 })
      await pause(page, 50)
      const tile = await centre(page, '[data-tile="10"]')
      const slot = await centre(page, '[data-hotbar-slot="5"]')
      await f.down(tile)
      await pause(page, HOLD_MS + 120)
      const held = await seen(page)
      expect(held.ghost).not.toBeNull()
      expect(held.lifted).toEqual([10])
      await glide(f.move, tile, slot, 12, page)
      const over = await seen(page)
      expect(over.lit).toEqual([5])
      // The ghost: the tile's picture size, over the finger and clear above the lit slot, so the slot and its number
      // show; whole on the screen; taking no touch.
      expect(over.ghost!.w).toBe(GHOST_PX)
      expect(Math.abs(over.ghost!.x - slot.x)).toBeLessThanOrEqual(1)
      expect(over.litBox!.coversSlot).toBe(false)
      expect(over.litBox!.coversNumber).toBe(false)
      expect(over.ghost!.bottom).toBeLessThanOrEqual(over.litBox!.top)
      expect(over.ghost!.y - over.ghost!.h / 2).toBeGreaterThan(0)
      expect(over.ghostTakesTouch).toBe(false)
      // Nothing scrolled while it was up.
      expect(over.listTop).toBe(120)
      expect(over.pageTop).toBe(0)
      await f.up()
      await pause(page, 150)
      expect(await log(page)).toEqual(['drop 10 5'])
      const after = await seen(page)
      expect(after.ghost).toBeNull()
      expect(after.lit).toEqual([])
      expect(after.selected).toBe('')
      // A quick tap right after the drop is a tap, not eaten as the drop's click.
      const next = await centre(page, '[data-tile="11"]')
      await page.touchscreen.tap(next.x, next.y)
      await pause(page, 150)
      expect(await log(page)).toEqual(['drop 10 5', 'tap 11'])
    } finally { await close() }
  })

  it('a tool\'s slot never lights for a block; let go anywhere but a slot, nothing happens', async () => {
    const { page, cdp, close } = await openPage(412, 915, true)
    try {
      const f = finger(cdp)
      const tile = await centre(page, '[data-tile="1"]')
      const compiler = await centre(page, '[data-hotbar-slot="0"]')
      await f.down(tile)
      await pause(page, HOLD_MS + 120)
      await glide(f.move, tile, compiler, 10, page)
      expect((await seen(page)).lit).toEqual([])
      // Off the bar, into the open, and let go.
      await glide(f.move, compiler, { x: 206, y: 700 }, 6, page)
      await f.up()
      await pause(page, 150)
      expect(await log(page)).toEqual([])
      expect((await seen(page)).ghost).toBeNull()
    } finally { await close() }
  })

  it('a quick swipe scrolls the list and picks nothing up; a tap is a tap', async () => {
    const { page, cdp, close } = await openPage(412, 915, true)
    try {
      const f = finger(cdp)
      const tile = await centre(page, '[data-tile="7"]')
      await f.down(tile)
      await glide(f.move, tile, { x: tile.x, y: tile.y - 220 }, 8, page, 8)
      await f.up()
      await pause(page, 400)
      const swiped = await seen(page)
      expect(swiped.listTop).toBeGreaterThan(100)
      expect(swiped.ghost).toBeNull()
      expect(await log(page)).toEqual([])
      const t = await centre(page, '[data-tile="9"]')
      await page.touchscreen.tap(t.x, t.y)
      await pause(page, 150)
      expect(await log(page)).toEqual(['tap 9'])
    } finally { await close() }
  })

  it('a slow tap (held past the hold, let go where it began) equips as a tap, once: no drop, no menu, nothing selected', async () => {
    const { page, cdp, close } = await openPage(412, 915, true)
    try {
      const f = finger(cdp)
      const tile = await centre(page, '[data-tile="2"]')
      await f.down(tile)
      await pause(page, 1100)
      expect((await seen(page)).ghost).not.toBeNull()
      await f.up()
      await pause(page, 200)
      const l = await log(page)
      expect(l.filter((x) => x.startsWith('tap') || x.startsWith('drop'))).toEqual(['tap 2'])
      expect(l).not.toContain('menu shown')
      expect((await seen(page)).selected).toBe('')
      await clearLog(page)
    } finally { await close() }
  })
})

describe.skipIf(!HAVE_CHROMIUM)('a BAG tile onto the hotbar, with a mouse at 1280x800', () => {
  it('a drag picks it up, the ghost just over the pointer, the slot under it lit; let go there, it drops there; a click is a tap', async () => {
    const { page, close } = await openPage(1280, 800, false)
    try {
      const tile = await centre(page, '[data-tile="3"]')
      const slot = await centre(page, '[data-hotbar-slot="6"]')
      await page.mouse.move(tile.x, tile.y)
      await page.mouse.down()
      await page.mouse.move(tile.x + 12, tile.y + 12, { steps: 3 })
      const up = await seen(page)
      expect(up.ghost).not.toBeNull()
      expect(up.lifted).toEqual([3])
      await page.mouse.move(slot.x, slot.y, { steps: 10 })
      const over = await seen(page)
      expect(over.lit).toEqual([6])
      expect(Math.abs(over.ghost!.x - slot.x)).toBeLessThanOrEqual(1)
      // Clear above the lit slot, as over a finger, so the slot and its number show.
      expect(over.litBox!.coversSlot).toBe(false)
      expect(over.litBox!.coversNumber).toBe(false)
      expect(over.ghost!.bottom).toBeLessThanOrEqual(over.litBox!.top)
      expect(over.ghostTakesTouch).toBe(false)
      await page.mouse.up()
      await pause(page, 100)
      expect(await log(page)).toEqual(['drop 3 6'])
      expect((await seen(page)).selected).toBe('')
      await clearLog(page)
      const t = await centre(page, '[data-tile="5"]')
      await page.mouse.click(t.x, t.y)
      await pause(page, 100)
      expect(await log(page)).toEqual(['tap 5'])
    } finally { await close() }
  })

  it('a drag let go over its own tile or off the bar does nothing: no tap, no drop', async () => {
    const { page, close } = await openPage(1280, 800, false)
    try {
      const tile = await centre(page, '[data-tile="0"]')
      await page.mouse.move(tile.x, tile.y)
      await page.mouse.down()
      await page.mouse.move(tile.x + 40, tile.y + 40, { steps: 4 })
      await page.mouse.move(tile.x, tile.y, { steps: 4 })
      await page.mouse.up()
      await pause(page, 100)
      expect(await log(page)).toEqual([])
      await page.mouse.move(tile.x, tile.y)
      await page.mouse.down()
      await page.mouse.move(640, 600, { steps: 8 })
      await page.mouse.up()
      await pause(page, 100)
      expect(await log(page)).toEqual([])
      expect((await seen(page)).ghost).toBeNull()
    } finally { await close() }
  })
})
