/**
 * hotbarArtLayout.test.tsx - what a hotbar slot shows for a shard, a key item, a blueprint and a sound (owner,
 * 2026-12-05: "can we make the shard image area inside the hotbar larger?", "key item in hotbar should have proper
 * preview image", "blueprint in the hotbar should have a proper image preview", "sound in hotbar should have the same
 * icon as it has in the modal row"), measured in a real browser with the app's own stylesheet in MAIN at a 412x915 and
 * a 360x800 phone and a 1280x800 desktop.
 *
 * The bar holds the Compiler in slot 1, the Quarry Charges in 2, blocks in 3, 4 and 9, and a shard, a key item, a
 * blueprint and a sound in 5 to 8. Each typed slot's picture fills the slot's art area the way a block's tile does:
 * the same box, centred as the tile is; the shard's picture is the shard drawn large in it, not a small square; the key
 * shows its own picture, the blueprint its drawn model, the sound its waveform (each as its ITEMS or BLUEPRINTS row
 * does). Every slot's number, and every count, stays on the slot, white, and on top of the picture.
 *
 * The bar is the real HotbarSlots rendered on the server with the stores filled; the blueprint's canvas is then drawn in
 * the page by the real BlueprintModel (bundled from its module, nothing fetched). With HOTBAR_ART_SHOTS=before|after
 * each size is also saved as a picture for the owner (onosendai/hotbar-art/shots/). Skipped, saying so, where
 * Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright'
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
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { HotbarSlots } from '../Hotbar'
import { TerrainDock } from '../TerrainDock'
import { InventorySheet } from '../TerrainView'
import { useBagOpen } from '../bagOpen'
import { IDLE, useBagDrag } from '../bagDrag'
import { GHOST_CLEAR_PX, GHOST_PX } from '../BagDragGhost'
import { Chamfer } from '../../hud/ui/Chamfer'
// Imported for what they lend (terrain/bagPanels.ts): the bag's tabs, and the pictures a slot borrows.
import '../../hud/InventoryPanel'
import '../../hud/blueprint/BlueprintsModal'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useThumbs } from '../../store/useThumbs'
import { useInventory } from '../../store/useInventory'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { thumbKeyOf } from '../../lib/thumbKey'
import { COMPILER_ID, QUARRY_ID, emptyInventory } from '../../lib/terrain/terrainDb'
import { forgeKey } from '../../lib/chests'
import { keyInnerTemplate, messageInnerTemplate } from '../../lib/hidden'
import { heldFromForged, type HeldItem } from '../../lib/inventory'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import { SEEN_SINCE } from '../../lib/itemsSeen'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('hotbarArtLayout: Playwright Chromium is not installed here; the hotbar art test is skipped')
const SHOT_KIND = process.env.HOTBAR_ART_SHOTS === 'before' || process.env.HOTBAR_ART_SHOTS === 'after' ? process.env.HOTBAR_ART_SHOTS : null
const SHOTS = '/data/Sync/agents/claude/onosendai/hotbar-art/shots'
const FILL_SHOT_KIND = process.env.HOTBAR_FILL_SHOTS === 'before' || process.env.HOTBAR_FILL_SHOTS === 'after' ? process.env.HOTBAR_FILL_SHOTS : null
const FILL_SHOTS = '/data/Sync/agents/claude/onosendai/screenshots-hotbaricon'

/** The blueprint in slot 7: a little gate, every block shown as its maker sees it. */
const GATE: Arrangement = { size: [3, 3, 1], cells: Uint16Array.from([12, 0, 12, 12, 0, 12, 7, 7, 7]) }

/** The page's own script: each blueprint canvas the server left blank, drawn by the real BlueprintModel. */
const ENTRY = `
import { createRoot } from 'react-dom/client'
import { BlueprintModel } from '../../hud/blueprint/BlueprintModel'
import { fullView } from '../../lib/blueprint/format'
import { fitStyle, measureFit } from '../slotFit'
const view = fullView({ size: window.__gate.size, cells: Uint16Array.from(window.__gate.cells) })
for (const cv of document.querySelectorAll('.terrain-hotbar canvas.bp-model')) {
  const size = parseFloat(cv.style.width) || cv.width
  const host = document.createElement('span')
  host.style.display = 'contents'
  cv.replaceWith(host)
  createRoot(host).render(<BlueprintModel view={view} size={size} className={String(cv.className).replace('bp-model', '').trim()} still />)
}
// A shard's picture fitted by its shape's longest side, as HeldFace does once the picture is in (terrain/slotFit.ts).
const fits = [...document.querySelectorAll('.terrain-hotbar .terrain-slot__art[data-art="shard"]')].map(async (art) => {
  const img = art.querySelector('img')
  if (!img) return
  if (!img.complete) await new Promise((r) => { img.onload = img.onerror = r })
  const fit = measureFit(img)
  if (!fit) return
  art.classList.add('is-fitted')
  for (const [k, v] of Object.entries(fitStyle(fit))) art.style.setProperty(k, String(v))
})
Promise.all(fits).then(() => { window.__drawn = true })
`

const page = (m: string, script: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#16303a,#03070c)}</style></head>`
  + `<body><div class="app">${m}</div><script>window.__gate = ${JSON.stringify({ size: GATE.size, cells: [...GATE.cells] })}</script>`
  + `<script>${script.replace(/<\/script/g, '<\\/script')}</script></body></html>`

const SIZES: Array<[string, number, number, boolean]> = [['412x915', 412, 915, true], ['360x800', 360, 800, true], ['1280x800', 1280, 800, false]]

let browser: Browser | null = null
let html = ''
/** The same bar with a seed in slot 4 in place of its blocks, so every kind of thing a slot holds is drawn. */
let htmlSeed = ''
let mining = ''
let script = ''

/** A signed blueprint record of the gate, made by you. */
function blueprint(title: string, signer: Uint8Array, me: string): BlueprintCard {
  const sheet: Sheet = { ...sheetShape(GATE, () => true), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  const rec = finalizeEvent(recordTemplate({ lookup: '7'.repeat(64), sheet, sealed: 'AAAA', title, createdAt: SEEN_SINCE }), signer) as NostrEvent
  return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'made', at: SEEN_SINCE + 1, secret: makerSecret(GATE, new Uint8Array(32)) }
}

/** Pictures drawn in the browser, as the app makes them: a shard's (160px, transparent, the shape framed with room round it, as scene/ThumbStage leaves it) and a key's own pixel art (16px). */
async function pictures(b: Browser): Promise<{ shard: string; key: string }> {
  const ctx = await b.newContext()
  try {
    const tab = await ctx.newPage()
    await tab.setContent('<!doctype html><body></body>')
    return await tab.evaluate(() => {
      const shard = document.createElement('canvas')
      shard.width = shard.height = 160
      const g = shard.getContext('2d')!
      // A lantern: a cap, a glowing body, a foot, about two thirds of the frame tall.
      g.fillStyle = '#7a5a2a'; g.fillRect(62, 30, 36, 10)
      g.fillStyle = '#ffd27d'; g.fillRect(56, 40, 48, 64)
      g.fillStyle = '#fff3c4'; g.fillRect(66, 50, 28, 44)
      g.fillStyle = '#7a5a2a'; g.fillRect(52, 104, 56, 12); g.fillRect(70, 116, 20, 14)
      const key = document.createElement('canvas')
      key.width = key.height = 16
      const k = key.getContext('2d')!
      k.fillStyle = '#e8c547'
      k.fillRect(2, 3, 6, 6); k.clearRect(4, 5, 2, 2)
      k.fillRect(8, 5, 7, 2); k.fillRect(12, 7, 2, 3); k.fillRect(9, 7, 2, 2)
      return { shard: shard.toDataURL('image/png'), key: key.toDataURL('image/png') }
    })
  } finally {
    await ctx.close()
  }
}

beforeAll(async () => {
  if (!HAVE_CHROMIUM) return
  browser = await chromium.launch()
  const pic = await pictures(browser)
  const sk = generateSecretKey()
  const me = getPublicKey(sk)
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me }, live: false })
  // The shard in slot 5, in your workshop with its picture.
  const lantern: ShardModel = { ...fromPayload({ v: 2, name: 'Lantern', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] }, 's0')!, updatedAt: 100 }
  useWorkshop.setState({ shards: [lantern] })
  useThumbs.setState({ urls: { [thumbKeyOf(lantern)]: pic.shard } })
  // The key item in slot 6, forged by you with its own picture; the sound in slot 8, yours, with its file.
  const at = { x: 1n, y: 2n, z: 3n }
  const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
  const lock = { ...forgeKey('Silver Key'), image: pic.key }
  const key = heldFromForged(me, finalizeEvent(keyInnerTemplate(lock, at, 0, 80), sk) as NostrEvent, lock, place, 80)
  const ev = finalizeEvent(messageInnerTemplate('Night Drive', at, 0, 90), sk) as NostrEvent
  const sound: HeldItem = {
    rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type: 'audio', name: 'Night Drive', event: ev, author: me, verified: true, source: 'forged', place, at: 90,
    audio: { title: 'Night Drive', about: '', url: `https://blossom.test/${'ab'.repeat(32)}`, mime: 'audio/mpeg', hash: 'ab'.repeat(32), originalHash: '', size: 0, keyHex: '00'.repeat(32), nonceHex: '00'.repeat(12) },
  } as HeldItem
  // The message in slot 9, yours: the world's sealed letter (#1156).
  const noteEv = finalizeEvent(messageInnerTemplate('Meet me at the gate', at, 0, 95), sk) as NostrEvent
  const note: HeldItem = { rowKey: `${me}/${noteEv.id}`, owner: me, id: noteEv.id, type: 'message', name: 'Meet me at the gate', text: 'Meet me at the gate', event: noteEv, author: me, verified: true, source: 'forged', place, at: 95 } as HeldItem
  useInventory.setState({ owner: me, items: { [key.id]: key, [sound.id]: sound, [note.id]: note }, storage: 'indexeddb' })
  // The blueprint in slot 7.
  const card = blueprint('Little Gate', sk, me)
  useBlueprints.setState({ owner: me, cards: [card], toys: [], fresh: new Set() })
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: me, plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  useTerrain.setState({
    active: true, loading: false, sheet: false,
    inventory: {
      ...emptyInventory(), compiler: 'made', charges: 17, counts: { 1: 4735, 5: 312, 9: 8 },
      hotbar: [COMPILER_ID, QUARRY_ID, 1, 5, 0, 0, 0, 0, 0],
      held: [null, null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, { kind: 'item', id: key.id, name: key.name }, { kind: 'blueprint', id: card.rowKey, name: 'Little Gate' }, { kind: 'item', id: sound.id, name: sound.name }, { kind: 'item', id: note.id, name: note.name }],
      slot: 2,
    },
  })
  html = `<div class="terrainview">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}</div>`
  {
    const inv = useTerrain.getState().inventory
    useTerrain.setState({ inventory: { ...inv, hotbar: inv.hotbar.map((id, i) => (i === 3 ? 0 : id)), held: (inv.held ?? []).map((e, i) => (i === 3 ? { kind: 'seed' as const, id: 'winter star', name: 'winter star' } : e)) } })
    htmlSeed = `<div class="terrainview">${renderToString(createElement(HotbarSlots))}</div>`
    useTerrain.setState({ inventory: inv })
  }
  // MINING with the Compiler off the bar (emptied by hand), and the drag's ghost towards slot 1 (#1156's TOOLS). MINING's
  // tiles are never picked up now (owner, 2026-12-25: a hold shows their card), so none is dimmed under it.
  useTerrain.setState({ sheet: true, inventory: { ...useTerrain.getState().inventory, hotbar: [0, QUARRY_ID, 1, 5, 0, 0, 0, 0, 0], slot: 2 } })
  useBagOpen.setState({ tab: 'resources', forSlot: false, pick: null })
  useBagDrag.setState({ ...IDLE, phase: 'dragging', load: { kind: 'compiler' }, moved: true, over: 0 }, true)
  const ghost = renderToString(createElement('div', { className: 'bagdrag-ghost', 'data-ghost': '' }, createElement(Chamfer, { size: GHOST_PX, children: createElement('img', { className: 'compiler-art', src: '/src/assets/compiler-head.png', alt: '' }) })))
  mining = `<div class="terrainview is-bag">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}${renderToString(createElement(InventorySheet))}${ghost}</div>`
  useBagDrag.setState(IDLE, true)
  useTerrain.setState({ sheet: false, inventory: { ...useTerrain.getState().inventory, hotbar: [COMPILER_ID, QUARRY_ID, 1, 5, 0, 0, 0, 0, 0] } })
  // The app's own pictures (the Quarry Charge's, the Compiler's head), inlined: the page fetches nothing.
  for (const f of ['quarry-charge', 'compiler-head']) {
    const uri = `data:image/png;base64,${readFileSync(fileURLToPath(new URL(`../../assets/${f}.png`, import.meta.url))).toString('base64')}`
    const re = new RegExp(`src="[^"]*${f}[^"]*\\.png"`, 'g')
    html = html.replace(re, `src="${uri}"`)
    htmlSeed = htmlSeed.replace(re, `src="${uri}"`)
    mining = mining.replace(re, `src="${uri}"`)
  }
  // The message pictures (#1156), inlined the same way.
  for (const f of ['message-picture-small.png', 'message-picture.png']) {
    const uri = `data:image/png;base64,${readFileSync(fileURLToPath(new URL(`../../assets/${f}`, import.meta.url))).toString('base64')}`
    const re = new RegExp(`src="[^"]*${f.replace('.', '\\.')}"`, 'g')
    html = html.replace(re, `src="${uri}"`)
    htmlSeed = htmlSeed.replace(re, `src="${uri}"`)
    mining = mining.replace(re, `src="${uri}"`)
  }
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: HERE, loader: 'tsx', sourcefile: 'hotbar-art.tsx' },
    bundle: true, write: false, format: 'iife', jsx: 'automatic', target: 'es2020', minify: true,
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    logLevel: 'silent',
  })
  script = out.outputFiles[0].text
  if (SHOT_KIND) mkdirSync(SHOTS, { recursive: true })
  if (FILL_SHOT_KIND) mkdirSync(FILL_SHOTS, { recursive: true })
}, 120_000)
afterAll(async () => { setTerrainSession(null); await browser?.close() })

type Box = { l: number; t: number; r: number; b: number; w: number; h: number }
type SlotSeen = {
  i: number
  slot: Box
  /** The slot's picture (its first child that is not the number, the count or VIEW's slash). */
  art: Box | null
  /** What is drawn inside it: the picture's own element (img, canvas, the waveform's bars, an icon). */
  drawn: { tag: string; box: Box; loaded: boolean; src: string; natural: number; z: string } | null
  num: { box: Box; text: string; colour: string; px: number; onTop: boolean }
  count: { box: Box; text: string; colour: string; px: number; onTop: boolean } | null
  /** A frame's line drawn round the picture inside the slot (a frame in a frame). */
  framed: boolean
}

async function measure(w: number, h: number, touch: boolean, shot: string | null): Promise<SlotSeen[]> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2 })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    await tab.setContent(page(html, script))
    await tab.waitForFunction(() => (window as unknown as { __drawn?: boolean }).__drawn === true)
    await tab.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r })))))
    await tab.waitForTimeout(100)
    if (shot) {
      const bar = await tab.locator('.terrain-hotbar').boundingBox()
      await tab.screenshot({ path: shot, clip: bar ? { x: Math.max(0, bar.x - 8), y: Math.max(0, bar.y - 8), width: Math.min(w - Math.max(0, bar.x - 8), bar.width + 16), height: bar.height + 16 } : undefined })
      await tab.screenshot({ path: shot.replace(/\.png$/, '-full.png') })
    }
    return await tab.evaluate(() => {
      const box = (e: Element): Box => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } }
      const onTop = (e: Element): boolean => {
        const r = e.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return !!hit && (hit === e || e.contains(hit))
      }
      const words = (e: Element | null) => (e && (e.textContent ?? '').trim() !== '' ? { box: box(e), text: (e.textContent ?? '').trim(), colour: getComputedStyle(e).color, px: parseFloat(getComputedStyle(e).fontSize), onTop: onTop(e) } : null)
      return [...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((s, i) => {
        const art = [...s.children].find((c) => !c.matches('.terrain-slot__num, .terrain-slot__count, .terrain-slot__slash')) ?? null
        const drawnEl = art ? (art.matches('img, canvas, svg') ? art : art.querySelector('img, canvas, .wavethumb__bars, svg')) : null
        const loaded = !drawnEl ? false
          : drawnEl instanceof HTMLImageElement ? drawnEl.complete && drawnEl.naturalWidth > 0
            : drawnEl instanceof HTMLCanvasElement ? (() => { const d = drawnEl.getContext('2d')!.getImageData(0, 0, drawnEl.width, drawnEl.height).data; for (let k = 3; k < d.length; k += 4) if (d[k] > 0) return true; return false })()
              : drawnEl.matches('.wavethumb__bars') ? drawnEl.children.length > 0 : true
        const frame = art?.matches('.chamfer') ? art : art?.querySelector('.chamfer')
        const framed = !!frame && getComputedStyle(frame, '::before').content !== 'none' && getComputedStyle(frame, '::before').backgroundColor !== 'rgba(0, 0, 0, 0)' && getComputedStyle(frame, '::before').display !== 'none'
          && getComputedStyle(frame).getPropertyValue('--border-w').trim() !== '0px'
        return {
          i,
          slot: box(s),
          art: art ? box(art) : null,
          drawn: drawnEl ? { tag: drawnEl.tagName.toLowerCase() + (drawnEl.matches('.wavethumb__bars') ? '.bars' : ''), box: box(drawnEl), loaded, src: drawnEl instanceof HTMLImageElement ? drawnEl.src.slice(0, 32) : '', natural: drawnEl instanceof HTMLImageElement ? drawnEl.naturalWidth : 0, z: getComputedStyle(drawnEl).zIndex } : null,
          num: words(s.querySelector('.terrain-slot__num'))!,
          count: words(s.querySelector('.terrain-slot__count')),
          framed,
        }
      })
    })
  } finally {
    await ctx.close()
  }
}

const WHITE = new Set(['rgb(255, 255, 255)'])
const inside = (a: Box, b: Box, slack = 0.5): boolean => a.l >= b.l - slack && a.t >= b.t - slack && a.r <= b.r + slack && a.b <= b.b + slack
const mid = (b: Box): [number, number] => [(b.l + b.r) / 2, (b.t + b.b) / 2]

describe.skipIf(!HAVE_CHROMIUM)('the hotbar\'s pictures in a real browser', () => {
  for (const [name, w, h, touch] of SIZES) {
    it(`at ${name}: a shard, a key, a blueprint and a sound fill the art area as a block's tile does; numbers and counts readable`, async () => {
      const seen = await measure(w, h, touch, SHOT_KIND && `${SHOTS}/${SHOT_KIND}-hotbar-${name}.png`)
      expect(seen).toHaveLength(9)
      const tile = seen[2]!
      expect(tile.art, 'slot 3 holds a block').not.toBeNull()
      const typed = { shard: seen[4]!, key: seen[5]!, blueprint: seen[6]!, sound: seen[7]!, message: seen[8]! }
      for (const [kind, s] of Object.entries(typed)) {
        expect(s.art, `${kind}: a picture`).not.toBeNull()
        // The art area: the block tile's box, give or take a pixel, centred where the tile is.
        expect(Math.abs(s.art!.w - tile.art!.w), `${kind}: as wide as a block's tile (${s.art!.w} vs ${tile.art!.w})`).toBeLessThanOrEqual(1)
        expect(Math.abs(s.art!.h - tile.art!.h), `${kind}: as tall as a block's tile`).toBeLessThanOrEqual(1)
        const [ax, ay] = mid(s.art!), [sx, sy] = mid(s.slot)
        const [tx, ty] = mid(tile.art!), [ux, uy] = mid(tile.slot)
        expect(Math.abs((ax - sx) - (tx - ux)), `${kind}: centred as the tile is, across`).toBeLessThanOrEqual(1)
        expect(Math.abs((ay - sy) - (ty - uy)), `${kind}: centred as the tile is, down`).toBeLessThanOrEqual(1)
        expect(s.framed, `${kind}: no frame drawn inside the slot's own`).toBe(false)
        expect(s.drawn?.loaded, `${kind}: its picture drawn`).toBe(true)
      }
      // What each draws: the shard's picture and the key's own (images), the blueprint's model (a canvas), the sound's waveform.
      expect(typed.shard.drawn!.tag).toBe('img')
      expect(typed.key.drawn!.tag).toBe('img')
      expect(typed.blueprint.drawn!.tag).toBe('canvas')
      expect(typed.sound.drawn!.tag).toBe('span.bars')
      // The message: the world's sealed letter, the small picture (#1156), as wide as the art box.
      expect(typed.message.drawn!.tag).toBe('img')
      expect(typed.message.drawn!.src).toMatch(/^data:image\/png/)
      // The letter alone (message-picture-small.png, 144px), not the ring (240px), though the slot draws it at 64.
      expect(typed.message.drawn!.natural).toBe(144)
      expect(Math.abs(typed.message.drawn!.box.w - typed.message.art!.w)).toBeLessThanOrEqual(1)
      // The shard's picture is drawn larger than the art area: its frame's empty margin goes past the edges, so the shard
      // itself reaches them as a tile does.
      expect(typed.shard.drawn!.box.w).toBeGreaterThan(typed.shard.art!.w * 1.2)
      // Fitted by its longest side (review of #1157): the lantern is tall and thin (100 of its picture's 160 pixels
      // tall), so its height spans the art box, centred down it.
      const shape = typed.shard.drawn!.box.h * (100 / 160)
      expect(Math.abs(shape - typed.shard.art!.h * 0.96), `the lantern ${shape.toFixed(1)}px tall in a ${typed.shard.art!.h}px box`).toBeLessThanOrEqual(typed.shard.art!.h * 0.05)
      const top = typed.shard.drawn!.box.t + typed.shard.drawn!.box.h * (30 / 160)
      expect(Math.abs(top + shape / 2 - mid(typed.shard.art!)[1]), 'the lantern centred down the box').toBeLessThanOrEqual(1.5)
      // The Compiler's head in slot 1 (owner, 2026-12-06): its own picture, close up, filling the slot inside its line
      // (the handle leaves by the lower-left corner), drawn under the slot's line so the outline stays whole.
      const comp = seen[0]!
      expect(comp.drawn?.tag, 'slot 1 holds the Compiler\'s picture').toBe('img')
      expect(comp.drawn!.loaded, 'the Compiler\'s picture drawn').toBe(true)
      expect(comp.drawn!.src).toMatch(/^data:image\/png/)
      expect(comp.drawn!.natural, 'the Compiler\'s head (192px), sharp in a slot on a 3x screen').toBe(192)
      expect(inside(comp.drawn!.box, comp.slot), 'inside the slot').toBe(true)
      expect(comp.drawn!.box.w, 'as wide as the slot inside its line').toBeGreaterThanOrEqual(comp.slot.w - 2.5)
      expect(comp.drawn!.box.h, 'as tall as the slot inside its line').toBeGreaterThanOrEqual(comp.slot.h - 2.5)
      expect(comp.drawn!.z, 'under the line (the ring is -1), over the fill').toBe('-2')
      // The Quarry Charge's own picture in slot 2.
      expect(seen[1]!.drawn?.tag).toBe('img')
      expect(seen[1]!.drawn?.loaded, 'the charge picture drawn').toBe(true)
      for (const s of seen) {
        // The number: on the slot, white, on top of the picture, at least 8px.
        expect(inside(s.num.box, s.slot), `slot ${s.i + 1}: its number on the slot`).toBe(true)
        expect(s.num.text).toBe(String(s.i + 1))
        expect(WHITE.has(s.num.colour) || s.num.colour === 'rgb(124, 255, 196)', `slot ${s.i + 1}: number colour ${s.num.colour}`).toBe(true)
        expect(s.num.px).toBeGreaterThanOrEqual(8)
        expect(s.num.onTop, `slot ${s.i + 1}: its number on top of the picture`).toBe(true)
        if (s.count) {
          expect(inside(s.count.box, s.slot), `slot ${s.i + 1}: its count on the slot`).toBe(true)
          expect(s.count.px).toBeGreaterThanOrEqual(9)
          expect(s.count.onTop, `slot ${s.i + 1}: its count on top of the picture`).toBe(true)
        }
      }
      // The counts: the charges' and each block's, whole.
      expect(seen.map((s) => s.count?.text ?? null)).toEqual([null, '17', '4735', '312', null, null, null, null, null])
    }, 60_000)
  }
})

describe.skipIf(!HAVE_CHROMIUM)('MINING with the Compiler off the bar, the drag\'s ghost over slot 1, in a real browser', () => {
  for (const [name, w, h, touch] of SIZES) {
    it(`at ${name}: TOOLS shows the Compiler to equip and the charges, neither dimmed; the ghost stands clear above the lit slot 1`, async () => {
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2 })
      try {
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent(page(mining, script).replace('<div class="app">', '<div class="app app--bag">'))
        await tab.waitForFunction(() => (window as unknown as { __drawn?: boolean }).__drawn === true)
        await tab.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r })))))
        const seen = await tab.evaluate((clear) => {
          const slot = [...document.querySelectorAll('[data-hotbar-slot="0"]')].find((e) => e.getClientRects().length > 0)!
          const r = slot.getBoundingClientRect()
          slot.classList.add('is-over')
          // Where terrain/BagDragGhost.tsx stands it: over the slot, its bottom edge clear above the slot's top.
          const g = document.querySelector('[data-ghost]') as HTMLElement
          // In a portal on the page's body, as the app draws it.
          document.body.appendChild(g)
          const gw = g.getBoundingClientRect().width
          // Never closer than half its width to the screen's edge (ghostCentre), so it is whole over slot 1 on a phone.
          const cx = Math.min(Math.max(r.left + r.width / 2, gw / 2), innerWidth - gw / 2)
          g.style.transform = `translate3d(${Math.round(cx - gw / 2)}px, ${Math.round(r.top - clear - gw)}px, 0)`
          const gb = g.getBoundingClientRect()
          const tools = [...document.querySelectorAll('.terrain-sheet__grid--tools .terrain-kind')].map((b) => ({ label: b.getAttribute('aria-label'), lifted: b.classList.contains('is-lifted'), disabled: (b as HTMLButtonElement).disabled, visible: b.getBoundingClientRect().height > 0 }))
          return { tools, slotEmpty: !slot.querySelector('svg, img, .terrain-swatch, .terrain-slot__art'), ghostBottom: gb.bottom, slotTop: r.top, ghostOverSlot: gb.left < r.right && gb.right > r.left, ghostWhole: gb.left >= 0 && gb.right <= innerWidth }
        }, GHOST_CLEAR_PX)
        expect(seen.tools).toEqual([
          { label: 'The Compiler: equip it', lifted: false, disabled: false, visible: true },
          { label: 'Quarry Charges, 17: choose them', lifted: false, disabled: false, visible: true },
        ])
        expect(seen.slotEmpty).toBe(true)
        expect(seen.ghostOverSlot).toBe(true)
        expect(seen.ghostWhole, 'the ghost whole on the screen').toBe(true)
        expect(seen.ghostBottom).toBeLessThanOrEqual(seen.slotTop)
        if (SHOT_KIND) await tab.screenshot({ path: `${SHOTS}/${SHOT_KIND}-mining-drag-${name}.png` })
      } finally {
        await ctx.close()
      }
    }, 60_000)
  }
})

/** What each slot holds in the two bars (html, then htmlSeed's slot 4). */
const KINDS = ['the Compiler', 'the Quarry Charges', 'blocks', 'blocks', 'a shard', 'a key', 'a blueprint', 'a sound', 'a message']

type Pixels = { width: number; height: number; data: number[] }

/** A screenshot's pixels, read by the browser (a canvas), so the test needs no image library of its own. */
function pixels(tab: Page, shot: Buffer): Promise<Pixels> {
  return tab.evaluate(async (b64) => {
    const im = new Image()
    im.src = `data:image/png;base64,${b64}`
    await im.decode()
    const cv = document.createElement('canvas')
    cv.width = im.naturalWidth
    cv.height = im.naturalHeight
    const g = cv.getContext('2d')!
    g.drawImage(im, 0, 0)
    return { width: cv.width, height: cv.height, data: Array.from(g.getImageData(0, 0, cv.width, cv.height).data) }
  }, shot.toString('base64'))
}

/** Pictures stacked one under another (a bar per row), for the owner, drawn by the browser. */
async function stack(tab: Page, shots: Buffer[]): Promise<Buffer> {
  const url = await tab.evaluate(async (all) => {
    const ims = await Promise.all(all.map(async (b64) => { const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode(); return im }))
    const cv = document.createElement('canvas')
    cv.width = Math.max(...ims.map((im) => im.naturalWidth))
    cv.height = ims.reduce((n, im) => n + im.naturalHeight, 0)
    const g = cv.getContext('2d')!
    let y = 0
    for (const im of ims) { g.drawImage(im, 0, y); y += im.naturalHeight }
    return cv.toDataURL('image/png')
  }, shots.map((b) => b.toString('base64')))
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
}

/**
 * The chosen slot's mint fill is under the slot's picture, for everything a slot holds (owner, 2026-12-10: "It seems
 * like the pic of the quarry charge is behind the green bg, whereas the compiler correctly shows in front of it"). Each
 * slot is chosen in turn and compared, pixel by pixel, with itself not chosen: where its picture is drawn solidly (it
 * differs from the empty slot by a good margin), the fill must not show through it, so those pixels stay as they were.
 * A picture screened into the fill (the Tri-Pack's was) takes the fill's mint everywhere and fails. The number and the
 * count stay on top, white, chosen or not.
 */
describe.skipIf(!HAVE_CHROMIUM)('the chosen slot\'s fill is under its picture, in a real browser', () => {
  const FILL_SIZES: Array<[string, number, number, boolean]> = [['390x844', 390, 844, true], ['1024x768', 1024, 768, true], ['1440x900', 1440, 900, false]]
  for (const [name, w, h, touch] of FILL_SIZES) {
    it(`at ${name}: every kind's picture over the mint fill, the number and count on top`, async () => {
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2 })
      const bars: Buffer[] = []
      const results: Array<{ kind: string; solid: number; kept: number; seeThrough: number; numOnTop: boolean; countOnTop: boolean | null; numColour: string }> = []
      try {
        for (const [bar, slots] of [[html, [0, 1, 2, 3, 4, 5, 6, 7, 8]], [htmlSeed, [3]]] as const) {
          const tab = await ctx.newPage()
          await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
          await tab.setContent(page(bar, script))
          await tab.waitForFunction(() => (window as unknown as { __drawn?: boolean }).__drawn === true)
          await tab.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r })))))
          await tab.waitForTimeout(100)
          const choose = (i: number | null) => tab.evaluate((k) => {
            document.querySelectorAll('.terrain-hotbar .terrain-slot').forEach((s, j) => { s.classList.toggle('is-on', j === k); s.setAttribute('aria-pressed', String(j === k)) })
          }, i)
          const hidePicture = (i: number, hidden: boolean) => tab.evaluate(([k, hide]) => {
            const s = document.querySelectorAll('.terrain-hotbar .terrain-slot')[k as number]!
            for (const c of s.children) if (!c.matches('.terrain-slot__num, .terrain-slot__count, .terrain-slot__slash')) (c as HTMLElement).style.visibility = hide ? 'hidden' : ''
          }, [i, hidden] as const)
          for (const i of slots) {
            const slot = tab.locator('.terrain-hotbar .terrain-slot').nth(i)
            const box = (await slot.boundingBox())!
            // Inside the slot's line, clear of its number (top right) and count (bottom right): the picture's own pixels.
            const clip = { x: box.x + 3, y: box.y + 3, width: box.width - 6, height: box.height - 6 }
            await choose(null)
            await hidePicture(i, true)
            const empty = await pixels(tab, await tab.screenshot({ clip }))
            await hidePicture(i, false)
            const plain = await pixels(tab, await tab.screenshot({ clip }))
            await choose(i)
            const lit = await pixels(tab, await tab.screenshot({ clip }))
            const words = await tab.evaluate((k) => {
              const s = document.querySelectorAll('.terrain-hotbar .terrain-slot')[k]!
              const top = (e: Element | null): boolean | null => {
                if (!e || (e.textContent ?? '').trim() === '') return null
                const r = e.getBoundingClientRect()
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
                return !!hit && (hit === e || e.contains(hit))
              }
              const num = s.querySelector('.terrain-slot__num')!
              const nr = num.getBoundingClientRect()
              const cr = s.querySelector('.terrain-slot__count')?.getBoundingClientRect()
              // How see-through the picture is drawn: every element from each of its leaves up to the slot, opacities multiplied.
              const art = [...s.children].find((c) => !c.matches('.terrain-slot__num, .terrain-slot__count, .terrain-slot__slash'))
              let seeThrough = 0
              for (const leaf of art ? [...art.querySelectorAll('*')].filter((e) => e.children.length === 0) : []) {
                let a = 1
                for (let e: Element | null = leaf; e && e !== s; e = e.parentElement) a *= parseFloat(getComputedStyle(e).opacity)
                seeThrough = Math.max(seeThrough, 1 - a)
              }
              return { num: top(num)!, count: top(s.querySelector('.terrain-slot__count')), colour: getComputedStyle(num).color, nr: [nr.left, nr.top, nr.right, nr.bottom], cr: cr && cr.width > 0 ? [cr.left, cr.top, cr.right, cr.bottom] : null, seeThrough }
            }, i)
            // Device pixels of the number and the count are left out: they change colour when chosen.
            const scale = plain.width / clip.width
            const skip = [words.nr, words.cr].filter(Boolean).map((r) => r!.map((v, k) => (v - (k % 2 === 0 ? clip.x : clip.y)) * scale))
            let solid = 0, kept = 0
            for (let y = 0; y < plain.height; y++) {
              for (let x = 0; x < plain.width; x++) {
                if (skip.some(([l, t, r, b]) => x >= l - 2 && x <= r + 2 && y >= t - 2 && y <= b + 2)) continue
                const o = (y * plain.width + x) * 4
                const drawn = Math.max(...[0, 1, 2].map((c) => Math.abs(plain.data[o + c]! - empty.data[o + c]!)))
                if (drawn < 48) continue
                solid++
                const moved = Math.max(...[0, 1, 2].map((c) => Math.abs(lit.data[o + c]! - plain.data[o + c]!)))
                if (moved <= 12) kept++
              }
            }
            const kind = bar === htmlSeed ? 'a seed' : KINDS[i]!
            results.push({ kind, solid, kept: solid ? kept / solid : 0, seeThrough: words.seeThrough, numOnTop: words.num, countOnTop: words.count, numColour: words.colour })
            if (FILL_SHOT_KIND) {
              const b = (await tab.locator('.terrain-hotbar').boundingBox())!
              bars.push(await tab.screenshot({ clip: { x: Math.max(0, b.x - 8), y: Math.max(0, b.y - 8), width: Math.min(w - Math.max(0, b.x - 8), b.width + 16), height: b.height + 16 } }))
            }
          }
          if (FILL_SHOT_KIND && bar === htmlSeed) writeFileSync(`${FILL_SHOTS}/${FILL_SHOT_KIND}-${name}.png`, await stack(tab, bars))
          await tab.close()
        }
      } finally {
        await ctx.close()
      }
      console.log(`hotbar fill at ${name}: ${results.map((r) => `${r.kind} ${(r.kept * 100).toFixed(0)}% of ${r.solid}`).join(', ')}`)
      expect(results.map((r) => r.kind)).toEqual([...KINDS, 'a seed'])
      for (const r of results) {
        expect(r.solid, `${r.kind}: its picture drawn`).toBeGreaterThan(40)
        // The picture's solid pixels are the same chosen or not: the fill is under it. A glow round a picture (the seed's
        // line, the letter's) lets some of the fill through, so a little under half may change; a picture under the fill,
        // or screened into it, keeps next to none.
        // A sound's waveform is the exception: its stand-in bars are lit in full on the chosen slot, so they change on
        // purpose; they must still be drawn solid, never see-through (they were at 55%, and sank into the mint).
        if (r.kind !== 'a sound') expect(r.kept, `${r.kind}: ${(r.kept * 100).toFixed(0)}% of its picture unchanged by the fill`).toBeGreaterThanOrEqual(0.4)
        expect(r.seeThrough, `${r.kind}: its picture drawn solid, not see-through`).toBeLessThan(0.01)
        expect(r.numOnTop, `${r.kind}: the slot number on top`).toBe(true)
        expect(r.numColour, `${r.kind}: the chosen slot's number in mint`).toBe('rgb(124, 255, 196)')
        if (r.countOnTop !== null) expect(r.countOnTop, `${r.kind}: the count on top`).toBe(true)
      }
    }, 120_000)
  }
})
