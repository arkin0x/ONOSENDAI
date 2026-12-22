/**
 * bagMakeLayout.test.tsx - the BAG with MAKE and SHARDS › FEED (unified BAG plan, PR 6) measured in a real browser with
 * the app's own stylesheet, at 360x800 and 412x915 phones, 844x390 and 740x360 phones on their side, and a 1280x800
 * desktop:
 *
 * - the five worded tabs (MINING, BLUEPRINTS, SHARDS, ITEMS, MAKE) stand on one line, each word whole, inside the
 *   card; MAKE's B printed with a mouse only;
 * - on MAKE the card stands exactly where it stands on MINING (no jump), on the screen and above the hotbar, with
 *   only the hotbar beside it; every tile wears an 80px picture, its word whole, none past the card's sides; PLACED BY
 *   YOU is inside the card and reached by scrolling the body where it does not fit; the words are white or the mint;
 * - SHARDS › FEED: MINE and FEED over the feed's tiles, the card where it stood, every feed tile inside it;
 * - the same MAKE in VIEW;
 * - the teaching BUILD bar's one BUILD (TERRAIN is not on the teaching list), on the screen.
 *
 * Nothing is fetched: the page is set from a string. With BAG_MAKE_SHOTS=1 each case is also saved as a picture for
 * the owner (onosendai/bag-make/shots/after-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'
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
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig() as object), useCover: () => () => undefined }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../../hud/TouchControls'
import { ChatDock } from '../../hud/ChatDock'
import { BuildBar } from '../../hud/BuildBar'
import { ViewHotbar, HotbarSlots } from '../Hotbar'
import { InventorySheet } from '../TerrainView'
import { TerrainDock } from '../TerrainDock'
import { useBagOpen } from '../bagOpen'
// Imported for what they lend the bag: MAKE, and SHARDS › FEED (terrain/bagPanels.ts).
import '../../hud/StashModals'
import { useTerrain } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useShards, type PlacedLast } from '../../store/useShards'
import { useFeed } from '../../store/useFeed'
import { useThumbs } from '../../store/useThumbs'
import { useBuilder } from '../../store/useBuilder'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../../store/modeOrder'
import { thumbKeyOf } from '../../lib/thumbKey'
import { useCyberspace } from '../../store/useCyberspace'
import { useViewToggle } from '../../store/viewToggle'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory } from '../../lib/terrain/terrainDb'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('bagMakeLayout: Playwright Chromium is not installed here; the MAKE layout test is skipped')
const SHOTS = process.env.BAG_MAKE_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/bag-make/shots' : null

const page = (m: string, bag: boolean): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head>`
  + `<body><div class="app${bag ? ' app--bag' : ''}"><button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>${m}</div></body></html>`

const NAMES = ['Lantern', 'Silver Key', 'Basilica Arch, west wing', 'Torch', 'Pillar', 'Gate', 'Crystal', 'Bench']
const COLOURS = ['#7cffc4', '#ffd27d', '#8fe9ff', '#ff8fb1', '#c9a6ff', '#ffffff']
const piece = (name: string): string => JSON.stringify({ v: 2, name, unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] })
const picture = (c: string): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M40 12 66 40 40 68 14 40Z" fill="${c}" fill-opacity=".85"/><path d="M40 12 40 68" stroke="#02121a" stroke-width="2"/></svg>`)}`

let browser: Browser | null = null
const SIZES: Array<[string, number, number, boolean]> = [
  ['320x640', 320, 640, true], ['360x800', 360, 800, true], ['412x915', 412, 915, true], ['768x1024', 768, 1024, true], ['844x390', 844, 390, true], ['740x360', 740, 360, true], ['1280x800', 1280, 800, false],
]

/** Every part of the HUD that may be on screen behind the bag (the hotbar's slots aside). */
const HUD = '.hamburger-menu, .terraindock__btn, .terraindock__plate, .touchops > button, .nudgebtn, .scanvisor, .viewstar, .flyorb, .chatdock__chip, .terrain-placehere, .terrain-gravity, .hudline__text'

type Box = [number, number, number, number]
type Measure = {
  card: Box
  tabs: Array<{ word: string; fits: boolean; top: number; l: number; r: number }>
  tabKey: string | null
  tiles: Array<{ word: string; thumb: number; whole: boolean; box: Box }>
  placed: { box: Box; inBody: boolean; reach: boolean } | null
  sources: string[]
  feed: Array<{ box: Box }>
  hud: string[]
  slots: Array<{ top: number; shown: boolean; onTop: boolean }>
  dim: string[]
  bar: { box: Box; buttons: string[]; gap: number; home: Box | null; build: Box | null } | null
  explain: { chamfered: boolean; radius: string; box: Box } | null
  refresh: Box | null
  ws: { box: Box; word: string; whole: boolean; ink: string; fill: string; line: string; tileLine: string; tileFill: string; lastThumb: Box; rightmost: number } | null
}

async function open(html: string, w: number, h: number, touch: boolean, shot: string | null, bag = true): Promise<Measure> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html, bag))
  const out = await tab.evaluate((hudSel) => {
    const box = (e: Element): [number, number, number, number] => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
    const cardEl = document.querySelector('.terrain-sheet__card')
    const bodyEl = document.querySelector('.terrain-sheet__body') as HTMLElement | null
    const tabs = [...document.querySelectorAll('.terrain-sheet__tab')].map((e) => {
      const r = e.getBoundingClientRect()
      const word = [...e.childNodes].filter((n) => !(n instanceof Element && n.classList.contains('terrain-key'))).map((n) => n.textContent).join('')
      return { word, fits: (e as HTMLElement).scrollWidth <= (e as HTMLElement).clientWidth, top: Math.round(r.top), l: r.left, r: r.right }
    })
    const key = document.querySelector('.terrain-sheet__tab .terrain-key')
    const tabKey = key ? getComputedStyle(key).display : null
    const tiles = [...document.querySelectorAll('.bagmake__tile')].map((t) => {
      const word = t.querySelector('.bagmake__word') as HTMLElement
      return { word: word.textContent ?? '', thumb: Math.round(t.querySelector('.itemthumb')!.getBoundingClientRect().width), whole: word.scrollWidth <= word.clientWidth + 0.5, box: box(t) }
    })
    const placedEl = document.querySelector('.bagmake__placed')
    let placed = null
    if (placedEl && bodyEl) {
      const b = box(bodyEl)
      const p = box(placedEl)
      // Scrolled to the end of the body, PLACED BY YOU is wholly seen inside it.
      const scroller = placedEl.closest('.bagmake') as HTMLElement
      const scrollers = [bodyEl, scroller].filter((x) => x && x.scrollHeight > x.clientHeight + 1)
      for (const s of scrollers) s.scrollTop = s.scrollHeight
      const p2 = box(placedEl)
      const b2 = box(bodyEl)
      const reach = p2[1] >= b2[1] - 0.5 && p2[3] <= b2[3] + 0.5 && p2[3] <= window.innerHeight
      for (const s of scrollers) s.scrollTop = 0
      placed = { box: p, inBody: p[0] >= b[0] - 0.5 && p[2] <= b[2] + 0.5, reach }
    }
    const sources = [...document.querySelectorAll('.bagshards__source')].map((e) => e.textContent ?? '')
    const feed = [...document.querySelectorAll('.bagshards .feed__tile')].map((e) => ({ box: box(e) }))
    const seen = (e: Element): boolean => { const st = getComputedStyle(e); const r = e.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0 && !e.closest('.terrain-sheet, .terrain-hotbar, .buildbar') }
    const hud = [...document.querySelectorAll(hudSel)].filter(seen).map((e) => String(e.className).split(' ')[0])
    const slots = [...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((e) => {
      const r = e.getBoundingClientRect()
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)
      return { top: r.top, shown: getComputedStyle(e).visibility !== 'hidden', onTop: !!hit && (hit === e || e.contains(hit)) }
    })
    const ok = new Set(['rgb(255, 255, 255)', 'rgb(124, 255, 196)', 'rgb(230, 251, 255)'])
    const dim = [...document.querySelectorAll('.terrain-sheet__sub, .bagmake__word, .bagmake__placed, .bagshards__chip, .terrain-kind__name')]
      .filter((e) => (e.textContent ?? '').trim() !== '' && !ok.has(getComputedStyle(e).color)).map((e) => `${String(e.className).split(' ')[0]}: ${getComputedStyle(e).color}`)
    const barEl = document.querySelector('.buildbar')
    const text = barEl?.querySelector('.hyperbar__text')
    const buildEl = barEl?.querySelector('.buildbar__make')
    const homeEl = barEl?.querySelector('.buildbar__home')
    const bar = barEl ? {
      box: box(barEl),
      buttons: [...barEl.querySelectorAll('.buildbar__act:not(.buildbar__home)')].map((b) => (b.textContent ?? '').trim()),
      // From the header's first row (its line, EXIT) down to the BUILD button: no empty row kept between them.
      gap: buildEl && text ? buildEl.getBoundingClientRect().top - Math.max(text.getBoundingClientRect().bottom, barEl.querySelector('.buildbar__exit')?.getBoundingClientRect().bottom ?? 0) : 0,
      home: homeEl ? box(homeEl) : null,
      build: buildEl ? box(buildEl) : null,
    } : null
    const pill = document.querySelector('.bagfeed .explain__pill')
    const explain = pill ? { chamfered: pill.classList.contains('chamfered'), radius: getComputedStyle(pill).borderTopLeftRadius, box: box(pill) } : null
    const refreshEl = document.querySelector('.bagfeed .feed__refresh')
    const refresh = refreshEl ? box(refreshEl) : null
    // OPEN WORKSHOP: its box, its words whole, and the pictures it lines up with (the last tile's, and the row's rightmost).
    const wsEl = document.querySelector('.bagmake__wsbtn')
    const thumbs = [...document.querySelectorAll('.bagmake__tile .itemthumb')].map(box)
    const wsWord = wsEl?.querySelector('.bagmake__wsword') as HTMLElement | null
    const ws = wsEl && wsWord && thumbs.length ? { box: box(wsEl), word: wsWord.textContent ?? '', whole: wsWord.scrollWidth <= wsWord.clientWidth + 0.5, ink: getComputedStyle(wsEl).color, fill: getComputedStyle(wsEl).getPropertyValue('--fill').trim(), line: getComputedStyle(wsEl).getPropertyValue('--border-c').trim(), tileLine: getComputedStyle(document.querySelector('.bagmake__tile .itemthumb')!).getPropertyValue('--chamfer-line').trim(), tileFill: getComputedStyle(document.querySelector('.bagmake__tile .itemthumb')!).getPropertyValue('--chamfer-fill').trim(), lastThumb: thumbs.at(-1)!, rightmost: Math.max(...thumbs.map((t) => t[2])) } : null
    return { card: cardEl ? box(cardEl) : [0, 0, 0, 0] as [number, number, number, number], tabs, tabKey, tiles, placed, sources, feed, hud, slots, dim, bar, explain, refresh, ws }
  }, HUD)
  if (shot) await tab.screenshot({ path: shot })
  await ctx.close()
  return out
}

let makeBag = ''
/** MAKE with nine tiles (no AGAIN), and with the teaching list's eight (no BLUEPRINT, no AGAIN). */
let makeNine = ''
let makeTeach = ''
let resourcesBag = ''
let feedBag = ''
let viewMake = ''
let buildBar = ''
let buildBarHome = ''

beforeAll(async () => {
  const shards: ShardModel[] = NAMES.map((n, i) => ({ ...fromPayload(JSON.parse(piece(n)), `s${i}`)!, updatedAt: 100 - i }))
  useWorkshop.setState({ shards })
  // The feed: other people's objects, with their pictures.
  const pk = 'ab'.repeat(32)
  const objects = shards.slice(0, 6).map((s, i) => ({ id: `f${i}`.padEnd(64, '0'), pubkey: pk, createdAt: 10 - i, d: s.id, address: `33331:${pk}:${s.id}`, shard: s, event: {} }))
  useFeed.setState({ objects: objects as never, listings: [], loading: false, exhausted: true, started: true })
  useThumbs.setState({ urls: Object.fromEntries(shards.map((s, i) => [thumbKeyOf(s), picture(COLOURS[i % COLOURS.length])])) })
  // Five things placed, the last one a message, so AGAIN and PLACED BY YOU have something to show.
  useShards.setState({ mine: Array.from({ length: 5 }, () => ({}) as never), placedLast: { pending: { type: 'message', text: 'see you at the skyway' } } as unknown as PlacedLast })
  useTerrain.setState({ sheet: true, inventory: { ...emptyInventory(), counts: { 1: 12, 2: 30, 5: 4 }, hotbar: [1, 2, 5, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, null, null, null, null, null], slot: 4 } })
  const main = (): string => `<div class="terrainview is-bag">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}${renderToString(createElement(InventorySheet))}</div>`
  useBagOpen.setState({ tab: 'make', forSlot: false })
  makeBag = main()
  const placedLast = useShards.getState().placedLast
  useShards.setState({ placedLast: null })
  makeNine = main()
  useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
  makeTeach = main()
  useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
  useShards.setState({ placedLast })
  useBagOpen.setState({ tab: 'resources', forSlot: false })
  resourcesBag = main()
  useBagOpen.setState({ tab: 'shards', source: 'feed', forSlot: false })
  feedBag = main()
  useBagOpen.setState({ source: 'mine' })
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  useBagOpen.setState({ tab: 'make' })
  viewMake = [TouchControls, ViewHotbar, ChatDock].map((c) => renderToString(createElement(c))).join('')
  useTerrain.setState({ sheet: false })
  // The teaching BUILD bar: a newcomer in BUILD mode.
  useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
  useBuilder.setState({ active: true, quiet: false })
  buildBar = renderToString(createElement(BuildBar))
  // The build cursor off your avatar: RETURN TO AVATAR shows.
  const cs = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...cs.position, x: cs.position.x + 3n } })
  buildBarHome = renderToString(createElement(BuildBar))
  useBuilder.setState({ active: false })
  useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
  useBagOpen.setState({ tab: 'resources' })
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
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

/** Five worded tabs on one line, each whole and inside the card; MAKE's B printed with a mouse only. */
function fiveTabs(m: Measure, touch: boolean): void {
  expect(m.tabs.map((x) => x.word)).toEqual(['MINING', 'BLUEPRINTS', 'SHARDS', 'ITEMS', 'MAKE'])
  expect(m.tabs.filter((x) => !x.fits).map((x) => x.word)).toEqual([])
  expect(new Set(m.tabs.map((x) => x.top)).size).toBe(1)
  for (const x of m.tabs) {
    expect(x.l, x.word).toBeGreaterThanOrEqual(m.card[0] - 0.5)
    expect(x.r, x.word).toBeLessThanOrEqual(m.card[2] + 0.5)
  }
  expect(m.tabKey).not.toBeNull()
  expect(m.tabKey === 'none').toBe(touch)
}

describe.skipIf(!HAVE_CHROMIUM)('the BAG with MAKE in a real browser', () => {
  for (const [name, w, h, touch] of SIZES) {
    it(`${name}: MAKE where MINING stands, five whole tabs, 80px tiles with whole words, PLACED BY YOU in reach, only the hotbar beside it`, async () => {
      const m = await open(makeBag, w, h, touch, SHOTS && `${SHOTS}/after-make-${name}.png`)
      const r = await open(resourcesBag, w, h, touch, null)
      fiveTabs(m, touch)
      onlyTheHotbar(m, w, h)
      expect(m.card, 'the card does not move or resize').toEqual(r.card)
      expect(m.tiles.map((t) => t.word)).toEqual(['SHARD', 'MESSAGE', 'AUDIO', 'ITEM', 'CHEST', 'DOOR', 'SEED', 'BLUEPRINT', 'CASHU', 'AGAIN'])
      expect(new Set(m.tiles.map((t) => t.thumb))).toEqual(new Set([80]))
      expect(m.tiles.filter((t) => !t.whole).map((t) => t.word)).toEqual([])
      for (const t of m.tiles) {
        expect(t.box[0], t.word).toBeGreaterThanOrEqual(m.card[0] - 0.5)
        expect(t.box[2], t.word).toBeLessThanOrEqual(m.card[2] + 0.5)
      }
      expect(m.placed).not.toBeNull()
      expect(m.placed!.inBody).toBe(true)
      expect(m.placed!.reach).toBe(true)
      expect(m.dim).toEqual([])
      // OPEN WORKSHOP: dressed as a tile's picture (its dark fill and faint white line) with white words (owner, 2026-12-11),
      // as tall as a picture and level with the last tile's, from beside it to under the rightmost picture above, or the
      // whole next row when the last tile ends one.
      const ws = m.ws!
      expect(ws.word).toBe('OPEN WORKSHOP')
      expect(ws.whole).toBe(true)
      expect(ws.fill).toBe(ws.tileFill)
      expect(ws.line).toBe(ws.tileLine)
      expect(ws.ink).toBe('rgb(255, 255, 255)')
      expect(ws.box[3] - ws.box[1]).toBeCloseTo(80, 0)
      expect(ws.box[2]).toBeCloseTo(ws.rightmost, 0)
      if (ws.lastThumb[2] < ws.rightmost - 1) {
        expect(ws.box[1]).toBeCloseTo(ws.lastThumb[1], 0)
        expect(ws.box[0]).toBeGreaterThan(ws.lastThumb[2])
      } else expect(ws.box[1]).toBeGreaterThan(ws.lastThumb[3])
    }, 30_000)

    it(`${name}: SHARDS › FEED: MINE and FEED over the feed, the card where it stood, every tile inside it`, async () => {
      const m = await open(feedBag, w, h, touch, SHOTS && `${SHOTS}/after-feed-${name}.png`)
      const r = await open(resourcesBag, w, h, touch, null)
      fiveTabs(m, touch)
      onlyTheHotbar(m, w, h)
      expect(m.card).toEqual(r.card)
      expect(m.sources).toEqual(['MINE', 'FEED'])
      // EXPLAIN wears the bag's chamfer, not the menu's round pill.
      expect(m.explain).toMatchObject({ chamfered: true, radius: '0px' })
      // REFRESH and EXPLAIN on one row under the list (review of #1147): side by side, middles level, both in the card.
      const [rl, rt, rr, rb] = m.refresh!
      const [el, et, er, eb] = m.explain!.box
      expect(Math.abs((rt + rb) / 2 - (et + eb) / 2)).toBeLessThanOrEqual(2)
      expect(el).toBeGreaterThanOrEqual(rr)
      expect(rl).toBeGreaterThanOrEqual(m.card[0] - 0.5)
      expect(er).toBeLessThanOrEqual(m.card[2] + 0.5)
      // On a short screen the bag's body scrolls as one (styles.css, max-height 520px): the row is under the list there, in that scroll.
      if (h > 520) expect(eb).toBeLessThanOrEqual(m.card[3] + 0.5)
      expect(m.feed.length).toBeGreaterThan(0)
      for (const t of m.feed) {
        expect(t.box[0]).toBeGreaterThanOrEqual(m.card[0] - 0.5)
        expect(t.box[2]).toBeLessThanOrEqual(m.card[2] + 0.5)
      }
    }, 30_000)

    it(`${name}: MAKE in VIEW, only the hotbar beside it`, async () => {
      const m = await open(viewMake, w, h, touch, SHOTS && `${SHOTS}/after-view-make-${name}.png`)
      fiveTabs(m, touch)
      onlyTheHotbar(m, w, h)
      expect(m.tiles.length).toBe(10)
    }, 30_000)

    it(`${name}: the teaching BUILD bar: one BUILD (no TERRAIN on the teaching list) right under its line, RETURN TO AVATAR moving nothing`, async () => {
      const m = await open(buildBar, w, h, touch, SHOTS && `${SHOTS}/after-buildbar-${name}.png`, false)
      expect(m.bar).not.toBeNull()
      expect(m.bar!.buttons).toEqual(['BUILD'])
      expect(m.bar!.home).toBeNull()
      const [l, t, r, b] = m.bar!.box
      expect(l).toBeGreaterThanOrEqual(0)
      expect(t).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThanOrEqual(w)
      expect(b).toBeLessThanOrEqual(h)
      // No empty row kept for RETURN TO AVATAR: BUILD sits right under the line and EXIT.
      expect(m.bar!.gap).toBeLessThanOrEqual(12)
      // RETURN TO AVATAR coming moves nothing: the bar keeps its box and BUILD its place; it is inside the bar, clear of BUILD.
      const withHome = await open(buildBarHome, w, h, touch, SHOTS && `${SHOTS}/after-buildbar-home-${name}.png`, false)
      expect(withHome.bar!.home).not.toBeNull()
      expect(withHome.bar!.box).toEqual(m.bar!.box)
      expect(withHome.bar!.build).toEqual(m.bar!.build)
      const hb = withHome.bar!.home!
      expect(hb[0]).toBeGreaterThanOrEqual(l)
      expect(hb[2]).toBeLessThanOrEqual(r)
      expect(hb[0] >= withHome.bar!.build![2] || hb[3] <= withHome.bar!.build![1]).toBe(true)
    }, 30_000)
  }
})

/** Where MAKE's shots for the owner go (MAKEWS_SHOTS=1), else none. */
const WS_SHOTS = process.env.MAKEWS_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/screenshots-makews' : null

describe.skipIf(!HAVE_CHROMIUM)('OPEN WORKSHOP on every MAKE grid', () => {
  const sizes: Array<[string, number, number, boolean]> = [['390x844', 390, 844, true], ...SIZES]
  for (const [name, w, h, touch] of sizes) {
    it(`${name}: nine tiles and the teaching list's eight: never one column wide, its words whole, white, level with the last picture or under it`, async () => {
      for (const [what, html, count] of [['nine', makeNine, 9], ['teaching', makeTeach, 8]] as const) {
        const m = await open(html, w, h, touch, WS_SHOTS && name === '390x844' ? `${WS_SHOTS}/after-390x844-make-${what}-tiles.png` : null)
        expect(m.tiles.length, what).toBe(count)
        const ws = m.ws!
        expect(ws.word).toBe('OPEN WORKSHOP')
        expect(ws.whole, `${what}: words whole`).toBe(true)
        expect(ws.fill).toBe(ws.tileFill)
        expect(ws.box[3] - ws.box[1]).toBeCloseTo(80, 0)
        expect(ws.box[2]).toBeCloseTo(ws.rightmost, 0)
        // At least two pictures wide: beside the last tile over two columns or more, or the whole next row.
        expect(ws.box[2] - ws.box[0], `${what}: wider than one column`).toBeGreaterThan(160)
        if (ws.box[1] < ws.lastThumb[3]) {
          expect(ws.box[1]).toBeCloseTo(ws.lastThumb[1], 0)
          expect(ws.box[0]).toBeGreaterThan(ws.lastThumb[2])
        } else expect(ws.box[0]).toBeLessThanOrEqual(Math.min(...m.tiles.map((t) => t.box[0])) + 40)
        expect(ws.box[2]).toBeLessThanOrEqual(m.card[2] + 0.5)
      }
    }, 30_000)
  }
})
