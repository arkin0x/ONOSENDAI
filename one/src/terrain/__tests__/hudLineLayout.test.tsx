/**
 * hudLineLayout.test.tsx - the one line (terrain/HudLine.tsx) measured in a real browser with the app's own stylesheet
 * over MAIN's and VIEW's real controls (review of #1137): a phone on its side (568x320, 844x390) in MAIN and in VIEW,
 * a 412x915 phone and a 1280x800 desktop with the placing cards up. The
 * line's own code picks its spot (planLine and readLine, run as they are in the page); then, for one line of words and
 * for two, the drawn words cover no control and their top edge stands at least LINE_CLEAR below the screen's middle
 * (on a phone on its side, where nothing fits there, LINE_CLEAR beside the cross), never on the cards, and show whole.
 * With the cards up and no room outside them the words are held; the cards close, and they are placed then.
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
import { layoutBrowser } from '../../test/layoutBrowser'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
// The old dock only where the app keeps it: a short screen on its side (terrain/placingLayout.ts usePlacingLayout,
// '(max-height: 522px) and (orientation: landscape)'). The server cannot ask the screen, so each scene is drawn twice,
// with the one placing layout and with the old dock, and a sideways size is given the old dock's markup.
const dock = vi.hoisted(() => ({ old: false }))
vi.mock('../placingLayout', () => ({ usePlacingLayout: () => !dock.old }))
const sideways = (w: number, h: number): boolean => h <= 522 && w > h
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
import { ScanControls } from '../../hud/ScanControls'
import { ChatDock } from '../../hud/ChatDock'
import { useScan } from '../../store/useScan'
import { TerrainView } from '../TerrainView'
import { HUD_LINE_DECK, HUD_LINE_GAP, HUD_LINE_UNDER, LINE_CLEAR, planLine, readLine } from '../HudLine'
import { useTerrain } from '../../store/useTerrain'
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

/**
 * The top-left stack as App.tsx draws it on a first visit's return (InstrumentStack.tsx groups, each piece's own classes):
 * the chain chip, HYPERSPACE RETRYING (hud/LineScrubber.tsx), a blueprint found (hud/ToastChip.tsx) and the tutorial's
 * prompt (hud/TutorialToast.tsx). They draw over the line, so it stands clear of them (review of #1137 against v2).
 */
const STACK = '<div class="instruments instruments--shown">'
  + '<div class="instruments__group instruments__group--row"><div class="statusrow"><button type="button" class="explorer__toggle explorer__toggle--compact chamfered">CHAIN</button></div></div>'
  + '<div class="instruments__group instruments__group--return"></div>'
  + '<div class="instruments__group instruments__group--status"><div class="explorer linescrub"><button class="hudnotice hudnotice--info chamfered linescrub__chip">HYPERSPACE RETRYING</button></div></div>'
  + '<div class="instruments__group instruments__group--toast">'
  + '<div class="hyperbar hyperbar--found hyperbar--toast hyperbar--buildtoast"><span class="hyperbar__text"><span class="hyperbar__label">BLUEPRINT</span><span class="hyperbar__meta">You found the Compiler blueprint</span></span></div>'
  + '<div class="hyperbar hyperbar--toast hyperbar--buildtoast tutorialtoast"><svg class="lucide lucide-gift toast__build" width="16" height="16" aria-hidden="true"></svg><span class="hyperbar__text" role="status"><span class="hyperbar__meta">Haven\'t finished the tutorial yet? There\'s a treasure chest waiting for you!</span></span><span class="tutorialtoast__acts"><button class="hyperbar__end tutorialtoast__start">START</button><button class="hyperbar__end tutorialtoast__later">LATER</button></span></div>'
  + '</div></div>'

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
  useTerrain.setState({ active: true, loading: false, sheet: false, inventory: inv })
  const main = (): string => [TouchControls, WalkLookSphere, TerrainView].map((c) => renderToString(createElement(c))).join('')
  scenes.main = main()
  // As it comes, without the LOOK ball (a setting, off): the smallest phones have room for the line only so.
  useLayers.setState({ walkLookSphere: false })
  scenes.mainPlain = main()
  useLayers.setState({ walkLookSphere: true })
  // The placing cards up over MAIN.
  useCyberspace.setState({ placeAim: { ...useCyberspace.getState().cursor } })
  useShards.getState().startDeployShard('lantern-1')
  scenes.deck = main() + renderToString(createElement(DeployBar, { pad: true }))
  dock.old = true
  scenes.deckSideways = main() + renderToString(createElement(DeployBar, { pad: true }))
  dock.old = false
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
  // SCAN on in VIEW: its controls in the hotbar's band, the visor, the status line; with the pad folded (App draws no
  // TouchControls), SCAN's own column. Each with the top-left stack's toasts and the tutorial's prompt up.
  useScan.getState().enter()
  if (!useScan.getState().active) throw new Error('SCAN did not come on')
  useScan.getState().setHeight(12)
  scenes.scan = STACK + [TouchControls, ViewHotbar, ChatDock, ScanControls].map((c) => renderToString(createElement(c))).join('')
  scenes.scanFolded = STACK + [ViewHotbar, ChatDock, ScanControls].map((c) => renderToString(createElement(c))).join('')
    + '<button class="chip touchhint" aria-label="Show controls">CONTROLS</button>'
  useScan.getState().exit(true)
  scenes.mainPrompt = STACK + scenes.main
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 90_000)
afterAll(async () => { await browser?.close() })

type Placed = { spot: unknown; steady: boolean; words: string; text: [number, number, number, number]; under: string[]; overDeck: boolean; held: boolean; whole: boolean; vh: number }

async function place(scene: string, w: number, h: number, touch: boolean, shot: string | null): Promise<Placed[]> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(scenes[scene === 'deck' && sideways(w, h) ? 'deckSideways' : scene]!))
  // The line's own code, as it is: planLine and readLine, run in the page.
  await tab.addScriptTag({ content: `window.__plan = ${planLine.toString()};\nwindow.__read = ${readLine.toString()};` })
  const out: Placed[] = []
  for (const words of [ONE, TWO]) {
    out.push(await tab.evaluate(({ words, html, main, sel, gap }) => {
      document.querySelector('.hudline')?.remove()
      const app = document.querySelector('.app')!
      const before = app.innerHTML
      app.insertAdjacentHTML('beforeend', html)
      const line = app.querySelector('.hudline') as HTMLElement
      const probe = line.querySelector('.hudline__probe') as HTMLElement
      type Spot = { left: number; top: number; width: number; yields?: string[]; small?: boolean }
      const w = window as unknown as { __plan: unknown; __read: (...a: unknown[]) => Spot | 'hold' | null }
      const seen = line.querySelector('.hudline__text:not(.hudline__probe)') as HTMLElement
      // As HudLine draws it: at its spot, a size smaller when asked, what it stands on giving way; held, not drawn.
      const apply = (): Spot | 'hold' | null => {
        const spot = w.__read(document, window, line, probe, w.__plan, sel)
        seen.style.display = spot === 'hold' ? 'none' : ''
        if (spot && spot !== 'hold') Object.assign(line.style, { left: `${spot.left}px`, top: `${spot.top}px`, width: `${spot.width}px`, right: 'auto', bottom: 'auto' })
        const at = spot && spot !== 'hold' ? spot : null
        line.classList.toggle('hudline--small', !!at?.small)
        for (const y of ['steps', 'compass']) line.classList.toggle(`hudline--yield-${y}`, !!at?.yields?.includes(y))
        return spot
      }
      const shown = (n: Element): boolean => { const cs = getComputedStyle(n); const r = n.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 && r.width > 0 && r.height > 0 }
      // Placed, then placed again from where it now stands, as the line measures itself again (it must not drift).
      const first = apply()
      let spot = apply()
      const steady = JSON.stringify(first) === JSON.stringify(spot)
      // Held while the cards are up: the cards close, and the words are placed (and must show whole).
      const held = spot === 'hold'
      const deckEl = [...document.querySelectorAll(sel.deck)].find(shown) ?? null
      // The cards closed, MAIN is back as it was: its own controls, not NUDGE, which only stands there while placing.
      if (held && deckEl) { for (const n of [...app.children]) if (n !== line) n.remove(); app.insertAdjacentHTML('afterbegin', main); spot = apply() }
      const text = seen.getBoundingClientRect()
      const whole = seen.scrollHeight <= seen.clientHeight + 1 && seen.scrollWidth <= seen.clientWidth + 1 && text.height > 0
      const d = held ? null : deckEl?.getBoundingClientRect() ?? null
      const hit = (r: DOMRect, g = 0): boolean => Math.min(text.right, r.right + g) - Math.max(text.left, r.left - g) > 0.5 && Math.min(text.bottom, r.bottom + g) - Math.max(text.top, r.top - g) > 0.5
      const name = (n: Element): string => `${n.getAttribute('aria-label') ?? ((n.textContent ?? '').trim().slice(0, 24) || String(n.getAttribute('class')))} @${Math.round(n.getBoundingClientRect().left)},${Math.round(n.getBoundingClientRect().top)}`
      // Every control drawn, the hotbar too, the top-left stack's plates and toasts and what is in hand (named here, apart
      // from the line's own list, so a piece left out of that list shows), with the gap round it (the line never touches one).
      const under = [...document.querySelectorAll(`${sel.under}, .terrain-hotbar, .instruments :is(.hyperbar, .hudnotice, .hudplate, .chamfered, .statchip), .terrain-held`)].filter((n) => !line.contains(n) && shown(n)).filter((n) => hit(n.getBoundingClientRect(), gap)).map(name)
      const result = {
        spot,
        steady,
        words,
        text: [text.left, text.top, text.right, text.bottom] as [number, number, number, number],
        under,
        // Never in or on the cards (their box, with the gap round it).
        overDeck: !!d && hit(d, gap),
        held,
        whole,
        vh: window.innerHeight,
      }
      if (held && deckEl) app.innerHTML = before
      return result
    }, { words, html: lineHtml(words), main: scenes.main!, sel: { under: HUD_LINE_UNDER, deck: HUD_LINE_DECK }, gap: HUD_LINE_GAP - 0.5 }))
    if (shot) await tab.screenshot({ path: `${shot}-${words === ONE ? 'one' : 'two'}.png` })
  }
  await ctx.close()
  return out
}

/** No control covered, clear of the cross, on the screen, never on the cards; shown whole. */
function clear(p: Placed, w: number): void {
  expect(p.under, `${p.words} ${JSON.stringify(p.spot)} text ${p.text.map(Math.round)} on ${JSON.stringify(p.under)}`).toEqual([])
  expect(p.steady, `${p.words}: placed again, it stays`).toBe(true)
  expect(p.overDeck, `${p.words}: on the cards`).toBe(false)
  expect(p.whole, `${p.words}: shown whole`).toBe(true)
  const under = p.text[1] >= p.vh / 2 + LINE_CLEAR - 0.5
  // A phone on its side with no room under the cut: beside the cross by as much, as the old line stood (review of #1137),
  // or with the cards down and nowhere else, over it by as much.
  const beside = p.vh <= 520 && (p.text[0] >= w / 2 + LINE_CLEAR - 0.5 || p.text[2] <= w / 2 - LINE_CLEAR + 0.5 || p.text[3] <= p.vh / 2 - LINE_CLEAR + 0.5)
  expect(under || beside, `${p.words}: clear of the cross ${p.text.map(Math.round)}`).toBe(true)
  // Upright and on a desktop, always under the cut, the cards up or not.
  if (p.vh > 520) expect(under, `${p.words}: top edge`).toBe(true)
  expect(p.text[0]).toBeGreaterThanOrEqual(0)
  expect(p.text[2], `${p.words} ${JSON.stringify(p.spot)} right edge`).toBeLessThanOrEqual(w)
  expect(p.text[3]).toBeLessThanOrEqual(p.vh)
}

const shotAt = (name: string): string | null => (SHOTS ? `${SHOTS}/line-${name}` : null)

describe.skipIf(!HAVE_CHROMIUM)('the line over the real controls', () => {
  const cases: Array<[string, string, number, number, boolean]> = [
    ['mainPlain', 'main-360x740', 360, 740, true],
    ['mainPlain', 'main-390x844', 390, 844, true],
    ['main', 'main-568x320', 568, 320, true],
    ['main', 'main-844x390', 844, 390, true],
    ['view', 'view-568x320', 568, 320, true],
    ['view', 'view-844x390', 844, 390, true],
    ['deck', 'deck-360x800', 360, 800, true],
    ['deck', 'deck-412x915', 412, 915, true],
    ['deck', 'deck-844x390', 844, 390, true],
    ['deck', 'deck-1280x800', 1280, 800, false],
    // The top-left stack's toasts and the tutorial's prompt up (review of #1137: at 568x320 in SCAN the line slid under
    // them, hidden whole with the pad open, its top lines cut with it folded).
    ['scan', 'scan-stack-568x320', 568, 320, true],
    ['scanFolded', 'scan-folded-stack-568x320', 568, 320, true],
    ['scan', 'scan-stack-844x390', 844, 390, true],
    ['scanFolded', 'scan-folded-stack-844x390', 844, 390, true],
    ['scan', 'scan-stack-412x915', 412, 915, true],
    ['scanFolded', 'scan-folded-stack-412x915', 412, 915, true],
    ['mainPrompt', 'main-stack-568x320', 568, 320, true],
    ['mainPrompt', 'main-stack-640x360', 640, 360, true],
    ['mainPrompt', 'main-stack-844x390', 844, 390, true],
  ]
  for (const [scene, name, w, h, touch] of cases) {
    it(`${name}: covers no control or card, clear of the cross by ${LINE_CLEAR}px or more, whole`, async () => {
      const placed = await place(scene, w, h, touch, shotAt(name))
      for (const p of placed) clear(p, w)
      // The crew hint with the old dock's cards up on an upright phone: no room outside them, so held, then whole once they
      // close (review of #1137, round 3). An upright phone has the one placing layout now, whose smaller cards leave the
      // line room; the rules above (no control or card covered, clear of the cross, whole) hold for it all the same.
    }, 90_000)
  }
})
