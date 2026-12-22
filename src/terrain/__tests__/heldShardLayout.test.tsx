/**
 * heldShardLayout.test.tsx - the held shard (terrain/HeldShard.tsx, styles.css .terrain-held--shard) measured in a real
 * browser with the app's own stylesheet, in MAIN, at a 412x915 and a 360x800 phone, a 768x1024 tablet held upright, an
 * 844x390 phone on its side, a 928x969 touch screen and a 1280x800 desktop (review of #1139: at 844x390 and 928x969 the
 * box stood behind JUMP and DOWN). Its box stands under none of JUMP, DOWN, the LOOK ball, the tools (PLACE, SMASH,
 * SURVEY), the hotbar's slots or the bottom row's buttons. Up to 1100px wide it is in the bottom right: under 600px in
 * the pocket over the hotbar, from 600px in the corner on the bottom row's line.
 *
 * What a shard draws reaches a little past its box, and a tall or a wide one further (heldShardFit). Up to 1100px wide
 * the room the stylesheet gives it (--held-up, --held-left) is read from the page, and the reach of a tall candle stand,
 * a thin pole, a wide platform, a long bar and a gem, placed by heldShardFit in that room, is checked against the same
 * controls. The probe (scripts/held-shard-probe.mjs) checks the pixels the real app paints.
 *
 * Nothing is fetched: the page is set from a string. Skipped, saying so, where Playwright's Chromium is not installed.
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
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
// MAIN is on: the pad draws WALK's JUMP and DOWN on TERRAIN's terms.
vi.mock('../../store/padMode', async (orig) => ({ ...(await orig<typeof import('../../store/padMode')>()), currentPadMode: () => 'terrain' }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../../hud/TouchControls'
import { WalkLookSphere } from '../../hud/WalkLookSphere'
import { useLayers } from '../../store/useLayers'
import { usePad } from '../../store/usePad'
import { HotbarSlots } from '../Hotbar'
import { TerrainDock } from '../TerrainDock'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { heldShardReach, type HeldRoom } from '../HeldShard'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('heldShardLayout: Playwright Chromium is not installed here; the held shard layout test is skipped')

const page = (body: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}</style></head><body><div class="app">${body}</div></body></html>`

/** The tools as TerrainView draws them with a shard in hand: PLACE, SMASH, SURVEY (the ghost block's distance never shows then). */
const TOOLS = '<div class="terrain-tools">'
  + '<button class="terrain-act terrain-act--place is-dim" aria-label="Place (E)">PLACE<kbd class="terrain-key">E</kbd></button>'
  + '<span class="terrain-tools__slot terrain-tools__slot--smash"><button class="terrain-act terrain-act--smash is-bare" aria-label="Hold to smash (hold F)">SMASH<kbd class="terrain-key">F</kbd><span class="terrain-act__bar"></span></button></span>'
  + '<span class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act terrain-act--survey" aria-label="Survey (hold G)">SURVEY<kbd class="terrain-key">G</kbd><span class="terrain-act__bar"></span></button></span>'
  + '</div>'

/** What the held shard may stand under: JUMP, DOWN, LOOK, the tools, the bottom row (all buttons), the hotbar's slots. */
const CONTROLS = 'button, .terrain-slot, .walklook, .looksphere, .walkstick-home'

/** Shapes of every kind, as their bounds: what heldShardFit grows, slides and shrinks differently. */
const SHAPES: Record<string, { min: number[]; max: number[] }> = {
  'a candle stand': { min: [-3, 0, -3], max: [3, 30, 3] },
  'a thin pole': { min: [0, 0, 0], max: [1, 60, 1] },
  'a platform': { min: [-30, 0, -30], max: [30, 3, 30] },
  'a long bar': { min: [0, 0, 0], max: [40, 2, 2] },
  'a gem': { min: [0, 0, 0], max: [1, 1, 1] },
}
/** heldShardReach counts the perspective and the lean; this is for the edge's antialiasing and rounding. */
const SLACK = 3

let browser: Browser | null = null
let html = ''

beforeAll(async () => {
  await placeSpawn()
  useCyberspace.setState({ walking: true })
  useLayers.setState({ walkLookSphere: true })
  usePad.setState({ open: true })
  useTerrain.setState({ active: true, loading: false, sheet: false, inventory: { ...emptyInventory(), counts: { 1: 12, 5: 4 }, hotbar: [1, 5, 0, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, null, null, null, null, null], slot: 3 } })
  // The held box as HeldShard draws it (its canvas aside): the stylesheet alone places it.
  const held = '<div class="terrain-held terrain-held--shard" aria-hidden="true" data-held="shard"></div>'
  html = `${renderToString(createElement(TouchControls))}${renderToString(createElement(WalkLookSphere))}<div class="terrainview">${renderToString(createElement(HotbarSlots))}${TOOLS}${renderToString(createElement(TerrainDock))}${held}</div>`
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { await browser?.close() })

type Rect = { name: string; l: number; t: number; r: number; b: number }
type Seen = { box: Rect; room: HeldRoom; controls: Rect[]; jump: boolean; down: boolean; look: boolean; tools: number; slots: number }

async function measure(w: number, h: number, touch: boolean): Promise<Seen> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    await tab.setContent(page(html))
    const out = await tab.evaluate((sel) => {
      const rect = (n: Element, name: string) => { const r = n.getBoundingClientRect(); return { name, l: r.left, t: r.top, r: r.right, b: r.bottom } }
      const el = document.querySelector('.terrain-held--shard')!
      const shown = (n: Element): boolean => { const cs = getComputedStyle(n); const r = n.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 && r.width > 0 && r.height > 0 }
      const cs = getComputedStyle(el)
      const n = (k: string): number => { const v = parseFloat(cs.getPropertyValue(k)); return Number.isFinite(v) ? v : Number.POSITIVE_INFINITY }
      return {
        box: rect(el, 'the held box'),
        room: { up: n('--held-up'), down: n('--held-down'), left: n('--held-left') },
        controls: [...document.querySelectorAll(sel)].filter((c) => !el.contains(c) && shown(c)).map((c) => rect(c, `${c.getAttribute('aria-label') ?? c.className}`)),
        jump: !!document.querySelector('.walkside .touchpad__key--jump'),
        down: !!document.querySelector('.walkside .touchpad__key--down'),
        look: !!document.querySelector('.walklook'),
        tools: [...document.querySelectorAll('.terrain-tools .terrain-act')].filter(shown).length,
        slots: document.querySelectorAll('.terrain-hotbar .terrain-slot').length,
      }
    }, CONTROLS)
    // Infinity does not come back from the page as a number.
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Infinity)
    return { ...out, room: { up: num(out.room.up), down: num(out.room.down), left: num(out.room.left) } }
  } finally {
    await ctx.close()
  }
}

/** Each control a rectangle stands on, by more than a hairline. */
const under = (a: Omit<Rect, 'name'>, controls: Rect[]): string[] => controls
  .filter((c) => Math.min(a.r, c.r) - Math.max(a.l, c.l) > 0.5 && Math.min(a.b, c.b) - Math.max(a.t, c.t) > 0.5)
  .map((c) => `${c.name} [${Math.round(c.l)}-${Math.round(c.r)} x ${Math.round(c.t)}-${Math.round(c.b)}]`)

/** Where a shape held in this box reaches on screen, with the slack. */
function reachOf(shape: { min: number[]; max: number[] }, m: Seen): Omit<Rect, 'name'> {
  const size = m.box.r - m.box.l, mx = (m.box.l + m.box.r) / 2, my = (m.box.t + m.box.b) / 2
  const r = heldShardReach(shape, m.room)
  // Its foot stands on the hotbar's top in the pocket: a pixel there, for the edge's antialiasing.
  return { l: mx + r.left * size - SLACK, r: mx + r.right * size + SLACK, t: my - r.top * size - SLACK, b: my - r.foot * size + 1 }
}

describe.skipIf(!HAVE_CHROMIUM)('the held shard stands under no control', () => {
  const sizes: Array<[number, number, boolean]> = [[412, 915, true], [360, 800, true], [768, 1024, true], [844, 390, true], [928, 969, true], [1280, 800, false]]
  for (const [w, h, touch] of sizes) {
    it(`at ${w}x${h}: its box, and up to 1100px wide what any shape draws`, async () => {
      const m = await measure(w, h, touch)
      // The page holds what is measured against: on a touch screen JUMP, DOWN, LOOK and the three tools (a mouse has
      // none of them: keys instead); the nine slots.
      if (touch) expect(m.jump && m.down && m.look && m.tools === 3).toBe(true)
      expect(m.slots).toBe(9)
      expect(under(m.box, m.controls)).toEqual([])
      const { l, t, r, b } = m.box
      expect(l).toBeGreaterThanOrEqual(0)
      expect(t).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThanOrEqual(w)
      // Up to 1100px wide all of it on the screen; wider, partly off the bottom as the carried block is (unchanged).
      if (w <= 1100) expect(b).toBeLessThanOrEqual(h)
      // In the bottom right on every screen, never up by the cross.
      expect(l).toBeGreaterThan(w / 2)
      expect(t).toBeGreaterThan(h / 2)
      if (w > 1100) {
        // A desktop's place is the carried block's, unchanged, with no room kept.
        expect(m.room).toEqual({ up: Infinity, down: Infinity, left: Infinity })
        return
      }
      expect(Number.isFinite(m.room.up)).toBe(true)
      for (const [name, shape] of Object.entries(SHAPES)) {
        const reach = reachOf(shape, m)
        // In the pocket its foot stands on the hotbar's top (within the slack); in the corner it may run off the screen's
        // bottom edge, as the held block's does.
        expect(under(reach, m.controls).map((c) => `${name} under ${c}`)).toEqual([])
        expect(reach.r - SLACK).toBeLessThanOrEqual(w)
      }
    }, 60_000)
  }

  it('from 600px to 1100px wide (1100 itself included) it stands in the corner on the bottom row\'s line', async () => {
    expect([(await measure(844, 390, true)).box].map((x) => [x.l, x.t, x.r, x.b].map(Math.round))[0]).toEqual([736, 296, 824, 384])
    expect([(await measure(928, 969, true)).box].map((x) => [x.l, x.t, x.r, x.b].map(Math.round))[0]).toEqual([820, 875, 908, 963])
    // A tablet held upright, and the phone layout's last width.
    for (const [w, h] of [[768, 1024], [1100, 800]] as const) {
      const m = await measure(w, h, true)
      expect(m.box.r - m.box.l).toBeCloseTo(88, 0)
      expect(Math.round(m.box.b)).toBe(h - 6)
    }
  }, 60_000)

  it('goes from the corner while the placing cards are up over MAIN (store/mainPlace.ts), and is back when they close', async () => {
    for (const [w, h] of [[412, 915], [844, 390], [1280, 800]] as const) {
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, isMobile: w < 1000 })
      try {
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent(page(`${html}<div class="deploybar deploybar--main"></div>`))
        const seen = (): Promise<string> => tab.evaluate(() => getComputedStyle(document.querySelector('.terrain-held--shard')!).visibility)
        expect(await seen(), `${w}x${h}: under the cards`).toBe('hidden')
        await tab.evaluate(() => document.querySelector('.deploybar--main')!.remove())
        expect(await seen(), `${w}x${h}: the cards closed`).toBe('visible')
      } finally {
        await ctx.close()
      }
    }
  }, 60_000)

  it('under 600px it stands on the hotbar\'s top, under DOWN\'s foot', async () => {
    const m = await measure(412, 915, true)
    const slot = m.controls.find((c) => c.name.includes('slot 9'))!
    const down = m.controls.find((c) => c.name.startsWith('Down'))!
    expect(Math.round(m.box.b)).toBe(Math.round(slot.t))
    expect(m.box.t).toBeGreaterThanOrEqual(down.b)
  }, 60_000)
})
