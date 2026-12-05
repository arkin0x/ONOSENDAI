/**
 * bagShardsLayout.test.tsx - the BAG with SHARDS (owner, 2026-12-05) measured in a real browser, with the app's own
 * stylesheet, at a 412x915 phone, an 840x1000 touch screen (a foldable open) and a 1280x800 desktop: the four tabs
 * each fit their word on one line; the card stays on the screen; the search and the folder chips stand over the tiles;
 * every picture is 80px; no tile is cut off at the side; the words are white or the bag's mint. Also MAIN's bag opened
 * for an empty slot (its title line naming the slot), and VIEW's row with MAIN's BAG and VIEW's bag open.
 *
 * Nothing is fetched: the page is set from a string. With BAG_SHOTS=1 each case is also saved as a picture for the
 * owner (onosendai/bag-shards/shots/after-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { fromPayload, type ShardModel } from 'sno-core/shards'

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
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../../hud/TouchControls'
import { ChatDock } from '../../hud/ChatDock'
import { ViewHotbar, HotbarSlots } from '../Hotbar'
import { InventorySheet } from '../TerrainView'
import { TerrainDock } from '../TerrainDock'
import { useBagOpen } from '../bagOpen'
import { useTerrain } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useShardFolders } from '../../store/useShardFolders'
import { useThumbs } from '../../store/useThumbs'
import { thumbKeyOf } from '../../lib/thumbKey'
import { useCyberspace } from '../../store/useCyberspace'
import { useViewToggle } from '../../store/viewToggle'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory } from '../../lib/terrain/terrainDb'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('bagShardsLayout: Playwright Chromium is not installed here; the bag layout test is skipped')
const SHOTS = process.env.BAG_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/bag-shards/shots' : null

const page = (m: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head>`
  + `<body><div class="app"><button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>${m}</div></body></html>`

const NAMES = ['Lantern', 'Silver Key', 'Basilica Arch, west wing', 'Torch', 'Pillar', 'Gate', 'Crystal', 'Bench', 'Banner', 'Orb', 'Stair', 'Window']
const COLOURS = ['#7cffc4', '#ffd27d', '#8fe9ff', '#ff8fb1', '#c9a6ff', '#ffffff']
const piece = (name: string): string => JSON.stringify({ v: 2, name, unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] })
const picture = (c: string): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M40 12 66 40 40 68 14 40Z" fill="${c}" fill-opacity=".85"/><path d="M40 12 40 68" stroke="#02121a" stroke-width="2"/></svg>`)}`

let browser: Browser | null = null
const sizes: Array<[string, number, number, boolean]> = [['412x915', 412, 915, true], ['840x1000-touch', 840, 1000, true], ['1280x800', 1280, 800, false]]

type Measure = { tabs: Array<{ word: string; fits: boolean }>; card: [number, number, number, number]; thumbs: number[]; cut: number; bar: boolean; dim: string[]; bagKey: string | null }

async function open(html: string, w: number, h: number, touch: boolean, shot: string | null): Promise<Measure> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html))
  const out = await tab.evaluate(() => {
    const card = document.querySelector('.terrain-sheet__card')?.getBoundingClientRect()
    const body = document.querySelector('.terrain-sheet__body')?.getBoundingClientRect()
    const tabs = [...document.querySelectorAll('.terrain-sheet__tab')].map((e) => ({ word: e.textContent ?? '', fits: (e as HTMLElement).scrollWidth <= (e as HTMLElement).clientWidth }))
    const thumbs = [...document.querySelectorAll('.bagshard .itemthumb')].map((e) => Math.round(e.getBoundingClientRect().width))
    // A tile whose box runs past the body's sides (the scroll bar's room aside).
    const cut = body ? [...document.querySelectorAll('.bagshard')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < body.left - 0.5 || r.right > body.right + 0.5 }).length : 0
    const bar = !!document.querySelector('.bagshards__bar .searchfield') && !!document.querySelector('.bagshards__bar .bagshards__chips')
    // Words in the bag that are neither white nor the bag's mint (nor its dimmed tab words): dim grey copy.
    const ok = new Set(['rgb(255, 255, 255)', 'rgb(124, 255, 196)', 'rgb(230, 251, 255)'])
    const dim = [...document.querySelectorAll('.terrain-sheet__sub, .bagshard__name, .bagshard__status, .bagshards__chip, .terrain-sheet__for, .terrain-kind__name')]
      .filter((e) => (e.textContent ?? '').trim() !== '' && !ok.has(getComputedStyle(e).color)).map((e) => `${e.className}: ${getComputedStyle(e).color}`)
    // VIEW's BAG prints its key (I) with a mouse only, as MAIN's does.
    const key = document.querySelector('.terraindock--view .terraindock__btn--bag .terrain-key')
    const bagKey = key ? getComputedStyle(key).display : null
    return { bagKey, tabs, card: card ? [card.left, card.top, card.right, card.bottom] as [number, number, number, number] : [0, 0, 0, 0] as [number, number, number, number], thumbs, cut, bar, dim }
  })
  if (shot) await tab.screenshot({ path: shot })
  await ctx.close()
  return out
}

let shardsBag = ''
let slotBag = ''
let viewRow = ''
let viewBag = ''

beforeAll(async () => {
  const shards: ShardModel[] = NAMES.map((n, i) => ({ ...fromPayload(JSON.parse(piece(n)), `s${i}`)!, updatedAt: 100 - i }))
  useWorkshop.setState({ shards })
  useThumbs.setState({ urls: Object.fromEntries(shards.map((s, i) => [thumbKeyOf(s), picture(COLOURS[i % COLOURS.length])])) })
  useShardFolders.setState({ storage: 'memory', tree: { folders: { f1: { id: 'f1', name: 'Maze Kit', parent: null, at: 1 }, f2: { id: 'f2', name: 'Basilica', parent: 'f1', at: 2 }, f3: { id: 'f3', name: 'Lights', parent: null, at: 3 } }, assign: { s2: 'f2', s0: 'f3', s3: 'f3' }, collapsed: {}, alias: {} } })
  // Lantern in slot 4 already, the bag on slot 5.
  useTerrain.setState({ sheet: true, inventory: { ...emptyInventory(), counts: { 1: 12, 2: 30, 5: 4 }, hotbar: [1, 2, 5, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, null, null, null, null, null], slot: 4 } })
  const main = (): string => `<div class="terrainview is-bag">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}${renderToString(createElement(InventorySheet))}</div>`
  useBagOpen.setState({ opensOn: 'shards', forSlot: null })
  shardsBag = main()
  useBagOpen.setState({ opensOn: 'resources', forSlot: 4 })
  slotBag = main()
  useBagOpen.setState({ opensOn: 'resources', forSlot: null })
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  const s = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...s.cursor, x: s.cursor.x + 4n } })
  useTerrain.setState({ sheet: false })
  viewRow = [TouchControls, ViewHotbar, ChatDock].map((c) => renderToString(createElement(c))).join('')
  useTerrain.setState({ sheet: true })
  useBagOpen.setState({ opensOn: 'shards', forSlot: null })
  viewBag = [TouchControls, ViewHotbar].map((c) => renderToString(createElement(c))).join('')
  useBagOpen.setState({ opensOn: 'resources', forSlot: null })
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 60_000)
afterAll(async () => { await browser?.close() })

describe.skipIf(!HAVE_CHROMIUM)('the BAG with SHARDS in a real browser', () => {
  for (const [name, w, h, touch] of sizes) {
    it(`${name}: four tabs that fit, the card on the screen, search and folders over 80px tiles, nothing cut, white words`, async () => {
      const m = await open(shardsBag, w, h, touch, SHOTS && `${SHOTS}/after-main-shards-${name}.png`)
      expect(m.tabs.map((t) => t.word)).toEqual(['RESOURCES', 'SHARDS', 'CREW', 'ADVANCED'])
      expect(m.tabs.filter((t) => !t.fits)).toEqual([])
      const [l, t, r, b] = m.card
      expect(l).toBeGreaterThanOrEqual(0)
      expect(t).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThanOrEqual(w)
      expect(b).toBeLessThanOrEqual(h)
      expect(m.bar).toBe(true)
      expect(m.thumbs.length).toBe(NAMES.length)
      expect(new Set(m.thumbs)).toEqual(new Set([80]))
      expect(m.cut).toBe(0)
      expect(m.dim).toEqual([])
    }, 30_000)

    it(`${name}: opened for an empty slot, the title line names it`, async () => {
      const m = await open(slotBag, w, h, touch, SHOTS && `${SHOTS}/after-main-emptyslot-${name}.png`)
      expect(m.tabs.filter((t) => !t.fits)).toEqual([])
      expect(m.dim).toEqual([])
    }, 30_000)

    it(`${name}: VIEW's row with MAIN's BAG, and VIEW's bag open on the screen`, async () => {
      const row = await open(viewRow, w, h, touch, SHOTS && `${SHOTS}/after-view-row-${name}.png`)
      expect(row.bagKey).not.toBeNull()
      expect(row.bagKey === 'none').toBe(touch)
      const m = await open(viewBag, w, h, touch, SHOTS && `${SHOTS}/after-view-bag-${name}.png`)
      const [l, t, r, b] = m.card
      expect(l).toBeGreaterThanOrEqual(0)
      expect(t).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThanOrEqual(w)
      expect(b).toBeLessThanOrEqual(h)
      expect(m.thumbs.length).toBe(NAMES.length)
    }, 30_000)
  }
})
