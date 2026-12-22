/**
 * cashuComposeLayout.test.tsx - the CASHU tile on the BAG's MAKE and the HIDE CASHU composer, measured in a real browser
 * with the app's own stylesheet at 360x800, 412x915, 844x390 and 1280x800:
 *
 * - the tile grid: CASHU last before AGAIN, its 80px picture the coin's Bitcoin in orange, its word whole and white,
 *   every tile inside the card;
 * - the composer: on the screen, nothing past its card; the token card, the note and PLACE stand in the same place and
 *   at the same size whether the box is empty, or the token is being checked, unclaimed, spent, being spent, not
 *   checked (the mint unreachable) or cut short (no layout jumps); one ✕; the words white;
 * - CANCEL and PLACE always inside what shows of the screen: at every size, and with a phone's keyboard up (the visual
 *   viewport cut short, the window placed on it as hooks/useVisualViewport places it), the boxes scrolling between the
 *   window's head and that row.
 *
 * The composer is drawn with its token already in the box (the draft it takes back) and the mint's answer given
 * (useCashu mocked): nothing reaches a mint or a relay, and the page is set from a string with every request refused.
 * With CASHU_SHOTS=1 each case is saved for the owner (onosendai/make-cashu/shots/after-*.png). Skipped, saying so,
 * where Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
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
// Nothing here may reach a relay or a mint.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig() as object), useCover: () => () => undefined }))
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (children: unknown) => children }))
// The mint's answer, set per case.
const mint = vi.hoisted(() => ({ view: { found: false, token: null, state: 'unknown' } as unknown }))
vi.mock('../useCashu', async (orig) => ({ ...(await orig<typeof import('../useCashu')>()), useCashu: () => mint.view }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { HotbarSlots } from '../../terrain/Hotbar'
import { InventorySheet } from '../../terrain/TerrainView'
import { TerrainDock } from '../../terrain/TerrainDock'
import { useBagOpen } from '../../terrain/bagOpen'
import { StashModals } from '../StashModals'
import { cashuMessageText } from '../CashuCompose'
import { useStash } from '../stash'
import { useTerrain } from '../../store/useTerrain'
import { useShards, type PlacedLast } from '../../store/useShards'
import { useBuilder } from '../../store/useBuilder'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { visualBox } from '../../hooks/useVisualViewport'
import type { CashuView } from '../useCashu'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('cashuComposeLayout: Playwright Chromium is not installed here; the CASHU layout test is skipped')
const SHOTS = process.env.CASHU_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/make-cashu/shots' : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

/** The stash's windows name document.body for their portal (drawn in place: createPortal is mocked); there is none here. */
function withBody<T>(draw: () => T): T {
  const g = globalThis as { document?: unknown }
  const had = 'document' in g
  if (!had) g.document = { body: { nodeType: 1 } }
  try { return draw() } finally { if (!had) delete g.document }
}

const page = (m: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head>`
  + `<body><div class="app app--bag">${m}</div></body></html>`

const SIZES: Array<[string, number, number, boolean]> = [['360x800', 360, 800, true], ['412x915', 412, 915, true], ['844x390', 844, 390, true], ['1280x800', 1280, 800, false]]
/** What shows above a keyboard at each size: a phone's keyboard takes 40% to 50% of a portrait screen, most of a landscape one. */
const KEYBOARD: Record<string, number> = { '360x800': 430, '412x915': 520, '844x390': 200, '1280x800': 500 }

const TOKEN = 'cashuA' + btoa(JSON.stringify({ token: [{ mint: 'https://mint.minibits.cash/Bitcoin', proofs: [{ id: '00ad', amount: 16, secret: 'x1', C: '02aa' }, { id: '00ad', amount: 5, secret: 'x2', C: '02bb' }] }], unit: 'sat' })) + 'A'.repeat(900)
const read = { mint: 'https://mint.minibits.cash/Bitcoin', unit: 'sat', memo: null, amount: 21, proofs: [{ amount: 16, secret: 'x1' }, { amount: 5, secret: 'x2' }], version: 3 as const }
const STATES: Array<[string, string | null, CashuView]> = [
  ['empty', null, { found: false, token: null, state: 'unknown' }],
  ['checking', TOKEN, { found: true, token: read, state: 'checking' }],
  ['unclaimed', TOKEN, { found: true, token: read, state: 'unclaimed' }],
  ['spent', TOKEN, { found: true, token: read, state: 'redeemed' }],
  ['pending', TOKEN, { found: true, token: read, state: 'pending' }],
  ['not-checked', TOKEN, { found: true, token: read, state: 'unknown' }],
  ['unreadable', TOKEN.slice(0, 80), { found: true, token: null, state: 'unreadable' }],
]

let browser: Browser | null = null
let makeBag = ''
const composer: Record<string, string> = {}

beforeAll(async () => {
  useShards.setState({ mine: Array.from({ length: 5 }, () => ({}) as never), placedLast: { pending: { type: 'message', text: 'see you at the skyway' } } as unknown as PlacedLast })
  useTerrain.setState({ sheet: true, inventory: { ...emptyInventory(), counts: { 1: 12 }, hotbar: [1, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 } })
  useBagOpen.setState({ tab: 'make', forSlot: false })
  makeBag = `<div class="terrainview is-bag">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}${renderToString(createElement(InventorySheet))}</div>`
  useTerrain.setState({ sheet: false })
  useShards.setState({ placedLast: null })
  for (const [name, field, view] of STATES) {
    mint.view = view
    useBuilder.setState({ cashuDraft: field ? cashuMessageText(field, name === 'unclaimed' ? 'for whoever climbs up here' : '') : null })
    useStash.getState().openCashu()
    composer[name] = withBody(() => renderToString(createElement(StashModals)))
  }
  useStash.getState().close()
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { await browser?.close() })

/** What shows of the screen with a keyboard up, or null for the whole of it. */
type Shows = { top: number; height: number } | null

async function measure<T>(html: string, w: number, h: number, touch: boolean, shot: string | null, fn: (arg: Shows) => T, arg: Shows): Promise<T> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(html))
  const out = await tab.evaluate(fn, arg)
  if (shot) await tab.screenshot({ path: shot })
  await ctx.close()
  return out as T
}

function gridNow() {
  const box = (e: Element): [number, number, number, number] => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
  const card = box(document.querySelector('.terrain-sheet__card')!)
  const tiles = [...document.querySelectorAll('.bagmake__tile')].map((t) => {
    const word = t.querySelector('.bagmake__word') as HTMLElement
    const icon = t.querySelector('svg')
    return { id: (t as HTMLElement).dataset.make, word: word.textContent ?? '', colour: getComputedStyle(word).color, thumb: Math.round(t.querySelector('.itemthumb')!.getBoundingClientRect().width), whole: word.scrollWidth <= word.clientWidth + 0.5, box: box(t), icon: icon?.getAttribute('class') ?? '', iconColour: icon ? getComputedStyle(icon).color : '' }
  })
  return { card, tiles }
}

/** The composer measured; with `kb`, first placed on a visual viewport cut short by a keyboard, as useVisualViewport places the overlay. */
function composerNow(kb: Shows) {
  const overlay = document.querySelector('.modal') as HTMLElement
  if (kb) {
    overlay.style.top = `${kb.top}px`
    overlay.style.height = `${kb.height}px`
    overlay.style.bottom = 'auto'
    overlay.style.paddingBottom = '16px'
  }
  const shows = kb ?? { top: 0, height: window.innerHeight }
  const box = (e: Element | null): [number, number, number, number] | null => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
  const modal = document.querySelector('.modal__card')!
  const inner = [...modal.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 })
  const m = box(modal)!
  const over = inner.filter((e) => { const r = e.getBoundingClientRect(); return r.left < m[0] - 0.5 || r.right > m[2] + 0.5 }).map((e) => String(e.className))
  const white = [...modal.querySelectorAll('.cashucard__line, .cashucard__amount, .cashucompose__intro, .modal__title')].filter((e) => (e.textContent ?? '').trim() && !['rgb(255, 255, 255)', 'rgb(200, 245, 255)'].includes(getComputedStyle(e).color)).map((e) => `${String(e.className)}: ${getComputedStyle(e).color}`)
  return {
    modal: m,
    title: modal.querySelector('.modal__title')?.textContent ?? '',
    closes: modal.querySelectorAll('.modal-close').length,
    card: box(modal.querySelector('.cashucompose__card')),
    note: box(modal.querySelector('.cashucompose__note')),
    place: box([...modal.querySelectorAll('button')].find((b) => (b.textContent ?? '').startsWith('PLACE')) ?? null),
    placeWord: [...modal.querySelectorAll('button')].find((b) => (b.textContent ?? '').startsWith('PLACE'))?.textContent ?? '',
    placeOff: ([...modal.querySelectorAll('button')].find((b) => (b.textContent ?? '').startsWith('PLACE')) as HTMLButtonElement | undefined)?.disabled ?? null,
    cancel: box([...modal.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === 'CANCEL') ?? null),
    token: box(modal.querySelector('.cashucompose__token')),
    bodyBottom: box(modal.querySelector('.cashucompose__body'))?.[3] ?? null,
    ...(() => {
      // How the scrolling part ends: whether it runs past its box, its fade, and, scrolled to the end, how far the last
      // line stands above its bottom edge.
      const body = modal.querySelector('.cashucompose__body') as HTMLElement
      const st = getComputedStyle(body)
      const overflows = body.scrollHeight > body.clientHeight + 1
      const last = [...body.children].filter((e) => (e.textContent ?? '').trim()).map((e) => e.getBoundingClientRect().bottom)
      body.scrollTop = body.scrollHeight
      const endGap = body.getBoundingClientRect().bottom - Math.max(...[...body.children].filter((e) => (e.textContent ?? '').trim()).map((e) => e.getBoundingClientRect().bottom))
      body.scrollTop = 0
      return { overflows, fade: st.maskImage || st.webkitMaskImage || 'none', endGap, lastAtTop: Math.max(...last) }
    })(),
    shows,
    over,
    white,
    vw: window.innerWidth,
    vh: window.innerHeight,
  }
}

describe.skipIf(!HAVE_CHROMIUM)('CASHU on MAKE in a real browser', () => {
  for (const [name, w, h, touch] of SIZES) {
    it(`${name}: the tile grid ends in CASHU (then AGAIN), the coin in orange in an 80px frame, its word whole and white`, async () => {
      const g = await measure(makeBag, w, h, touch, SHOTS && `${SHOTS}/after-grid-${name}.png`, gridNow, null)
      expect(g.tiles.map((t) => t.word)).toEqual(['SHARD', 'MESSAGE', 'AUDIO', 'ITEM', 'CHEST', 'DOOR', 'SEED', 'BLUEPRINT', 'CASHU', 'AGAIN'])
      const cashu = g.tiles.find((t) => t.id === 'cashu')!
      expect(cashu.icon).toContain('lucide-bitcoin')
      expect(cashu.iconColour).toBe('rgb(247, 147, 26)')
      expect(cashu.colour).toBe('rgb(255, 255, 255)')
      expect(new Set(g.tiles.map((t) => t.thumb))).toEqual(new Set([80]))
      expect(g.tiles.filter((t) => !t.whole).map((t) => t.word)).toEqual([])
      for (const t of g.tiles) {
        expect(t.box[0], t.word).toBeGreaterThanOrEqual(g.card[0] - 0.5)
        expect(t.box[2], t.word).toBeLessThanOrEqual(g.card[2] + 0.5)
      }
    }, 30_000)

    it(`${name}: HIDE CASHU on the screen, PLACE in sight, one ✕, white words, and nothing moves whatever the token says`, async () => {
      const seen: Record<string, ReturnType<typeof composerNow>> = {}
      for (const [state] of STATES) seen[state] = await measure(composer[state], w, h, touch, SHOTS && `${SHOTS}/after-compose-${state}-${name}.png`, composerNow, null)
      for (const [state] of STATES) {
        const c = seen[state]
        expect(c.title).toBe('Hide cashu')
        expect(c.closes).toBe(1)
        expect(c.modal[0]).toBeGreaterThanOrEqual(0)
        expect(c.modal[2]).toBeLessThanOrEqual(w)
        expect(c.modal[1]).toBeGreaterThanOrEqual(0)
        expect(c.modal[3]).toBeLessThanOrEqual(h)
        // CANCEL and PLACE wholly on the screen.
        for (const b of [c.place!, c.cancel!]) {
          expect(b[1], `${state} row top`).toBeGreaterThanOrEqual(0)
          expect(b[3], `${state} row bottom`).toBeLessThanOrEqual(h)
        }
        expect(c.over, state).toEqual([])
        expect(c.white, state).toEqual([])
        // Nothing cut through a line above the row: on a tall screen nothing runs past; on a short one what does fades
        // out, and scrolled to the end the last line clears the 14px fade.
        if (h > 520) expect(c.overflows, `${state} overflows`).toBe(false)
        else if (c.overflows) {
          expect(c.fade, state).toContain('linear-gradient')
          expect(c.endGap, state).toBeGreaterThanOrEqual(13.5)
        }
      }
      // The card, the note and PLACE keep their place and size whatever the token says.
      const e = seen.empty
      for (const state of STATES.map(([s]) => s).filter((s) => s !== 'empty')) {
        expect(seen[state].card, `${state} card`).toEqual(e.card)
        expect(seen[state].note, `${state} note`).toEqual(e.note)
        expect(seen[state].place?.[1], `${state} PLACE top`).toBe(e.place?.[1])
      }
      expect(seen.unclaimed.placeWord).toBe('PLACE 21 SATS')
      expect(seen.unclaimed.placeOff).toBe(false)
      expect(seen['not-checked'].placeOff).toBe(false)
      for (const state of ['empty', 'checking', 'spent', 'pending', 'unreadable']) expect(seen[state].placeOff, state).toBe(true)
    }, 90_000)

    it(`${name}: with a keyboard up, CANCEL and PLACE stay above it and the token box is in sight`, async () => {
      const kb = visualBox(h, { height: KEYBOARD[name], offsetTop: 0, scale: 1 })
      expect(kb).not.toBeNull()
      for (const state of ['empty', 'unclaimed']) {
        const c = await measure(composer[state], w, h, touch, SHOTS && `${SHOTS}/after-keyboard-${state}-${name}.png`, composerNow, kb)
        const top = c.shows.top
        const bottom = c.shows.top + c.shows.height
        expect(c.modal[1], state).toBeGreaterThanOrEqual(top - 0.5)
        expect(c.modal[3], state).toBeLessThanOrEqual(bottom + 0.5)
        for (const b of [c.place!, c.cancel!]) {
          expect(b[1], `${state} row top`).toBeGreaterThanOrEqual(top)
          expect(b[3], `${state} row bottom`).toBeLessThanOrEqual(bottom)
        }
        // The box being typed in is in sight, under the window's head, two lines of it at least, clear of the row.
        expect(c.token![1], state).toBeGreaterThanOrEqual(top)
        expect(Math.min(c.token![3], c.bodyBottom!) - c.token![1], state).toBeGreaterThanOrEqual(11 * 1.5 * 2)
        expect(c.bodyBottom!, state).toBeLessThanOrEqual(c.place![1])
      }
    }, 60_000)
  }
})
