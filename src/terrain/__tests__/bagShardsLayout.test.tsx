/**
 * bagShardsLayout.test.tsx - the BAG with SHARDS (owner, 2026-12-05) measured in a real browser, with the app's own
 * stylesheet, at 412x915, 360x800 and 320x640 phones, an 840x1000 touch screen (a foldable open) and a 1280x800
 * desktop: the four tabs (RESOURCES, SHARDS, ITEMS, BLUEPRINTS) each fit their word on one line; the card stays on the screen and ends above the hotbar; the
 * search and the folder chips stand over the tiles, three to a row from 360 up; every picture is 80px; no tile is cut
 * off at the side; the words are white or the bag's mint. While the bag is open, in MAIN and in VIEW, nothing of the
 * HUD shows but the hotbar, which stays on top and clear of the card. VIEW's row has MAIN's BAG; PLACE OBJECT's rows,
 * each with EQUIP, keep their names whole and line up.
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
import { PlaceObjectPicker } from '../../hud/PlaceObjectPicker'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('bagShardsLayout: Playwright Chromium is not installed here; the bag layout test is skipped')
const SHOTS = process.env.BAG_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/bag-shards/shots' : null

const page = (m: string, bag: boolean): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head>`
  + `<body><div class="app${bag ? ' app--bag' : ''}"><button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>${m}</div></body></html>`

const NAMES = ['Lantern', 'Silver Key', 'Basilica Arch, west wing', 'Torch', 'Pillar', 'Gate', 'Crystal', 'Bench', 'Banner', 'Orb', 'Stair', 'Window']
const COLOURS = ['#7cffc4', '#ffd27d', '#8fe9ff', '#ff8fb1', '#c9a6ff', '#ffffff']
const piece = (name: string): string => JSON.stringify({ v: 2, name, unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] })
const picture = (c: string): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M40 12 66 40 40 68 14 40Z" fill="${c}" fill-opacity=".85"/><path d="M40 12 40 68" stroke="#02121a" stroke-width="2"/></svg>`)}`

let browser: Browser | null = null
const sizes: Array<[string, number, number, boolean]> = [
  ['412x915', 412, 915, true], ['360x800', 360, 800, true], ['320x640', 320, 640, true], ['840x1000-touch', 840, 1000, true], ['1280x800', 1280, 800, false],
]

/** Every part of the HUD that may be on screen behind the bag (the hotbar's slots aside). */
const HUD = '.hamburger-menu, .terraindock__btn, .terraindock__plate, .touchops > button, .nudgebtn, .scanvisor, .viewstar, .flyorb, .chatdock__chip, .terrain-placehere, .terrain-gravity, .terrain-viewline__text'

type Measure = {
  tabs: Array<{ word: string; fits: boolean }>; card: [number, number, number, number]; thumbs: number[]; cut: number; bar: boolean; dim: string[]; bagKey: string | null
  columns: number; hud: string[]; slots: Array<{ top: number; shown: boolean; onTop: boolean }>
  pick: { box: number; rows: Array<{ name: number; eq: number; eqRight: number; right: number; words: boolean }> }
  recall: { icon: boolean; clear: boolean; inside: boolean } | null
}

async function open(html: string, w: number, h: number, touch: boolean, shot: string | null, bag = true): Promise<Measure> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html, bag))
  const out = await tab.evaluate((hudSel) => {
    const card = document.querySelector('.terrain-sheet__card')?.getBoundingClientRect()
    const body = document.querySelector('.terrain-sheet__body')?.getBoundingClientRect()
    const tabs = [...document.querySelectorAll('.terrain-sheet__tab')].map((e) => ({ word: e.textContent ?? '', fits: (e as HTMLElement).scrollWidth <= (e as HTMLElement).clientWidth }))
    const thumbs = [...document.querySelectorAll('.bagshard .itemthumb')].map((e) => Math.round(e.getBoundingClientRect().width))
    // A tile whose box runs past the body's sides (the scroll bar's room aside).
    const cut = body ? [...document.querySelectorAll('.bagshard')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < body.left - 0.5 || r.right > body.right + 0.5 }).length : 0
    const bar = !!document.querySelector('.bagshards__bar .searchfield') && !!document.querySelector('.bagshards__bar .bagshards__chips')
    // Words in the bag that are neither white nor the bag's mint (nor its dimmed tab words): dim grey copy.
    const ok = new Set(['rgb(255, 255, 255)', 'rgb(124, 255, 196)', 'rgb(230, 251, 255)'])
    const dim = [...document.querySelectorAll('.terrain-sheet__sub, .bagshard__name, .bagshard__status, .bagshards__chip, .terrain-kind__name')]
      .filter((e) => (e.textContent ?? '').trim() !== '' && !ok.has(getComputedStyle(e).color)).map((e) => `${e.className}: ${getComputedStyle(e).color}`)
    // VIEW's BAG prints its key (I) with a mouse only, as MAIN's does.
    const key = document.querySelector('.terraindock--view .terraindock__btn--bag .terrain-key')
    const bagKey = key ? getComputedStyle(key).display : null
    const tiles = [...document.querySelectorAll('.bagshard')].map((e) => Math.round(e.getBoundingClientRect().top))
    const columns = tiles.filter((t) => t === tiles[0]).length
    // What of the HUD can be seen: shown, with a size, not part of the bag or the hotbar.
    const seen = (e: Element): boolean => { const st = getComputedStyle(e); const r = e.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0 && !e.closest('.terrain-sheet, .terrain-hotbar') }
    const hud = [...document.querySelectorAll(hudSel)].filter(seen).map((e) => String(e.className).split(' ')[0])
    const slots = [...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((e) => {
      const r = e.getBoundingClientRect()
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)
      return { top: r.top, shown: getComputedStyle(e).visibility !== 'hidden', onTop: !!hit && (hit === e || e.contains(hit)) }
    })
    // PLACE OBJECT's rows (hud/PlaceObjectPicker.tsx): the name's room, EQUIP's width and right edge, the row's right
    // edge, and whether every word of the name fits whole on a line of its own (no word broken in the middle).
    const pickBox = document.querySelector('.stash-modal')?.getBoundingClientRect().right ?? 0
    const rows = [...document.querySelectorAll('.objpick__list li')].filter((li) => li.querySelector(':scope > .objpick__acts > .objpick__toslot')).map((li) => {
      const name = li.querySelector('.objpick__name') as HTMLElement
      const eq = li.querySelector(':scope > .objpick__acts > .objpick__toslot')!.getBoundingClientRect()
      const row = li.querySelector(':scope > .objpick__row')!.getBoundingClientRect()
      const probe = document.createElement('span')
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap'
      name.appendChild(probe)
      const words = (name.textContent ?? '').split(/\s+/).filter(Boolean).every((w) => { probe.textContent = w; return probe.getBoundingClientRect().width <= name.clientWidth + 0.5 })
      probe.remove()
      return { name: row.width, eq: eq.width, eqRight: eq.right, right: li.getBoundingClientRect().right, words }
    })
    const pick = { box: pickBox, rows }
    // VIEW's RECALL, one column wide: its icon, and its key (with a mouse) clear of the icon, both inside the button.
    const rb = document.querySelector('.touchops--viewdock > .touchops__cancel')
    const icon = rb?.querySelector('svg')?.getBoundingClientRect()
    const k = rb?.querySelector('.terrain-key')
    const kr = k && getComputedStyle(k).display !== 'none' ? k.getBoundingClientRect() : null
    const br = rb?.getBoundingClientRect()
    const recall = rb && br ? {
      icon: !!icon && icon.width > 0,
      clear: !kr || !icon || kr.right <= icon.left || kr.left >= icon.right || kr.bottom <= icon.top || kr.top >= icon.bottom,
      inside: [icon, kr].every((r) => !r || (r.left >= br.left - 0.5 && r.right <= br.right + 0.5 && r.top >= br.top - 0.5 && r.bottom <= br.bottom + 0.5)),
    } : null
    return { recall, pick, columns, hud, slots, bagKey, tabs, card: card ? [card.left, card.top, card.right, card.bottom] as [number, number, number, number] : [0, 0, 0, 0] as [number, number, number, number], thumbs, cut, bar, dim }
  }, HUD)
  if (shot) await tab.screenshot({ path: shot })
  await ctx.close()
  return out
}

let shardsBag = ''
let slotBag = ''
let viewRow = ''
let viewBag = ''
let picker = ''

beforeAll(async () => {
  const shards: ShardModel[] = NAMES.map((n, i) => ({ ...fromPayload(JSON.parse(piece(n)), `s${i}`)!, updatedAt: 100 - i }))
  useWorkshop.setState({ shards })
  useThumbs.setState({ urls: Object.fromEntries(shards.map((s, i) => [thumbKeyOf(s), picture(COLOURS[i % COLOURS.length])])) })
  useShardFolders.setState({ storage: 'memory', tree: { folders: { f1: { id: 'f1', name: 'Maze Kit', parent: null, at: 1 }, f2: { id: 'f2', name: 'Basilica', parent: 'f1', at: 2 }, f3: { id: 'f3', name: 'Lights', parent: null, at: 3 } }, assign: { s2: 'f2', s0: 'f3', s3: 'f3' }, collapsed: {}, alias: {} } })
  // Lantern in slot 4 already, the bag on slot 5.
  useTerrain.setState({ sheet: true, inventory: { ...emptyInventory(), counts: { 1: 12, 2: 30, 5: 4 }, hotbar: [1, 2, 5, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, null, null, null, null, null], slot: 4 } })
  const main = (): string => `<div class="terrainview is-bag">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}${renderToString(createElement(InventorySheet))}</div>`
  useBagOpen.setState({ tab: 'shards', forSlot: true })
  shardsBag = main()
  useBagOpen.setState({ tab: 'resources', forSlot: true })
  slotBag = main()
  // PLACE OBJECT, as StashModals.tsx's Shell draws it (one long name among them, as the owner's own pieces have).
  useWorkshop.setState({ shards: [...shards, { ...shards[1], id: 's9', name: 'Basilica Cloister Archway', updatedAt: 1 }] })
  picker = '<div class="modal modal--fill" role="dialog" aria-modal="true"><div class="modal__card login stash-modal stash-modal--fill">'
    + `<div class="login__head"><h2 class="modal__title">Place an object</h2></div>${renderToString(createElement(PlaceObjectPicker))}</div></div>`
  useWorkshop.setState({ shards })
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  const s = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...s.cursor, x: s.cursor.x + 4n } })
  useTerrain.setState({ sheet: false })
  viewRow = [TouchControls, ViewHotbar, ChatDock].map((c) => renderToString(createElement(c))).join('')
  useTerrain.setState({ sheet: true })
  useBagOpen.setState({ tab: 'shards', forSlot: true })
  viewBag = [TouchControls, ViewHotbar, ChatDock].map((c) => renderToString(createElement(c))).join('')
  useBagOpen.setState({ tab: 'resources', forSlot: false })
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 60_000)
afterAll(async () => { await browser?.close() })

/** The card on the screen, ending above the hotbar's row; the hotbar shown, on top and clear of it; no other HUD seen. */
function onlyTheHotbar(m: Measure, w: number, h: number): void {
  const [l, t, r, b] = m.card
  expect(l).toBeGreaterThanOrEqual(0)
  expect(t).toBeGreaterThanOrEqual(0)
  expect(r).toBeLessThanOrEqual(w)
  expect(b).toBeLessThanOrEqual(h)
  expect(m.hud).toEqual([])
  expect(m.slots.length).toBe(9)
  expect(m.slots.every((s) => s.shown && s.onTop)).toBe(true)
  expect(b).toBeLessThanOrEqual(Math.min(...m.slots.map((s) => s.top)))
}

describe.skipIf(!HAVE_CHROMIUM)('the BAG with SHARDS in a real browser', () => {
  for (const [name, w, h, touch] of sizes) {
    it(`${name}: four tabs that fit, search and folders over 80px tiles (three to a row from 360), nothing cut, white words; only the hotbar beside it`, async () => {
      const m = await open(shardsBag, w, h, touch, SHOTS && `${SHOTS}/after-main-shards-${name}.png`)
      expect(m.tabs.map((t) => t.word)).toEqual(['RESOURCES', 'SHARDS', 'ITEMS', 'BLUEPRINTS'])
      expect(m.tabs.filter((t) => !t.fits)).toEqual([])
      onlyTheHotbar(m, w, h)
      expect(m.bar).toBe(true)
      expect(m.thumbs.length).toBe(NAMES.length)
      expect(new Set(m.thumbs)).toEqual(new Set([80]))
      expect(m.cut).toBe(0)
      expect(m.columns).toBeGreaterThanOrEqual(w >= 360 ? 3 : 2)
      expect(m.dim).toEqual([])
    }, 30_000)

    it(`${name}: RESOURCES, opened for an empty slot, fits its tabs and words`, async () => {
      const m = await open(slotBag, w, h, touch, SHOTS && `${SHOTS}/after-main-emptyslot-${name}.png`)
      expect(m.tabs.filter((t) => !t.fits)).toEqual([])
      onlyTheHotbar(m, w, h)
      expect(m.dim).toEqual([])
    }, 30_000)

    it(`${name}: VIEW's row with MAIN's BAG, and VIEW's bag open with only the hotbar beside it`, async () => {
      const row = await open(viewRow, w, h, touch, SHOTS && `${SHOTS}/after-view-row-${name}.png`, false)
      expect(row.bagKey).not.toBeNull()
      expect(row.bagKey === 'none').toBe(touch)
      expect(row.recall).toEqual({ icon: true, clear: true, inside: true })
      const m = await open(viewBag, w, h, touch, SHOTS && `${SHOTS}/after-view-bag-${name}.png`)
      onlyTheHotbar(m, w, h)
      expect(m.thumbs.length).toBe(NAMES.length)
      expect(m.columns).toBeGreaterThanOrEqual(w >= 360 ? 3 : 2)
    }, 30_000)

    it(`${name}: PLACE OBJECT's rows fit, EQUIP one width on every row, every name whole`, async () => {
      const m = await open(picker, w, h, touch, SHOTS && `${SHOTS}/after-picker-${name}.png`, false)
      expect(m.pick.rows.length).toBeGreaterThan(0)
      expect(new Set(m.pick.rows.map((r) => Math.round(r.eq))).size).toBe(1)
      expect(new Set(m.pick.rows.map((r) => Math.round(r.eqRight))).size).toBe(1)
      for (const r of m.pick.rows) {
        expect(r.right).toBeLessThanOrEqual(m.pick.box)
        // The row's room for its picture and its name.
        expect(r.name).toBeGreaterThanOrEqual(140)
        expect(r.words).toBe(true)
      }
    }, 30_000)
  }
})
