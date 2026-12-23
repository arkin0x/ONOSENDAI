/**
 * bagItemsLayout.test.tsx - the BAG with its five tabs, MINING, BLUEPRINTS, SHARDS, ITEMS and MAKE (owner, 2026-12-05:
 * "I want the Bag modal to replace the BUILD overlay ... we need a unified 1 interface"; unified BAG plan, PR 5),
 * measured in a real browser with the app's own stylesheet at 360x800 and 412x915 phones, an 844x390 phone on its side
 * and a 1280x800 desktop:
 *
 * - the five worded tabs stand on one line, each word whole, and CREW and ADVANCED are icons on the title line beside
 *   the ✕, inside the card;
 * - the card is on the screen, above the hotbar, and stands exactly where it stood whichever tab is shown (no jump);
 * - the line over the list (terrain/BagPick.tsx) is one height with nothing picked and with EQUIP and PLACE live in
 *   it, both buttons whole and inside the card; MINING has none (a tap there equips); SHARDS has NEW at its left and
 *   PLACE, no EQUIP (a tap on a tile equips it, as on MINING), both standing still whether a tile is picked or not;
 * - no row or tile runs past the card's sides; the words are white or the bag's mint.
 *
 * Nothing is fetched: the page is set from a string. With BAG_ITEMS_SHOTS=1 each tab is also saved as a picture for
 * the owner (onosendai/bag-items/shots/after-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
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
import { useBagOpen, type FillTab, type PlaceTab } from '../bagOpen'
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
import { emptyInventory } from '../../lib/terrain/terrainDb'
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
if (!HAVE_CHROMIUM) console.warn('bagItemsLayout: Playwright Chromium is not installed here; the bag layout test is skipped')
const SHOTS = process.env.BAG_ITEMS_SHOTS === '1' ? process.env.BAG_ITEMS_SHOTS_DIR ?? '/data/Sync/agents/claude/onosendai/bag-items/shots' : null

const page = (m: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head>`
  + `<body><div class="app app--bag">${m}</div></body></html>`

const SHARD_NAMES = ['Lantern', 'Silver Key', 'Basilica Arch, west wing', 'Torch', 'Pillar', 'Gate', 'Crystal', 'Bench']
const COLOURS = ['#7cffc4', '#ffd27d', '#8fe9ff', '#ff8fb1', '#c9a6ff', '#ffffff']
const piece = (name: string): string => JSON.stringify({ v: 2, name, unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] })
const picture = (c: string): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><path d="M40 12 66 40 40 68 14 40Z" fill="${c}" fill-opacity=".85"/><path d="M40 12 40 68" stroke="#02121a" stroke-width="2"/></svg>`)}`

const SIZES: Array<[string, number, number, boolean]> = [
  ['360x800-touch', 360, 800, true], ['412x915-touch', 412, 915, true], ['844x390-touch', 844, 390, true], ['740x360-touch', 740, 360, true], ['1280x800-mouse', 1280, 800, false],
]
/** Phones on their side: the whole body scrolls, and at least two rows show at once on every tab. */
const SHORT = new Set(['844x390-touch', '740x360-touch'])
/** The line's buttons on a tab: SHARDS' NEW and PLACE (a tap on a tile equips it), else EQUIP and PLACE. */
const LINE = (t: 'shards' | 'items' | 'blueprints'): string[] => (t === 'shards' ? ['NEW', 'PLACE'] : ['EQUIP', 'PLACE'])

const TABS: PlaceTab[] = ['resources', 'blueprints', 'shards', 'items', 'make']

let browser: Browser | null = null
/** The bag on each tab, nothing picked; and ITEMS and BLUEPRINTS with a row picked (PLACE and EQUIP n in the line). */
const plain: Partial<Record<PlaceTab, string>> = {}
const picked: Partial<Record<FillTab, string>> = {}
/** ITEMS on OTHER LOOT (its kinds over its rows; ITEMS opens on KEY ITEMS). */
let lootPlain = ''
/** ITEMS with found loot picked: it cannot be placed, and the line says why. */
let refusedPick = ''

type Box = [number, number, number, number]
type Measure = {
  card: Box
  tabs: Array<{ word: string; top: number; fits: boolean; l: number; r: number }>
  icons: Array<{ word: string; box: Box }>
  close: Box | null
  head: Box | null
  line: { h: number; box: Box; buttons: Array<{ word: string; box: Box; whole: boolean; live: boolean }> } | null
  wide: string[]
  dim: string[]
  slotsTop: number
}

/**
 * Rows of the list shown (grouped by their top), as far as each is seen in what scrolls below the bag's line (which
 * stays at the top of it), with the first row scrolled to just under the line.
 */
async function rowsShown(html: string, w: number, h: number, touch: boolean): Promise<{ seen: number[]; lineShown: boolean }> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html))
  const out = await tab.evaluate(() => {
    const body = document.querySelector('.terrain-sheet__body') as HTMLElement
    const scroller = getComputedStyle(body).overflowY === 'auto' ? body : (body.querySelector('.bagshards__scroll, .items-modal__scroll') as HTMLElement)
    const line = document.querySelector('.bagpick') as HTMLElement | null
    const rows = [...body.querySelectorAll('.terrain-kind, .bagshard, li[data-actions-row]')] as HTMLElement[]
    const first = rows[0]!
    // Where the rows show from: under the line where it sticks, at the top of the body that scrolls (it stands under
    // the tab's own sub-tabs, which scroll away under it); else the top of the list's own scroller.
    const under = (): number => Math.max(scroller.getBoundingClientRect().top, scroller === body && line ? body.getBoundingClientRect().top + line.getBoundingClientRect().height : -Infinity)
    scroller.scrollTop += first.getBoundingClientRect().top - under()
    const top = under()
    const bottom = scroller.getBoundingClientRect().bottom
    const byTop = new Map<number, DOMRect>()
    for (const r of rows) { const b = r.getBoundingClientRect(); const k = Math.round(b.top); if (!byTop.has(k)) byTop.set(k, b) }
    const seen = [...byTop.values()].map((b) => Math.max(0, Math.min(b.bottom, bottom) - Math.max(b.top, top)) / b.height)
    // MINING has no line (a tap equips): nothing to hide there.
    const l = line?.getBoundingClientRect()
    const lineShown = !line || !l ? true : document.elementFromPoint(l.right - 4, l.top + l.height / 2)?.closest('.bagpick') === line
    return { seen, lineShown }
  })
  await ctx.close()
  return out
}

/** With the list scrolled to its end, whether each of the line's buttons is on screen and takes a tap at its middle. */
async function buttonsAfterScroll(html: string, w: number, h: number, touch: boolean, shot: string | null): Promise<Array<{ word: string; reachable: boolean }>> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html))
  await tab.evaluate(() => {
    const body = document.querySelector('.terrain-sheet__body') as HTMLElement
    for (const el of [body, ...body.querySelectorAll<HTMLElement>('.bagshards__scroll, .items-modal__scroll')]) el.scrollTop = el.scrollHeight
  })
  if (shot) await tab.screenshot({ path: shot })
  const out = await tab.evaluate(() => [...document.querySelectorAll('.bagpick button')].map((b) => {
    const r = b.getBoundingClientRect()
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)
    return { word: (b.textContent ?? '').trim(), reachable: r.top >= 0 && r.bottom <= window.innerHeight && (hit === b || b.contains(hit)) }
  }))
  await ctx.close()
  return out
}

async function open(html: string, w: number, h: number, touch: boolean, shot: string | null): Promise<Measure> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html))
  const out = await tab.evaluate(() => {
    const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
    const cardEl = document.querySelector('.terrain-sheet__card')!
    const card = box(cardEl)
    const tabs = [...document.querySelectorAll('.terrain-sheet__tab')].map((e) => {
      const r = e.getBoundingClientRect()
      // Its word, the printed key (MAKE's B) left out.
      const word = [...e.childNodes].filter((n) => !(n instanceof Element && n.classList.contains('terrain-key'))).map((n) => n.textContent).join('')
      return { word, top: Math.round(r.top), fits: (e as HTMLElement).scrollWidth <= (e as HTMLElement).clientWidth, l: r.left, r: r.right }
    })
    const icons = [...document.querySelectorAll('.terrain-sheet__icontab')].map((e) => ({ word: e.textContent ?? '', box: box(e) }))
    const closeEl = document.querySelector('.terrain-sheet__card .modal-close')
    const headEl = document.querySelector('.terrain-sheet__head')
    const lineEl = document.querySelector('.bagpick')
    const buttons = [...(lineEl?.querySelectorAll('button') ?? [])].map((b) => ({ word: (b.textContent ?? '').trim(), box: box(b), whole: (b as HTMLElement).scrollWidth <= (b as HTMLElement).clientWidth + 0.5, live: !(b as HTMLButtonElement).disabled }))
    // A row, a tile or a line in the body whose box runs past the card's sides.
    const wide = [...document.querySelectorAll('.terrain-sheet__body li, .terrain-sheet__body .terrain-kind, .bagitems__chip, .items-modal__kinds')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < card[0] - 0.5 || r.right > card[2] + 0.5) })
      .map((e) => String(e.className).split(' ')[0])
    // Words in the bag's frame that are neither white nor the bag's mint (nor the dimmed tab words): dim grey copy.
    const ok = new Set(['rgb(255, 255, 255)', 'rgb(124, 255, 196)', 'rgb(230, 251, 255)'])
    const dim = [...document.querySelectorAll('.terrain-sheet__sub, .bagpick__name, .bagpick__words, .bagpick__why, .bagitems__chip, .terrain-sheet__head h2, .item__name')]
      .filter((e) => (e.textContent ?? '').trim() !== '' && !ok.has(getComputedStyle(e).color)).map((e) => `${String(e.className).split(' ')[0]}: ${getComputedStyle(e).color}`)
    const slotsTop = Math.min(...[...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((e) => e.getBoundingClientRect().top))
    return { card, tabs, icons, close: closeEl ? box(closeEl) : null, head: headEl ? box(headEl) : null, line: lineEl ? { h: lineEl.getBoundingClientRect().height, box: box(lineEl), buttons } : null, wide, dim, slotsTop }
  })
  if (shot) await tab.screenshot({ path: shot })
  await ctx.close()
  return out
}

/** A signed blueprint record: one block of two shown, the prize as a silhouette. */
function blueprint(title: string, signer: Uint8Array, me: string, at: number, source: 'made' | 'found'): BlueprintCard {
  const arr: Arrangement = { size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }
  const sheet: Sheet = { ...sheetShape(arr, (i) => i === 1), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  const rec = finalizeEvent(recordTemplate({ lookup: at.toString(16).padStart(64, '0'), sheet, sealed: 'AAAA', title, createdAt: SEEN_SINCE }), signer) as NostrEvent
  return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source, at, ...(source === 'made' ? { secret: makerSecret(arr, new Uint8Array(32)) } : {}) }
}

beforeAll(async () => {
  const sk = generateSecretKey()
  const me = getPublicKey(sk)
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me }, live: false })
  // SHARDS: the workshop, with their pictures.
  const shards: ShardModel[] = SHARD_NAMES.map((n, i) => ({ ...fromPayload(JSON.parse(piece(n)), `s${i}`)!, updatedAt: 100 - i }))
  useWorkshop.setState({ shards })
  useThumbs.setState({ urls: Object.fromEntries(shards.map((s, i) => [thumbKeyOf(s), picture(COLOURS[i % COLOURS.length])])) })
  // ITEMS: loot taken from chests, and two key items you forged.
  const at = { x: 1n, y: 2n, z: 3n }
  const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
  const taken = (type: HiddenType, name: string, when: number): HeldItem => {
    const ev = finalizeEvent(messageInnerTemplate(`${name} text`, at, 0, when), generateSecretKey()) as NostrEvent
    return { rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type, name, event: ev, author: ev.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Abandoned Crate' }, at: when, ...(type === 'message' ? { text: `${name} text` } : {}) }
  }
  const loot = [
    taken('message', 'deliver to the skyway court', 100), taken('shard', 'basilica-prop-candle-stand', 99), taken('audio', 'Night Drive', 96),
    taken('seed', 'Moss seed', 95), taken('dna', 'Fern DNA', 94), taken('chest', 'Little chest', 93), taken('shard', 'Trampoline', 91),
  ]
  const forged = ['Silver Key', 'Gold Key'].map((n, i) => {
    const lock = forgeKey(n)
    return heldFromForged(me, finalizeEvent(keyInnerTemplate(lock, at, 0, 80 - i), sk) as NostrEvent, lock, place, 80 - i)
  })
  useInventory.setState({ owner: me, items: Object.fromEntries([...loot, ...forged].map((it) => [it.id, it])), storage: 'indexeddb' })
  // BLUEPRINTS: two you made.
  const cards = [blueprint('Sky Shrine', sk, me, SEEN_SINCE + 5, 'made'), blueprint('Low Gate', sk, me, SEEN_SINCE + 4, 'made')]
  useBlueprints.setState({ owner: me, cards, toys: [], fresh: new Set() })
  // A field whose saved hotbar is read, so EQUIP is live (as bagShards.test.tsx has it); the hotbar: blocks in 1 to 3,
  // Lantern in 4, the bag on slot 5.
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: me, plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  useTerrain.setState({ sheet: true, inventory: { ...emptyInventory(), counts: { 1: 12, 2: 30, 5: 4, 9: 7 }, hotbar: [1, 2, 5, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, null, null, null, null, null], slot: 4 } })
  const main = (): string => `<div class="terrainview is-bag">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}${renderToString(createElement(InventorySheet))}</div>`
  for (const t of TABS) {
    useBagOpen.setState({ tab: t, forSlot: false, pick: null, itemsChip: 'keys', blueprintsList: null })
    plain[t] = main()
  }
  useBagOpen.setState({ tab: 'items', itemsChip: 'loot', pick: null })
  lootPlain = main()
  // Picks as a tap makes them (terrain/bagPlace.ts itemEntry): a key you forged can be placed; loot you found cannot.
  const yours = itemEntry(forged[0]!, me)
  useBagOpen.setState({ tab: 'items', itemsChip: 'keys', pick: { tab: 'items', key: forged[0]!.id, name: forged[0]!.name, entry: yours.entry, why: yours.why } })
  picked.items = main()
  const found = itemEntry(loot[1]!, me)
  useBagOpen.setState({ tab: 'items', itemsChip: 'loot', pick: { tab: 'items', key: loot[1]!.id, name: loot[1]!.name, entry: found.entry, why: found.why } })
  refusedPick = main()
  useBagOpen.setState({ tab: 'blueprints', pick: { tab: 'blueprints', key: cards[0]!.rowKey, name: 'Sky Shrine', entry: { kind: 'blueprint', id: cards[0]!.rowKey, name: 'Sky Shrine' } } })
  picked.blueprints = main()
  useBagOpen.setState({ tab: 'shards', pick: { tab: 'shards', key: 's2', name: SHARD_NAMES[2]!, entry: { kind: 'shard', id: 's2', name: SHARD_NAMES[2]! } } })
  picked.shards = main()
  useBagOpen.setState({ tab: 'resources', pick: null })
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { setTerrainSession(null); await browser?.close() })

describe.skipIf(!HAVE_CHROMIUM)('the BAG with its five tabs in a real browser', () => {
  for (const [w, h] of [[390, 844], [320, 640]] as const) {
    it(`${w}x${h}: a picked row's words and buttons, a blueprint's, a key item's and found loot's, stand as far off its right edge as its picture off its left`, async () => {
      for (const [what, html] of [['blueprint', picked.blueprints!], ['key item', picked.items!], ['loot', refusedPick]] as const) {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent(page(html))
        const seen = await tab.evaluate(() => {
          const row = document.querySelector('.held__row.is-picked')!, R = row.getBoundingClientRect(), words = document.createRange()
          const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT), ends: number[] = []
          while (walk.nextNode()) {
            // A name too long for its line is cut by its own box: counted to there.
            const own = walk.currentNode.parentElement!, cut = getComputedStyle(own).overflowX === 'hidden' ? own.getBoundingClientRect().right : Infinity
            words.selectNodeContents(walk.currentNode)
            for (const b of words.getClientRects()) if (b.width) ends.push(R.right - Math.min(b.right, cut))
          }
          const buttons = [...row.querySelectorAll('button')].map((b) => R.right - b.getBoundingClientRect().right)
          return { left: row.querySelector('.chamfer')!.getBoundingClientRect().left - R.left, words: Math.min(...ends), buttons: Math.min(...buttons) }
        })
        await ctx.close()
        expect(seen.left, `${what}: left`).toBeCloseTo(8, 0)
        expect(seen.words, `${what}: words`).toBeGreaterThanOrEqual(7.5)
        expect(seen.buttons, `${what}: buttons`).toBeCloseTo(8, 0)
      }
    }, 60_000)
  }

  for (const [name, w, h, touch] of SIZES) {
    it(`${name}: five worded tabs on one line, each word whole; CREW and ADVANCED icons beside the ✕; the card still across tabs, above the hotbar`, async () => {
      const seen: Measure[] = []
      for (const t of TABS) seen.push(await open(plain[t]!, w, h, touch, SHOTS && `${SHOTS}/after-${t}-${name}.png`))
      const first = seen[0]!
      for (const [i, m] of seen.entries()) {
        const t = TABS[i]
        expect(m.tabs.map((x) => x.word), t).toEqual(['MINING', 'BLUEPRINTS', 'SHARDS', 'ITEMS', 'MAKE'])
        expect(m.tabs.filter((x) => !x.fits).map((x) => x.word), `${t}: words cut`).toEqual([])
        expect(new Set(m.tabs.map((x) => x.top)).size, `${t}: one line`).toBe(1)
        for (const x of m.tabs) {
          expect(x.l, `${x.word} inside the card`).toBeGreaterThanOrEqual(m.card[0] - 0.5)
          expect(x.r, `${x.word} inside the card`).toBeLessThanOrEqual(m.card[2] + 0.5)
        }
        // CODEX, BADGES, CREW and ADVANCED on the title line, inside the card, left of the ✕ and as tall as the line allows.
        expect(m.icons.map((x) => x.word)).toEqual(['CODEX', 'BADGES', 'CREW', 'ADVANCED'])
        expect(m.close).not.toBeNull()
        for (const x of m.icons) {
          expect(x.box[2], `${x.word} left of the ✕`).toBeLessThanOrEqual(m.close![0])
          // On the ✕'s line: their middles level.
          expect(Math.abs((x.box[1] + x.box[3]) / 2 - (m.close![1] + m.close![3]) / 2), `${x.word} level with the ✕`).toBeLessThanOrEqual(1)
          expect(x.box[2]).toBeLessThanOrEqual(m.card[2])
        }
        // On the screen, above the hotbar, and exactly where MINING had it.
        expect(m.card[0]).toBeGreaterThanOrEqual(0)
        expect(m.card[1]).toBeGreaterThanOrEqual(0)
        expect(m.card[2]).toBeLessThanOrEqual(w)
        expect(m.card[3]).toBeLessThanOrEqual(Math.min(h, m.slotsTop))
        expect(m.card, `${t}: the card does not move or resize`).toEqual(first.card)
        // The line over the list, one height on every tab that has one (MINING has none).
        if (t === 'resources') expect(m.line, `${t}: no line`).toBeNull()
        else expect(m.line?.h, `${t}: the line's height`).toBe(seen[2]!.line?.h)
        expect(m.wide, `${t}: nothing past the card's sides`).toEqual([])
        expect(m.dim, `${t}: grey words ${JSON.stringify(m.dim)}`).toEqual([])
      }
    }, 60_000)

    it(`${name}: found loot picked: no words, EQUIP and PLACE off with why in their tooltip, the line no taller`, async () => {
      const base = await open(plain.items!, w, h, touch, null)
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
      const tab = await ctx.newPage()
      await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
      await tab.setContent(page(refusedPick))
      if (SHOTS) await tab.screenshot({ path: `${SHOTS}/after-items-cannot-${name}.png` })
      const line = await tab.evaluate(() => {
        const l = document.querySelector('.bagpick') as HTMLElement
        const words = [...l.querySelectorAll('.bagpick__words, .bagpick__name, .bagpick__why')].map((e) => e.textContent)
        const buttons = [...l.querySelectorAll('button')].map((b) => ({ word: (b.textContent ?? '').trim(), off: (b as HTMLButtonElement).disabled, title: b.getAttribute('title') }))
        return { h: l.getBoundingClientRect().height, words, buttons, lineCut: l.scrollHeight > l.clientHeight + 0.5 }
      })
      await ctx.close()
      expect(line.words).toEqual([])
      expect(line.buttons).toEqual([{ word: 'EQUIP', off: true, title: "You didn't make this." }, { word: 'PLACE', off: true, title: "You didn't make this." }])
      expect(line.lineCut).toBe(false)
      expect(line.h).toBe(base.line!.h)
    }, 60_000)

    if (SHORT.has(name)) {
      it(`${name}: the whole body scrolls under the tabs, and at least two rows show at once on every tab`, async () => {
        const lists: Array<[string, string]> = [['resources', plain.resources!], ['shards', plain.shards!], ['items', plain.items!], ['items, OTHER LOOT', lootPlain], ['blueprints', plain.blueprints!]]
        for (const [what, html] of lists) {
          const r = await rowsShown(html, w, h, touch)
          expect(r.lineShown, `${what}: the line on screen`).toBe(true)
          // MINING holds one row of tiles here: then that row is seen whole.
          expect(r.seen.filter((f) => f >= 0.9).length, `${what}: rows seen ${JSON.stringify(r.seen.map((f) => Math.round(f * 100) / 100))}`).toBeGreaterThanOrEqual(Math.min(2, r.seen.length))
        }
      }, 60_000)

      it(`${name}: scrolled down to a row and picked, PLACE and EQUIP are still on screen and take a tap`, async () => {
        for (const t of ['shards', 'items', 'blueprints'] as const) {
          const b = await buttonsAfterScroll(picked[t]!, w, h, touch, SHOTS && `${SHOTS}/after-${t}-picked-scrolled-${name}.png`)
          expect(b.map((x) => x.word), t).toEqual(LINE(t))
          expect(b.filter((x) => !x.reachable).map((x) => x.word), `${t}: out of reach`).toEqual([])
        }
      }, 60_000)
    }

    it(`${name}: something picked: EQUIP (SHARDS: NEW) then PLACE, live, whole and inside the card, the line no taller`, async () => {
      const base = await open(plain.items!, w, h, touch, null)
      for (const t of ['shards', 'items', 'blueprints'] as const) {
        const m = await open(picked[t]!, w, h, touch, SHOTS && `${SHOTS}/after-${t}-picked-${name}.png`)
        expect(m.line!.buttons.map((b) => b.word), t).toEqual(LINE(t))
        // SHARDS: NEW and PLACE where they stood with nothing picked (no jump).
        if (t === 'shards') {
          const none = await open(plain.shards!, w, h, touch, null)
          expect(none.line!.buttons.map((b) => b.word)).toEqual(LINE(t))
          expect(m.line!.buttons.map((b) => b.box), 'NEW and PLACE stand still').toEqual(none.line!.buttons.map((b) => b.box))
        }
        for (const b of m.line!.buttons) {
          expect(b.whole, `${t}: ${b.word} whole`).toBe(true)
          expect(b.live, `${t}: ${b.word} can be pressed`).toBe(true)
          expect(b.box[0]).toBeGreaterThanOrEqual(m.card[0])
          expect(b.box[2], `${t}: ${b.word} inside the card`).toBeLessThanOrEqual(m.card[2] + 0.5)
          expect(b.box[1]).toBeGreaterThanOrEqual(m.line!.box[1] - 0.5)
          expect(b.box[3]).toBeLessThanOrEqual(m.line!.box[3] + 0.5)
        }
        expect(m.line!.h, `${t}: the line keeps its height`).toBe(base.line!.h)
        expect(m.card).toEqual(base.card)
        expect(m.dim).toEqual([])
      }
    }, 60_000)
  }
})
