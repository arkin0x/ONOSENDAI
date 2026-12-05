/**
 * hudLineLayout.test.tsx - the one line (terrain/HudLine.tsx) measured in a real browser with the app's own stylesheet
 * over MAIN's and VIEW's real controls (review of #1137): a phone on its side (568x320, 844x390) in MAIN and in VIEW,
 * a 360x800 phone with the first visit's steps, a 412x915 phone and a 1280x800 desktop with the placing cards up. The
 * line's own code picks its spot (planLine and readLine, run as they are in the page); then, for one line of words and
 * for two, the drawn words cover no control and their top edge stands at least LINE_CLEAR below the screen's middle
 * (on a phone on its side, where nothing fits there, LINE_CLEAR beside the cross).
 * With the cards up and no room round them it may stand inside the deck's top, drawn over it.
 *
 * Nothing is fetched: the page is set from a string. With HUDLINE_SHOTS=1 each case is also saved as a picture
 * (onosendai/main-place/shots/line-*.png). Skipped, saying so, where Playwright's Chromium is not installed.
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser } from 'playwright'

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
// The held things are WebGL canvases of their own: not drawn here.
vi.mock('../HeldCompiler', () => ({ HeldCompiler: () => null }))
vi.mock('../HeldCharge', async (o) => ({ ...(await o<typeof import('../HeldCharge')>()), HeldCharge: () => null }))
const pad = vi.hoisted(() => ({ mode: 'terrain' }))
vi.mock('../../store/padMode', async (orig) => ({ ...(await orig<typeof import('../../store/padMode')>()), currentPadMode: () => pad.mode }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../../hud/TouchControls'
import { WalkLookSphere } from '../../hud/WalkLookSphere'
import { DeployBar } from '../../hud/DeployBar'
import { ViewHotbar } from '../Hotbar'
import { TerrainView } from '../TerrainView'
import { HUD_LINE_DECK, HUD_LINE_GAP, HUD_LINE_UNDER, LINE_CLEAR, planLine, readLine } from '../HudLine'
import { HINT_DONE, useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useLayers } from '../../store/useLayers'
import { usePad } from '../../store/usePad'
import { useShards } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { useViewToggle } from '../../store/viewToggle'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory } from '../../lib/terrain/terrainDb'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('hudLineLayout: Playwright Chromium is not installed here; the line layout test is skipped')
const SHOTS = process.env.HUDLINE_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/main-place/shots' : null

const page = (body: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head><body><div class="app">${body}</div></body></html>`

const ONE = 'Survey this chunk first.'
// The longest the app says: the crew line with a long name, two lines at the line's full width.
const TWO = "Nakamura's build. Only you see your changes until Nakamura adds you to their crew."

let browser: Browser | null = null
const scenes: Record<string, string> = {}

const lineHtml = (words: string): string => `<div class="hudline" role="status"><span class="hudline__text chamfered">${words}</span><span class="hudline__text hudline__probe" aria-hidden="true">${words}</span></div>`

beforeAll(async () => {
  await placeSpawn()
  useLayers.setState({ walkLookSphere: true })
  usePad.setState({ open: true })
  useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
  const inv = { ...emptyInventory(), counts: { 1: 12, 5: 4 }, hotbar: [1, 5, 0, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard' as const, id: 'lantern-1', name: 'Lantern' }, null, null, null, null, null], slot: 3 }
  // MAIN, walking: the tools, the hotbar and its row, JUMP and DOWN, LOOK, the walk pad.
  pad.mode = 'terrain'
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true, loading: false, sheet: false, hint: HINT_DONE, inventory: inv })
  const main = (): string => [TouchControls, WalkLookSphere, TerrainView].map((c) => renderToString(createElement(c))).join('')
  scenes.main = main()
  // The first visit's steps over the hotbar.
  useTerrain.setState({ hint: 0 })
  scenes.steps = main()
  useTerrain.setState({ hint: HINT_DONE })
  // The placing cards up over MAIN.
  useCyberspace.setState({ placeAim: { ...useCyberspace.getState().cursor } })
  useShards.getState().startDeployShard('lantern-1')
  scenes.deck = main() + renderToString(createElement(DeployBar, { pad: true }))
  useShards.getState().cancelDeploy()
  useCyberspace.setState({ placeAim: null })
  // VIEW opened from MAIN: NUDGE, PLACE HERE, SCAN, the hotbar and its row.
  useTerrain.setState({ active: false })
  pad.mode = 'view'
  useCyberspace.setState({ walking: false })
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  scenes.view = [TouchControls, ViewHotbar].map((c) => renderToString(createElement(c))).join('')
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 90_000)
afterAll(async () => { await browser?.close() })

type Placed = { spot: unknown; steady: boolean; words: string; text: [number, number, number, number]; under: string[]; over: boolean; overDeck: boolean; deck: [number, number, number, number] | null; z: number; vh: number }

async function place(scene: string, w: number, h: number, touch: boolean, shot: string | null): Promise<Placed[]> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(scenes[scene]!))
  // The line's own code, as it is: planLine and readLine, run in the page.
  await tab.addScriptTag({ content: `window.__plan = ${planLine.toString()};\nwindow.__read = ${readLine.toString()};` })
  const out: Placed[] = []
  for (const words of [ONE, TWO]) {
    out.push(await tab.evaluate(({ words, html, sel, gap }) => {
      document.querySelector('.hudline')?.remove()
      const app = document.querySelector('.app')!
      app.insertAdjacentHTML('beforeend', html)
      const line = app.querySelector('.hudline') as HTMLElement
      const probe = line.querySelector('.hudline__probe') as HTMLElement
      const w = window as unknown as { __plan: unknown; __read: (...a: unknown[]) => { left: number; top: number; width: number; over: boolean; yields?: string[]; small?: boolean; lines?: number; tick?: number } | null }
      const seen = line.querySelector('.hudline__text:not(.hudline__probe)') as HTMLElement
      const apply = (): ReturnType<typeof w.__read> => {
        const spot = w.__read(document, window, line, probe, w.__plan, sel)
        if (spot) Object.assign(line.style, { left: `${spot.left}px`, top: `${spot.top}px`, width: `${spot.width}px`, right: 'auto', bottom: 'auto' })
        line.classList.toggle('hudline--over', !!spot?.over)
        line.classList.toggle('hudline--small', !!spot?.small)
        for (const y of ['steps', 'compass', 'title']) line.classList.toggle(`hudline--yield-${y}`, !!spot?.yields?.includes(y))
        // As HudLine draws it: as many lines as the room holds.
        seen.innerHTML = ''
        const inner = document.createElement('span')
        inner.textContent = words
        if (spot?.tick) {
          inner.className = 'hudline__tick'
          inner.innerHTML = '<span class="hudline__tickwords"></span>'
          const wordsEl = inner.firstElementChild as HTMLElement
          wordsEl.textContent = words
          wordsEl.style.setProperty('--tick-by', `-${spot.tick}px`)
        } else if (spot?.lines) { inner.className = 'hudline__clamp'; Object.assign(inner.style, { display: '-webkit-box', webkitBoxOrient: 'vertical', webkitLineClamp: String(spot.lines), overflow: 'hidden' }) }
        seen.append(spot?.lines ? inner : document.createTextNode(words))
        return spot
      }
      // Placed, then placed again from where it now stands, as the line measures itself again (it must not drift).
      const first = apply()
      const spot = apply()
      const steady = JSON.stringify(first) === JSON.stringify(spot)
      const text = line.querySelector('.hudline__text:not(.hudline__probe)')!.getBoundingClientRect()
      const shown = (n: Element): boolean => { const cs = getComputedStyle(n); const r = n.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 && r.width > 0 && r.height > 0 }
      const deckEl = [...document.querySelectorAll(sel.deck)].find(shown) ?? null
      const d = deckEl?.getBoundingClientRect() ?? null
      const hit = (r: DOMRect, g = 0): boolean => Math.min(text.right, r.right + g) - Math.max(text.left, r.left - g) > 0.5 && Math.min(text.bottom, r.bottom + g) - Math.max(text.top, r.top - g) > 0.5
      const name = (n: Element): string => `${n.getAttribute('aria-label') ?? ((n.textContent ?? '').trim().slice(0, 24) || String(n.getAttribute('class')))} @${Math.round(n.getBoundingClientRect().left)},${Math.round(n.getBoundingClientRect().top)}`
      // Every control drawn, the hotbar too, with the gap round it (the line never touches one); inside the deck only when
      // the line is not drawn over it.
      const under = [...document.querySelectorAll(`${sel.under}, .terrain-hotbar`)].filter((n) => !line.contains(n) && shown(n) && !(spot?.over && deckEl?.contains(n))).filter((n) => hit(n.getBoundingClientRect(), gap))
        .map(name)
      // Drawn over the cards: none of what they show is covered (their buttons, words, icons, plates), bar the title row
      // when it gives way.
      const titleEl = deckEl?.querySelector('.deploybar__titleline') ?? null
      if (spot?.over && deckEl) {
        for (const n of deckEl.querySelectorAll('*')) {
          const own = n.matches('button, svg, img, .chamfered') || [...n.childNodes].some((c) => c.nodeType === 3 && (c.textContent ?? '').trim() !== '')
          if (!own || !shown(n) || (n.parentElement?.closest('button, svg') && deckEl.contains(n.parentElement.closest('button, svg')))) continue
          if (spot.yields?.includes('title') && titleEl?.contains(n)) continue
          // In the title row's place the cards' own spacing stands for the gap (the row's foot to what is under it).
          if (hit(n.getBoundingClientRect(), spot.yields?.includes('title') ? 0 : gap)) under.push(`on the cards: ${name(n)}`)
        }
      }
      return {
        spot,
        steady,
        words,
        text: [text.left, text.top, text.right, text.bottom] as [number, number, number, number],
        under,
        over: !!spot?.over,
        overDeck: !!d && hit(d),
        deck: d ? [d.left, d.top, d.right, d.bottom] as [number, number, number, number] : null,
        z: Number(getComputedStyle(line).zIndex) || 0,
        vh: window.innerHeight,
      }
    }, { words, html: lineHtml(words), sel: { under: HUD_LINE_UNDER, deck: HUD_LINE_DECK }, gap: HUD_LINE_GAP - 0.5 }))
    if (shot) await tab.screenshot({ path: `${shot}-${words === ONE ? 'one' : 'two'}.png` })
  }
  await ctx.close()
  return out
}

/** No control covered, the top edge clear of the cross, on the screen; drawn over the deck only from inside its top. */
function clear(p: Placed, w: number): void {
  expect(p.under, `${p.words} ${JSON.stringify(p.spot)} text ${p.text.map(Math.round)} on ${JSON.stringify(p.under)}`).toEqual([])
  expect(p.steady, `${p.words}: placed again, it stays`).toBe(true)
  const under = p.text[1] >= p.vh / 2 + LINE_CLEAR - 0.5
  // A phone on its side with no room under the cut: beside the cross by as much, as the old line stood (review of #1137),
  // or with nowhere else, over it by as much.
  const beside = p.vh <= 520 && (p.text[0] >= w / 2 + LINE_CLEAR - 0.5 || p.text[2] <= w / 2 - LINE_CLEAR + 0.5 || p.text[3] <= p.vh / 2 - LINE_CLEAR + 0.5)
  expect(under || beside || (p.over && !!p.deck && p.text[1] >= p.deck[1]), `${p.words}: clear of the cross ${p.text.map(Math.round)}`).toBe(true)
  // Upright and on a desktop, under the cut; in the cards' title row, never nearer the cross than the cards' own top.
  if (p.vh > 520) expect(under || (p.over && !!p.deck && p.text[1] >= p.deck[1]), `${p.words}: top edge`).toBe(true)
  expect(p.text[0]).toBeGreaterThanOrEqual(0)
  expect(p.text[2], `${p.words} ${JSON.stringify(p.spot)} right edge`).toBeLessThanOrEqual(w)
  expect(p.text[3]).toBeLessThanOrEqual(p.vh)
  if (p.overDeck) {
    expect(p.over).toBe(true)
    // Drawn over the cards (z 101).
    expect(p.z).toBeGreaterThan(101)
    // In their top: reaching up past it only as far as the cut.
    expect(p.text[1]).toBeGreaterThanOrEqual(Math.min(p.deck![1], p.vh / 2 + LINE_CLEAR) - 0.5)
  }
}

const shotAt = (name: string): string | null => (SHOTS ? `${SHOTS}/line-${name}` : null)

describe.skipIf(!HAVE_CHROMIUM)('the line over the real controls', () => {
  const cases: Array<[string, string, number, number, boolean]> = [
    ['main', 'main-568x320', 568, 320, true],
    ['main', 'main-844x390', 844, 390, true],
    ['view', 'view-568x320', 568, 320, true],
    ['view', 'view-844x390', 844, 390, true],
    ['steps', 'steps-568x320', 568, 320, true],
    ['steps', 'steps-360x800', 360, 800, true],
    ['steps', 'steps-1280x800', 1280, 800, false],
    ['deck', 'deck-360x800', 360, 800, true],
    ['deck', 'deck-412x915', 412, 915, true],
    ['deck', 'deck-844x390', 844, 390, true],
    ['deck', 'deck-1280x800', 1280, 800, false],
  ]
  for (const [scene, name, w, h, touch] of cases) {
    it(`${name}: covers no control, clear of the cross by ${LINE_CLEAR}px or more`, async () => {
      const placed = await place(scene, w, h, touch, shotAt(name))
      for (const p of placed) clear(p, w)
    }, 90_000)
  }
})
