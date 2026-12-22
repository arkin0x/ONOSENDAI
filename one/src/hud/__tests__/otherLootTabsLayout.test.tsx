/**
 * otherLootTabsLayout.test.tsx - OTHER LOOT's tabs (owner, 2026-12-05) measured in a real browser: OTHER LOOT in the
 * BAG's ITEMS tab (unified BAG plan, PR 5: the window went into the bag), with the app's own stylesheet, in headless
 * Chromium at 320x700, 360x800, 412x915 and 1280x800, holding every kind of loot so the strip has more tabs than a
 * phone fits. Each tab is a 32px button as SHARDS' MINE and FEED are (hud/ui/ChipTabs.tsx), on one line (the strip scrolls sideways, never wraps), inside the card,
 * under the bag's title line and its chips; at 320 and 360 the strip has more than it shows and the edge with more
 * fades out; a tab's words are white enough to read; and the tabs stand exactly where they stood whichever is chosen.
 * Nothing is fetched: the page is set from a string.
 *
 * Against v2 as it was before the tabs: fixtures/otherLootV2.modal.html is OTHER LOOT rendered by v2's own
 * InventoryPanel.tsx (origin/v2 aed7b351) with fixtures/otherLootMix.ts at MIX_NOW_MS. Its list must be the same
 * markup as ALL's now, in the bag. To make it again from another v2: put v2's InventoryPanel.tsx beside this one under
 * another name, render it as `mixMarkup` is rendered here, and write the result over the fixture.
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
import { layoutBrowser } from '../../test/layoutBrowser'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  relaySet: () => ['wss://relay.test'],
}))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { messageInnerTemplate, type HiddenType } from '../../lib/hidden'
import type { HeldItem } from '../../lib/inventory'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import '../InventoryPanel'
import { InventorySheet } from '../../terrain/TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useBagOpen } from '../../terrain/bagOpen'
import { ChipTabs } from '../ui/ChipTabs'
import { lootTabs, type LootTab } from '../../lib/lootTabs'
import { MIX_NOW_MS, MIX_OWNER, otherLootMix } from './fixtures/otherLootMix'

/** OTHER LOOT as v2 drew it, before the tabs (see above). */
const V2_MARKUP = readFileSync(fileURLToPath(new URL('./fixtures/otherLootV2.modal.html', import.meta.url)), 'utf8')

/** The first `<ul class="...">` with this class list and everything in it, nested lists included. */
function listIn(html: string, cls = 'secrets__list held__list'): string {
  const start = html.indexOf(`<ul class="${cls}"`)
  if (start < 0) return ''
  let depth = 0
  const tag = /<(\/?)ul\b[^>]*>/g
  tag.lastIndex = start
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return html.slice(start, m.index + m[0].length)
  }
  return ''
}

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('otherLootTabsLayout: Playwright Chromium is not installed here; the OTHER LOOT tabs layout test is skipped')

const at = { x: 1n, y: 2n, z: 3n }
const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }

function page(markup: string): string {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}</style></head>`
    // The mode's mint, as the bag's room (.terrainview, .terrain-bagroom) gives it.
    + `<body style="--terrain: #7cffc4"><div class="app">${markup}</div></body></html>`
}

let browser: Browser | null = null
let markup = ''
/** OTHER LOOT now with the same mix v2's fixture was drawn with. */
let mixMarkup = ''
let held: HeldItem[] = []
/** The strip alone, once per tab chosen, for where its tabs stand. */
const stripMarkup: Array<[LootTab, string]> = []

beforeAll(async () => {
  const me = getPublicKey(generateSecretKey())
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me } })
  const taken = (type: HiddenType, name: string, when: number): HeldItem => {
    const ev = finalizeEvent(messageInnerTemplate(`${name} text`, at, 0, when), generateSecretKey()) as NostrEvent
    return { rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type, name, event: ev, author: ev.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Abandoned Crate' }, at: when, ...(type === 'message' ? { text: `${name} text` } : {}) }
  }
  held = [
    taken('message', 'deliver to the skyway court', 100), taken('shard', 'basilica-prop-candle-stand', 99), taken('shard', 'Start line', 98),
    taken('message', 'Pieces for a course of your own', 97), taken('audio', 'Night Drive', 96), taken('seed', 'Moss seed', 95),
    taken('dna', 'Fern DNA', 94), taken('chest', 'Little chest', 93), taken('blueprint', 'Smash crate', 92), taken('shard', 'Trampoline', 91),
  ]
  useInventory.setState({ owner: me, items: Object.fromEntries(held.map((it) => [it.id, it])), storage: 'memory' })
  // The bag open on ITEMS, OTHER LOOT chosen.
  useTerrain.setState({ sheet: true })
  useBagOpen.setState({ tab: 'items', itemsChip: 'loot', forSlot: false, pick: null })
  markup = renderToString(createElement(InventorySheet))
  const tabs = lootTabs(held)
  for (const t of tabs) stripMarkup.push([t.id, renderToString(createElement(ChipTabs<LootTab>, { tabs, value: t.id, onChange: () => {}, label: 'Kinds of loot', idBase: 'loot-kinds', className: 'items-modal__kinds' }))])
  // The fixture's mix, at the fixture's moment, so "N d ago" reads the same.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(MIX_NOW_MS)
  const was = useCyberspace.getState().identity
  useCyberspace.setState({ identity: { ...was, pubkey: MIX_OWNER } })
  const mix = otherLootMix()
  useInventory.setState({ owner: MIX_OWNER, items: Object.fromEntries(mix.map((it) => [it.id, it])), storage: 'memory' })
  mixMarkup = renderToString(createElement(InventorySheet))
  vi.useRealTimers()
  useCyberspace.setState({ identity: was })
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { await browser?.close() })

type Box = { l: number; t: number; r: number; b: number }
type Measured = {
  tabs: Array<Box & { words: string; colour: string }>
  strip: Box & { scrollW: number; clientW: number; overflowX: string }
  card: Box
  head: Box
  close: Box
  rows: number
  /** The strip's mask with its end edge marked as having more, and with neither. */
  maskEnd: string
  maskNone: string
}

async function measure(width: number, height: number, touch: boolean): Promise<Measured> {
  const ctx = await browser!.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => r.abort())
  await tab.setContent(page(markup))
  const out = await tab.evaluate(() => {
    const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const modal = document.querySelector('.items-modal--loot')!
    const list = modal.querySelector('[role="tablist"][aria-label="Kinds of loot"]') as HTMLElement
    // The row itself says which edges have more (hud/ui/ChipTabs.tsx).
    const wrap = list
    const mask = (): string => { const s = getComputedStyle(list); return s.maskImage || (s as unknown as { webkitMaskImage: string }).webkitMaskImage || 'none' }
    const maskNone = mask()
    wrap.dataset.edges = 'end'
    const maskEnd = mask()
    wrap.dataset.edges = 'none'
    return {
      tabs: [...list.querySelectorAll('[role="tab"]')].map((t) => ({ ...box(t), words: t.textContent ?? '', colour: getComputedStyle(t).color })),
      strip: { ...box(list), scrollW: list.scrollWidth, clientW: list.clientWidth, overflowX: getComputedStyle(list).overflowX },
      card: box(document.querySelector('.terrain-sheet__card')!),
      head: box(document.querySelector('.bagitems__chips')!),
      close: box(document.querySelector('.terrain-sheet__head .modal-close')!),
      rows: modal.querySelectorAll('li[data-actions-row]').length,
      maskEnd,
      maskNone,
    }
  })
  await ctx.close()
  return out
}

/** Where each tab of the strip stands with each tab chosen in turn. */
async function stripPlaces(width: number): Promise<Array<{ chosen: string; places: string }>> {
  const ctx = await browser!.newContext({ viewport: { width, height: 400 } })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => r.abort())
  const out: Array<{ chosen: string; places: string }> = []
  for (const [id, html] of stripMarkup) {
    await tab.setContent(page(`<div class="terrain-sheet"><div class="terrain-sheet__card terrain-sheet__card--bag"><div class="terrain-sheet__body"><div class="bagitems"><div class="bagitems__kind items-modal items-modal--loot">${html}</div></div></div></div></div>`))
    out.push({ chosen: id, places: await tab.evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((t) => { const r = t.getBoundingClientRect(); return `${r.left},${r.top},${r.width},${r.height}` }).join(' ')) })
  }
  await ctx.close()
  return out
}

it('ALL is the very list v2 drew before the tabs, row for row', () => {
  const before = listIn(V2_MARKUP)
  expect((before.match(/data-actions-row=/g) ?? []).length).toBe(11)
  // The things the bag adds to a row: it is a button for the keyboard (role, pressed when picked, tabindex), so
  // Enter or Space picks it; and a message's picture is the world's sealed letter, one picture for every message, where
  // v2 drew its lucide icon (hud/MessageThumb.tsx; owner, 2026-12-05 evening). Both pictures read as one here.
  const picture = (html: string): string => html
    .replace(/<span class="chamfer itemthumb messagethumb"/g, '<span class="chamfer itemthumb"')
    .replace(/<img class="messagethumb__pic"[^>]*\/?>/g, 'MESSAGE PICTURE')
    .replace(/<svg [^>]*itemthumb__icon--message"[^>]*>[\s\S]*?<\/svg>/g, 'MESSAGE PICTURE')
  expect(picture(listIn(mixMarkup).replace(/ role="button" aria-pressed="(true|false)" tabindex="0"/g, ''))).toBe(picture(before))
})

describe.skipIf(!HAVE_CHROMIUM)('OTHER LOOT\'s tabs in a real browser', () => {
  const cases: Array<[string, number, number, boolean, boolean]> = [
    ['320x700 phone', 320, 700, true, true],
    ['360x800 phone', 360, 800, true, true],
    ['412x915 phone', 412, 915, true, false],
    ['1280x800 desktop', 1280, 800, false, false],
  ]
  for (const [name, w, h, touch, narrow] of cases) {
    it(`${name}: tabs 32px on one line, inside the card under its title and ✕, readable${narrow ? ', scrolling sideways with a faded edge' : ''}`, async () => {
      const m = await measure(w, h, touch)
      // ALL, then the seven kinds held.
      expect(m.tabs.map((t) => t.words)).toEqual(['ALL 10', 'CHESTS 1', 'MESSAGES 2', 'SOUNDS 1', 'SHARDS 3', 'SEEDS 1', 'DNA 1', 'BLUEPRINTS 1'])
      expect(m.rows).toBe(10)
      for (const t of m.tabs) {
        // Buttons acting as tabs, SHARDS' MINE and FEED's 32px (hud/ui/ChipTabs.tsx), each as wide as its words.
        expect(t.b - t.t, `${t.words} tall`).toBeCloseTo(32, 1)
        expect(Math.abs(t.t - m.tabs[0].t), `${t.words} on the first tab's line`).toBeLessThanOrEqual(0.5)
      }
      // White words on every tab but the chosen one, which is in the bag's mint.
      expect(m.tabs[0].colour, 'ALL, chosen').toBe('rgb(124, 255, 196)')
      for (const t of m.tabs.slice(1)) expect(t.colour, `${t.words} white`).toBe('rgb(255, 255, 255)')
      // The strip: one row, inside the card and the screen, under the bag's title line and ITEMS' chips.
      expect(m.strip.b - m.strip.t).toBeLessThan(60)
      expect(m.strip.l).toBeGreaterThanOrEqual(m.card.l)
      expect(m.strip.r).toBeLessThanOrEqual(m.card.r + 0.5)
      expect(m.card.l).toBeGreaterThanOrEqual(0)
      expect(m.card.r).toBeLessThanOrEqual(w)
      expect(m.strip.t).toBeGreaterThanOrEqual(Math.max(m.head.b, m.close.b) - 0.5)
      expect(m.strip.overflowX).toBe('auto')
      if (narrow) expect(m.strip.scrollW, 'more tabs than the strip shows').toBeGreaterThan(m.strip.clientW)
      // The edge with more fades out; with nothing past either edge, no fade.
      expect(m.maskEnd).toContain('linear-gradient')
      expect(m.maskNone).toBe('none')
    }, 30_000)

    it(`${name}: the tabs stand where they stood whichever is chosen`, async () => {
      const seen = await stripPlaces(w)
      expect(seen.length).toBe(8)
      for (const s of seen) expect(s.places, `with ${s.chosen} chosen`).toBe(seen[0].places)
    }, 30_000)
  }
})
