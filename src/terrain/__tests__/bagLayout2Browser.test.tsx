/**
 * bagLayout2Browser.test.tsx - the owner's second round on the BAG's layout (2026-12-05 evening) measured in a real
 * browser: the bag as the app draws it (server markup, the app's own stylesheet), in headless Chromium at 360x800,
 * 412x915, 844x390, 740x360 and 1280x800, on every tab and sub-tab: MINING (TOOLS over BLOCKS, both tools on the
 * hotbar), BLUEPRINTS, SHARDS, ITEMS on KEY ITEMS and on OTHER LOOT, MAKE.
 *
 * - No row of tabs wraps: the bag's own five, ITEMS' KEY ITEMS / OTHER LOOT, and every sub-tab strip.
 * - Every button under the bag's tabs (hud/ui/ChipTabs.tsx: SHARDS' MINE / FEED, ITEMS' KEY ITEMS / OTHER LOOT, KEY
 *   ITEMS' MINE / FEED, OTHER LOOT's kinds, BLUEPRINTS' lists) is SHARDS' 32px with 11px words, as wide as its words and
 *   its padding, no wider, and its words are whole.
 * - A row's picture in ITEMS and BLUEPRINTS stands 8px in from the row's left line.
 * - The card stands exactly where it stood, the same size, whichever tab or sub-tab is shown.
 * - The slot outline (terrain/SlotPulse.tsx) is drawn round its slot, its shape grown at its start, closing in.
 *
 * The after shots go to /data/Sync/agents/claude/onosendai/bag-layout-2/shots/ with BAG_LAYOUT2_SHOTS=1.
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
import { fromPayload, type ShardModel } from 'sno-core/shards'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), queryChecked: vi.fn(async () => ({ events: [], trouble: null })), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
// A blueprint's canvas model, drawn here as the smoke tile it shows at a glance.
vi.mock('../../hud/blueprint/BlueprintModel', async () => {
  const { createElement: h } = await import('react')
  return { BlueprintModel: ({ size }: { size?: number }) => h('span', { style: { display: 'block', width: size ?? 80, height: size ?? 80, background: 'radial-gradient(circle at 40% 35%, #8fe9ff, #0b3442 70%)' } }) }
})
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { HotbarSlots } from '../Hotbar'
import { InventorySheet } from '../TerrainView'
import { TerrainDock } from '../TerrainDock'
import { useBagOpen } from '../bagOpen'
import { BagPick } from '../BagPick'
import { itemEntry } from '../bagPlace'
// Imported for what they lend the bag: its ITEMS and BLUEPRINTS tabs (terrain/bagPanels.ts).
import '../../hud/InventoryPanel'
import '../../hud/blueprint/BlueprintsModal'
import '../../hud/BagMake'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useThumbs } from '../../store/useThumbs'
import { useInventory } from '../../store/useInventory'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { thumbKeyOf } from '../../lib/thumbKey'
import { COMPILER_ID, QUARRY_ID, emptyInventory } from '../../lib/terrain/terrainDb'
import { forgeKey } from '../../lib/chests'
import { keyInnerTemplate, messageInnerTemplate, type HiddenType } from '../../lib/hidden'
import { heldFromForged, type HeldItem } from '../../lib/inventory'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import { SEEN_SINCE } from '../../lib/itemsSeen'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('bagLayout2Browser: Playwright Chromium is not installed here; the bag layout test is skipped')
/** The app's own pictures (src/assets: the Quarry Charges, the message), put in the page as data, since nothing is fetched. */
const ASSETS = fileURLToPath(new URL('../../assets/', import.meta.url))
const withPictures = (m: string): string => m.replace(/src="[^"]*\/assets\/([\w-]+\.png)"/g, (_all, f: string) => `src="data:image/png;base64,${readFileSync(ASSETS + f).toString('base64')}"`)
const page = (raw: string): string => { const m = withPictures(raw); return '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head>`
  + `<body><div class="app app--bag">${m}</div></body></html>` }

const SHARD_NAMES = ['Lantern', 'Silver Key', 'Basilica Arch, west wing', 'Torch', 'Pillar', 'Gate', 'Crystal', 'Bench']
const COLOURS = ['#7cffc4', '#ffd27d', '#8fe9ff', '#ff8fb1', '#c9a6ff', '#ffffff']
const piece = (name: string): string => JSON.stringify({ v: 2, name, unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] })
const picture = (c: string): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M40 12 66 40 40 68 14 40Z" fill="${c}" fill-opacity=".85"/><path d="M40 12 40 68" stroke="#02121a" stroke-width="2"/></svg>`)}`

/** A signed blueprint record: one block of two shown, the prize as a silhouette. */
function blueprint(title: string, signer: Uint8Array, me: string, at: number, source: 'made' | 'found'): BlueprintCard {
  const arr: Arrangement = { size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }
  const sheet: Sheet = { ...sheetShape(arr, (i) => i === 1), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  const rec = finalizeEvent(recordTemplate({ lookup: at.toString(16).padStart(64, '0'), sheet, sealed: 'AAAA', title, createdAt: SEEN_SINCE }), signer) as NostrEvent
  return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source, at, ...(source === 'made' ? { secret: makerSecret(arr, new Uint8Array(32)) } : {}) }
}

const SHOTS = process.env.BAG_LAYOUT2_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/bag-layout-2/shots' : null

const SIZES: Array<[string, number, number, boolean]> = [
  ['320x568-touch', 320, 568, true], ['360x800-touch', 360, 800, true], ['412x915-touch', 412, 915, true], ['844x390-touch', 844, 390, true], ['740x360-touch', 740, 360, true], ['1280x800-mouse', 1280, 800, false],
]

let browser: Browser | null = null
/** Views measured only for where their list starts (not shot, not in the card's sweep). */
const feedTops: Record<string, string> = {}
/** The bag in each view: its tabs, with ITEMS on each of its two chips and BLUEPRINTS on HELD too. */
const views: Record<string, string> = {}

type Box = [number, number, number, number]
type Measure = {
  card: Box
  /** Each row of tabs: its name and whether all its tabs stand on one line. */
  rows: Array<{ row: string; tops: number[]; oneLine: boolean }>
  /** Each sub-tab: its words, its width, the width its words and padding need, whether the words are whole. */
  fit: Array<{ words: string; w: number; min: number; h: number; fs: string; ls: string; pad: string; need: number; whole: boolean; inStrip: boolean }>
  /** Each row picture: how far in from the row's left line it stands, and the row's own left padding. */
  pics: Array<{ row: string; inset: number; pad: string }>
}

async function measure(html: string, w: number, h: number, touch: boolean, shot: string | null): Promise<Measure> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html))
  const out = await tab.evaluate(() => {
    const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
    const card = box(document.querySelector('.terrain-sheet__card')!)
    const rowOf = (name: string, tabs: Element[]) => {
      const tops = [...new Set(tabs.map((t) => Math.round(t.getBoundingClientRect().top)))]
      return { row: name, tops, oneLine: tops.length === 1 }
    }
    const rows = [
      rowOf('the bag\'s tabs', [...document.querySelectorAll('.terrain-sheet__tab')]),
      ...[...document.querySelectorAll('.bagitems__chiprow')].map((r) => rowOf('ITEMS\' chips', [...r.querySelectorAll('.bagitems__chip')])),
      ...[...document.querySelectorAll('.terrain-sheet__body [role="tablist"]')].map((r) => rowOf(r.getAttribute('aria-label') ?? 'tabs', [...r.querySelectorAll('[role="tab"]')])),
    ]
    const fit = [...document.querySelectorAll('.terrain-sheet__body .chiptabs__tab')].map((t) => {
      const el = t as HTMLElement
      const cs = getComputedStyle(el)
      const range = document.createRange()
      range.selectNodeContents(el)
      const words = range.getBoundingClientRect().width
      const need = words + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)
      const strip = el.closest('.chiptabs')!.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return { words: (el.textContent ?? '').trim(), w: r.width, min: parseFloat(cs.minWidth) || 0, h: r.height, fs: cs.fontSize, ls: cs.letterSpacing, pad: cs.padding, need, whole: el.scrollWidth <= el.clientWidth + 0.5, inStrip: r.left >= strip.left - 0.5 }
    })
    const pics = [...document.querySelectorAll('.terrain-sheet__body .held__list > .held__row')].map((row) => {
      const pic = row.querySelector('.chamfer, .itemthumb')
      const inset = pic ? pic.getBoundingClientRect().left - row.getBoundingClientRect().left - parseFloat(getComputedStyle(row).borderLeftWidth) : -1
      return { row: (row.textContent ?? '').trim().slice(0, 24), inset, pad: getComputedStyle(row).paddingLeft }
    })
    return { card, rows, fit, pics }
  })
  if (shot) await tab.screenshot({ path: shot })
  await ctx.close()
  return out
}

/** Slot `i` with its outline as the animation starts and a third of the way in, for a shot; the outline's boxes. */
async function pulseShot(html: string, w: number, h: number, touch: boolean, i: number, shot: string | null): Promise<{ slot: Box; start: Box; later: Box }> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html))
  const at = async (ms: number): Promise<{ slot: Box; ring: Box }> => tab.evaluate(({ i, ms }) => {
    const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
    const slot = [...document.querySelectorAll(`[data-hotbar-slot="${i}"]`)].find((e) => e.getClientRects().length > 0)!
    const r = slot.getBoundingClientRect()
    document.querySelector('.slotpulse')?.remove()
    // As terrain/SlotPulse.tsx draws it, held at `ms` into its animation.
    const ring = Object.assign(document.createElement('span'), { className: 'slotpulse' })
    Object.assign(ring.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, animationDelay: `-${ms}ms`, animationPlayState: 'paused' })
    const line = Object.assign(document.createElement('span'), { className: 'slotpulse__line chamfered' })
    line.style.setProperty('--chamfer', getComputedStyle(slot).getPropertyValue('--chamfer').trim() || '8px')
    ring.appendChild(line)
    document.body.appendChild(ring)
    return { slot: box(slot), ring: box(ring) }
  }, { i, ms })
  const start = await at(0)
  const later = await at(130)
  if (shot) await tab.screenshot({ path: shot })
  await ctx.close()
  return { slot: start.slot, start: start.ring, later: later.ring }
}

beforeAll(async () => {
  const sk = generateSecretKey()
  const me = getPublicKey(sk)
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me }, live: false })
  const shards: ShardModel[] = SHARD_NAMES.map((n, i) => ({ ...fromPayload(JSON.parse(piece(n)), `s${i}`)!, updatedAt: 100 - i }))
  useWorkshop.setState({ shards })
  useThumbs.setState({ urls: Object.fromEntries(shards.map((s, i) => [thumbKeyOf(s), picture(COLOURS[i % COLOURS.length])])) })
  const at = { x: 1n, y: 2n, z: 3n }
  const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
  const taken = (type: HiddenType, name: string, when: number): HeldItem => {
    const ev = finalizeEvent(messageInnerTemplate(`${name} text`, at, 0, when), generateSecretKey()) as NostrEvent
    return { rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type, name, event: ev, author: ev.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Abandoned Crate' }, at: when, ...(type === 'message' ? { text: `${name} text` } : {}) }
  }
  const loot = [
    taken('message', 'deliver to the skyway court', 100), taken('shard', 'basilica-prop-candle-stand', 99), taken('audio', 'Night Drive', 96),
    taken('message', 'Pieces for a course of your own', 97), taken('seed', 'Moss seed', 95), taken('dna', 'Fern DNA', 94), taken('chest', 'Little chest', 93), taken('blueprint', 'Smash crate', 92),
  ]
  const forged = ['Silver Key', 'Gold Key'].map((n, i) => {
    const lock = forgeKey(n)
    return heldFromForged(me, finalizeEvent(keyInnerTemplate(lock, at, 0, 80 - i), sk) as NostrEvent, lock, place, 80 - i)
  })
  useInventory.setState({ owner: me, items: Object.fromEntries([...loot, ...forged].map((it) => [it.id, it])), storage: 'indexeddb' })
  // BLUEPRINTS: two you made, one you found (HELD).
  const cards = [blueprint('Sky Shrine', sk, me, SEEN_SINCE + 5, 'made'), blueprint('Low Gate', sk, me, SEEN_SINCE + 4, 'made'), blueprint('Old Arch', generateSecretKey(), me, SEEN_SINCE + 3, 'found')]
  useBlueprints.setState({ owner: me, cards, toys: [], fresh: new Set() })
  // The hotbar: the Compiler and the Quarry Charges in 1 and 2, blocks in 3 to 5, Lantern in 6, a message in 8, the bag
  // on slot 7.
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: me, plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  useTerrain.setState({ sheet: true, inventory: { ...emptyInventory(), compiler: 'made', charges: 3, counts: { 1: 12, 2: 30, 5: 4, 9: 7 }, hotbar: [COMPILER_ID, QUARRY_ID, 1, 2, 5, 0, 0, 0, 0], held: [null, null, null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, null, { kind: 'item', id: loot[0]!.id, name: loot[0]!.name }, null], slot: 6 } })
  const main = (): string => `<div class="terrainview is-bag">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}${renderToString(createElement(InventorySheet))}</div>`
  const show = (name: string, s: Partial<ReturnType<typeof useBagOpen.getState>>): void => {
    useBagOpen.setState({ forSlot: false, pick: null, itemsChip: 'keys', blueprintsList: null, ...s })
    views[name] = main()
  }
  show('mining', { tab: 'resources' })
  show('blueprints', { tab: 'blueprints' })
  show('blueprints-held', { tab: 'blueprints', blueprintsList: 'held' })
  // A player holding most of the game's blueprints counts in two digits on every button (the owner's bag, 2027-01-01:
  // MATERIALS 15; TOOLS past 10): the rows must still hold, icons and all.
  views['blueprints-two-digits'] = views.blueprints!.replace(/(class="chiptabs__count">)\d+</g, '$188<')
  show('shards', { tab: 'shards' })
  show('shards-feed', { tab: 'shards', source: 'feed' })
  show('items-keys', { tab: 'items' })
  show('items-loot', { tab: 'items', itemsChip: 'loot' })
  show('make', { tab: 'make' })
  const yours = itemEntry(forged[0]!, me)
  show('items-keys-picked', { tab: 'items', pick: { tab: 'items', key: forged[0]!.id, name: forged[0]!.name, entry: yours.entry, why: yours.why } })
  const found = itemEntry(loot[1]!, me)
  show('items-loot-cannot', { tab: 'items', itemsChip: 'loot', pick: { tab: 'items', key: loot[1]!.id, name: loot[1]!.name, entry: found.entry, why: found.why } })
  show('blueprints-picked', { tab: 'blueprints', pick: { tab: 'blueprints', key: cards[0]!.rowKey, name: 'Sky Shrine', entry: { kind: 'blueprint', id: cards[0]!.rowKey, name: 'Sky Shrine' } } })
  // KEY ITEMS on FEED: its view is the panel's own state, so its top is ITEMS' MINE with what FEED draws in place of
  // MINE's line (no line: only an empty holder for a refusal), the list under it as MINE's.
  const feedLine = renderToString(createElement(BagPick, { tab: 'items', feed: true }))
  if (!feedLine.includes('bagpick-feed') || feedLine.includes('class="terrain-sheet__sub')) throw new Error(`FEED drew a line: ${feedLine}`)
  const mineLine = /<div class="terrain-sheet__sub bagpick[^"]*" role="status">[\s\S]*?<\/div>/
  if (!mineLine.test(views['items-keys']!)) throw new Error('no line in ITEMS on KEY ITEMS')
  feedTops['items-keys-feed'] = views['items-keys']!.replace(mineLine, feedLine)
  useBagOpen.setState({ tab: 'resources', pick: null, source: 'mine' })
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { setTerrainSession(null); await browser?.close() })

describe.skipIf(!HAVE_CHROMIUM)('the BAG, round 2, in a real browser', () => {
  for (const [name, w, h, touch] of SIZES) {
    it(`${name}: no row of tabs wraps but BLUEPRINTS', sub-tabs as wide as their words, pictures 8px in, the card still on every tab and sub-tab`, async () => {
      let first: Box | null = null
      for (const [view, html] of Object.entries(views)) {
        const m = await measure(html, w, h, touch, SHOTS ? `${SHOTS}/after-${view}-${name}.png` : null)
        const t = `${name} ${view}`
        // The card: the same box on every view.
        first ??= m.card
        expect(m.card, `${t}: the card`).toEqual(first)
        // No row of tabs wraps.
        // BLUEPRINTS' seven tabs alone stand in two rows at every size (owner, 2026-12-23 two rows on a phone; VEHICLES
        // 2026-12-29 made seven, too many for one row on a desktop's card): TOOLS VEHICLES MATERIALS SHARDS, then the rest.
        for (const r of m.rows) if (r.row === 'Blueprints to show') expect(r.tops.length, `${t}: two rows`).toBe(2); else expect(r.oneLine, `${t}: ${r.row} on one line (tops ${r.tops.join(', ')})`).toBe(true)
        // Sub-tabs: their words whole, no wider than words and padding need.
        for (const f of m.fit) {
          expect(f.whole, `${t}: ${f.words} whole`).toBe(true)
          if (view.startsWith('blueprints')) {
            // BLUEPRINTS' share the card's width, a row's tabs of one width unless a tab's words need more, never
            // narrower than their words.
            expect(f.w, `${t}: ${f.words} as wide as its words`).toBeGreaterThanOrEqual(f.need - 1)
            expect([Math.round(f.h), f.fs], `${t}: ${f.words} size`).toEqual([32, w < 360 ? '10px' : '11px'])
            continue
          }
          // SHARDS' MINE and FEED are one width (.bagshards__source min-width), so no wider than that or their words.
          expect(f.w, `${t}: ${f.words} no wider than its words`).toBeLessThanOrEqual(Math.max(f.need, f.min) + 1)
          expect(f.w, `${t}: ${f.words} as wide as its words`).toBeGreaterThanOrEqual(f.need - 1)
          // One size for all of them, SHARDS' MINE and FEED's (owner, 2026-12-10).
          expect([f.h, f.fs, f.ls, f.pad], `${t}: ${f.words} size`).toEqual([m.fit[0].h, '11px', m.fit[0].ls, '0px 12px'])
          expect(f.h, `${t}: ${f.words} height`).toBeCloseTo(32, 1)
        }
        if (view.startsWith('shards')) expect(m.fit.map((f) => f.words).slice(0, 2), `${t}: MINE and FEED`).toEqual(['MINE', 'FEED'])
        if (view.startsWith('items') || view.startsWith('blueprints')) {
          expect(m.fit.length, `${t}: a row of sub-tabs`).toBeGreaterThan(0)
          // Pictures: 8px in from the row's left line.
          expect(m.pics.length, `${t}: rows with pictures`).toBeGreaterThan(0)
          for (const p of m.pics) {
            expect(p.pad, `${t}: ${p.row} padding`).toBe('8px')
            expect(p.inset, `${t}: ${p.row} picture inset`).toBeGreaterThanOrEqual(7.5)
            expect(p.inset, `${t}: ${p.row} picture inset`).toBeLessThanOrEqual(8.5)
          }
        }
        if (view === 'mining') expect(m.rows.length, `${t}: only the bag's tabs`).toBe(1)
      }
    }, 120_000)

    it(`${name}: FEED keeps no empty band (its list right under the tabs or the search), and the tabs stand still from MINE to FEED`, async () => {
      const measureTop = async (html: string, shot: string | null): Promise<{ tabs: number; above: number; first: number; band: boolean; lineGap: number; aboveGap: number }> => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent(page(html))
        const out = await tab.evaluate(() => {
          const tabs = document.querySelector('.bagshards__sources, .items-modal__views')!.getBoundingClientRect()
          // What stands right over the list: the search (SHARDS) or the tabs (ITEMS).
          const above = (document.querySelector('.bagshards__search') ?? document.querySelector('.items-modal__views'))!.getBoundingClientRect().bottom
          const list = document.querySelector('.bagshards__scroll, .items-modal__scroll')!
          const firstEl = list.firstElementChild ?? list
          const first = firstEl.getBoundingClientRect().top
          // MINE's gap from its line to the first thing in its list: the bag's usual gap over a list.
          const line = document.querySelector('.bagpick')
          // ...and from what is over the line to the line: MINE's gaps are the bag's usual gaps.
          return { tabs: tabs.top, above, first, band: !!line, lineGap: line ? first - line.getBoundingClientRect().bottom : NaN, aboveGap: line ? line.getBoundingClientRect().top - above : NaN }
        })
        if (shot) await tab.screenshot({ path: shot })
        await ctx.close()
        return out
      }
      for (const [what, mine, feed] of [['shards', views['shards']!, views['shards-feed']!], ['items-keys', views['items-keys']!, feedTops['items-keys-feed']!]] as const) {
        const a = await measureTop(mine, null)
        const b = await measureTop(feed, SHOTS && what === 'items-keys' ? `${SHOTS}/after-items-keys-feed-${name}.png` : null)
        expect(b.band, `${name} ${what}: FEED draws no line`).toBe(false)
        expect(Math.abs(a.tabs - b.tabs), `${name} ${what}: the tabs moved by ${b.tabs - a.tabs}px`).toBeLessThan(0.5)
        // The first thing on FEED sits right under what is over it: one of the gaps MINE has over and under its line, no
        // more (with a line's room kept, it was a line's height and more).
        // (The search bar keeps 10px under itself on a phone on its side: the bar's own spacing, not a band.)
        const usual = Math.max(a.lineGap, a.aboveGap, 10)
        expect(b.first - b.above, `${name} ${what}: FEED's band (MINE's gaps ${a.aboveGap}px, ${a.lineGap}px)`).toBeLessThanOrEqual(usual + 0.5)
        expect(usual).toBeLessThan(24)
        expect(b.first - b.above).toBeGreaterThanOrEqual(0)
      }
    }, 60_000)

    it(`${name}: the slot outline is drawn round its slot, larger at its start, closing in`, async () => {
      const p = await pulseShot(views['shards']!, w, h, touch, 5, SHOTS ? `${SHOTS}/after-pulse-${name}.png` : null)
      const size = (b: Box): [number, number] => [b[2] - b[0], b[3] - b[1]]
      const centre = (b: Box): [number, number] => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
      const [sw, sh] = size(p.slot)
      const [w0, h0] = size(p.start)
      const [w1] = size(p.later)
      // The slot's own shape, larger: grown the same both ways.
      expect(Math.abs(w0 / sw - h0 / sh)).toBeLessThan(0.02)
      expect(w0 / sw).toBeGreaterThan(1.5)
      expect(w1).toBeLessThan(w0)
      expect(w1).toBeGreaterThan(sw)
      // Centred on the slot.
      expect(Math.abs(centre(p.start)[0] - centre(p.slot)[0])).toBeLessThan(1)
      expect(Math.abs(centre(p.start)[1] - centre(p.slot)[1])).toBeLessThan(1)
    }, 60_000)
  }
})
