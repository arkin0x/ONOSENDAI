/**
 * hideCardsLayout.test.tsx - the placing cards measured in a real browser with the app's own stylesheet (owner,
 * 2026-12-05: "scan goes away during hide overlay", "shore up extra space under hide overlay", the MOVE card with "all 6
 * degrees of movement like the nudge buttons", and "if i press the person button, the old controls and layout return").
 *
 * The cards up in MAIN (over MAIN, store/mainPlace.ts: TouchControls and TerrainView, the cards docked over the hotbar
 * as DeployBar useMainDock docks them) and in VIEW (VIEW's placing session: TouchControls, ViewHotbar, the fly buttons),
 * a shard lined up, at 412x915, 360x800 and 390x844 with a finger, 844x390, 740x360 and 667x375 with a finger and 1280x800
 * with a mouse; the one placing layout in MAIN on every screen but a short one on its side, which keeps the old dock:
 *   - no SCAN, and VIEW's NUDGE over the hotbar stands down; in the one placing layout the cards' own NUDGE stands at
 *     the left end of the row over them, across from BAG and GO/VIEW, the row's height, on every placement (owner,
 *     2026-12-18: "This nudge button needs to be on the top left of the place panel in any place mode");
 *   - the cards stand the house 8px over what is under them (the hotbar in MAIN, the row in VIEW), 12px at the most;
 *   - the MOVE card is first and holds the six arrows, in NUDGE's order, each at least 36px, inside the card, none over
 *     another, with the zoom (−, the scale, +) under them and the distance; no card spills;
 *   - in VIEW, VIEW stands hidden in its place (it cannot go back with a placement lined up);
 *   - in VIEW the return button stands on the row with its undo arrow; after it (VIEW stays: hideCards.test.tsx) the
 *     same markup is drawn, so the same cards and layout stay.
 *
 * Nothing is fetched: the page is set from a string. With HIDECARDS_SHOTS=1 each case is also saved as a picture in
 * onosendai/hide-cards/shots/layout-*.png. Skipped, saying so, where Playwright's Chromium is not installed.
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
// The old dock only where the app keeps it: a short screen on its side (terrain/placingLayout.ts usePlacingLayout,
// '(max-height: 522px) and (orientation: landscape)'). The server cannot ask the screen, so each scene is drawn twice,
// with the one placing layout and with the old dock, and a sideways size is given the old dock's markup.
const dock = vi.hoisted(() => ({ old: false }))
vi.mock('../../terrain/placingLayout', () => ({ usePlacingLayout: () => !dock.old }))
const sideways = (w: number, h: number): boolean => h <= 522 && w > h
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
// The held things are WebGL canvases of their own: not drawn here.
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
vi.mock('../../terrain/HeldCharge', async (o) => ({ ...(await o<typeof import('../../terrain/HeldCharge')>()), HeldCharge: () => null }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../TouchControls'
import { DeployBar, MAIN_DOCK_GAP, SIDE_DOCK_QUERY } from '../DeployBar'
import { lensShift, uncoveredBand, type Cover, type CoverEdge } from '../../lib/coverBand'
import { ViewFlyButtons } from '../ViewFlyButtons'
import { ViewHotbar } from '../../terrain/Hotbar'
import { TerrainView } from '../../terrain/TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useViewToggle } from '../../store/viewToggle'
import { recall } from '../../store/padMode'
import { endMainPlacing } from '../../store/mainPlace'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory } from '../../lib/terrain/terrainDb'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('hideCardsLayout: Playwright Chromium is not installed here; the placing cards layout test is skipped')
const SHOTS = process.env.HIDECARDS_SHOTS === '1' ? '/data/Sync/agents/claude/onosendai/hide-cards/shots' : null

const page = (body: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)}</style></head><body><div class="app">`
  + '<button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>'
  + `${body}</div></body></html>`

let browser: Browser | null = null
const scenes: Record<'main' | 'view' | 'viewAfterReturn', string> = { main: '', view: '', viewAfterReturn: '' }
/** The same scenes with the old dock, for a short screen on its side. */
const sidewaysScenes: Record<keyof typeof scenes, string> = { main: '', view: '', viewAfterReturn: '' }

beforeAll(async () => {
  await placeSpawn()
  useNewcomer.setState({ record: { seen: [] } })
  useCyberspace.setState({ live: false })
  useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
  const inv = { ...emptyInventory(), counts: { 1: 12, 5: 4 }, hotbar: [1, 5, 0, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard' as const, id: 'lantern-1', name: 'Lantern' }, null, null, null, null, null], slot: 3 }
  // MAIN, walking, the cards up over it at an aim three cells off.
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true, loading: false, sheet: false, inventory: inv })
  const p = useCyberspace.getState().position
  useCyberspace.setState({ placeAim: { x: p.x + 3n, y: p.y, z: p.z } })
  useShards.getState().startDeployShard('lantern-1')
  if (useShards.getState().pending?.type !== 'shard') throw new Error('MAIN: nothing lined up')
  const mainScene = (): string => [TouchControls, TerrainView].map((c) => renderToString(createElement(c))).join('') + renderToString(createElement(DeployBar, { pad: true }))
  scenes.main = mainScene()
  dock.old = true
  sidewaysScenes.main = mainScene()
  dock.old = false
  useShards.getState().cancelDeploy()
  endMainPlacing()
  // VIEW opened from MAIN, the cursor three cells off, the same shard lined up: VIEW's placing session.
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false })
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  const c = useCyberspace.getState().cursor
  useCyberspace.setState({ cursor: { ...c, x: c.x + 3n } })
  useShards.getState().startDeployShard('lantern-1')
  if (!useBuilder.getState().active || !useBuilder.getState().quiet) throw new Error('VIEW: the placement is not a quiet session')
  const view = (): string => [TouchControls, ViewHotbar, ViewFlyButtons].map((k) => renderToString(createElement(k))).join('') + renderToString(createElement(DeployBar, { pad: true }))
  scenes.view = view()
  dock.old = true
  sidewaysScenes.view = view()
  dock.old = false
  // The return button pressed: the ghost home, VIEW and the cards staying.
  recall()
  scenes.viewAfterReturn = view()
  dock.old = true
  sidewaysScenes.viewAfterReturn = view()
  dock.old = false
  useShards.getState().cancelDeploy()
  useBuilder.getState().exit()
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 90_000)
afterAll(async () => { await browser?.close() })

type Box = { name: string; l: number; t: number; r: number; b: number }
type Measured = {
  scan: boolean; nudge: boolean; cardNudge: Box | null; overRow: Box[]; cards: Box | null; under: Box | null; recallIcon: string | null; first: string | null
  moves: Array<Box & { inCard: boolean }>; zoom: Array<Box & { inCard: boolean }>; zoomShown: boolean; nearFar: boolean; viewShown: boolean
  away: boolean; spill: number[]; layout: Box[]; moveCard: Box | null; covers: Cover[]
}

async function measure(scene: keyof typeof scenes, w: number, h: number, touch: boolean, shot: string | null): Promise<Measured> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page((sideways(w, h) ? sidewaysScenes : scenes)[scene]))
  const out = await tab.evaluate(({ main, gap, side }) => {
    const bar = document.querySelector('.deploybar') as HTMLElement | null
    // Over MAIN the cards dock over the hotbar by its measured top, as DeployBar useMainDock docks them.
    if (main && bar) {
      const hot = document.querySelector('.terrainview .terrain-hotbar')!.getBoundingClientRect()
      const bottom = Math.round(window.innerHeight - hot.top + gap)
      bar.style.bottom = `${bottom}px`
      bar.style.setProperty('--main-dock', `${bottom}px`)
    }
    const box = (e: Element, name: string): Box => { const r = e.getBoundingClientRect(); return { name, l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const shown = (e: Element | null): boolean => { if (!e) return false; const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0 }
    const cards = bar ? box(bar, 'the cards') : null
    // What stands under the cards: the hotbar in MAIN, the row in VIEW (the nearest top of anything shown below them).
    let under: Box | null = null
    if (cards) {
      for (const e of document.querySelectorAll('.terrain-hotbar .terrain-slot, .terraindock__btn, .terraindock__plate, .touchops > button, .viewstar, .hamburger-menu')) {
        if (!shown(e)) continue
        const b = box(e, String((e as HTMLElement).className).split(' ')[0])
        if (b.t >= cards.b - 1 && b.r > cards.l && b.l < cards.r && (under === null || b.t < under.t)) under = b
      }
    }
    const first = bar?.querySelector('.dcard')
    const keyBox = (e: Element, name: string) => {
      const c = e.closest('.dcard')!.getBoundingClientRect(); const r = e.getBoundingClientRect()
      return { ...box(e, name), inCard: r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5 }
    }
    const moves = [...(bar?.querySelectorAll('.dmove__key[data-cell]') ?? [])].map((e) => keyBox(e, `arrow ${(e as HTMLElement).dataset.cell}`))
    const zoom = [...(bar?.querySelectorAll('.dmove__zoom') ?? [])].map((e) => keyBox(e, `zoom ${(e as HTMLElement).getAttribute('aria-label')}`))
    const reach = bar?.querySelector('.dcard--moves')
    return {
      scan: shown(document.querySelector('.scanvisor')),
      // VIEW's own NUDGE, over its hotbar; the cards' is in the row over them (hud/PlaceNudge.tsx).
      nudge: [...document.querySelectorAll('.nudgebtn')].some((e) => !e.closest('.deploybar__over') && shown(e)),
      cardNudge: (() => { const e = document.querySelector('.deploybar__over .nudgebtn'); return e && shown(e) ? box(e, 'NUDGE') : null })(),
      overRow: [...document.querySelectorAll('.deploybar__over > button')].filter(shown).map((e) => box(e, (e as HTMLElement).classList.contains('nudgebtn') ? 'NUDGE' : (e as HTMLElement).classList.contains('terraindock__btn--view') ? 'GO/VIEW' : 'BAG')),
      cards,
      under,
      recallIcon: document.querySelector('.touchops__cancel svg')?.getAttribute('class') ?? null,
      first: first?.getAttribute('aria-label') ?? null,
      moves,
      zoom,
      zoomShown: shown(reach?.querySelector('.dmove__zoom') ?? null),
      nearFar: !!reach?.querySelector('.dmove__near, .dmove__far'),
      viewShown: shown(document.querySelector('.touchops__commit.is-view')),
      away: /AWAY|from your avatar/.test(reach?.textContent ?? ''),
      // How far each card's parts run past its own clipped box.
      spill: [...(bar?.querySelectorAll('.dcard') ?? [])].map((c) => { const r = c.getBoundingClientRect(); return Math.max(0, ...[...c.querySelectorAll('*')].filter((k) => k.getBoundingClientRect().height > 0 && getComputedStyle(k).display !== 'none').map((k) => k.getBoundingClientRect().bottom - r.bottom)) }),
      moveCard: reach ? box(reach, 'the MOVE card') : null,
      // What BUILD's framing reads (hooks/useCover): the cards, from the left when docked there (DeployBar
      // SIDE_DOCK_QUERY) or else from below, and the pad and the row's buttons from below, as they stand.
      covers: [
        ...(bar ? [{ edge: (matchMedia(side).matches ? 'left' : 'bottom') as CoverEdge, box: (() => { const r = bar.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })() }] : []),
        ...[...document.querySelectorAll('.touchpad, .touchops')].filter(shown).map((e) => { const r = e.getBoundingClientRect(); return { edge: 'bottom' as CoverEdge, box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } } }),
      ],
      // The whole layout, to compare after the return button. RECALL stands in VIEW's slot while the cursor is off you,
      // and VIEW is back in it after (owner, 2026-12-07, item 20): one slot, by either name.
      // Laid out, shown or hidden in its place (RECALL goes hidden once the cursor is home), so a box that moves shows.
      layout: [...document.querySelectorAll('.deploybar, .dcard--moves, .touchops > button, .terraindock__plate, .terrain-slot')].filter((e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0 }).map((e) => box(e, e.matches('.touchops__recall, .touchops__commit') ? 'VIEW\'s slot' : String((e as HTMLElement).className).split(' ')[0])),
    }
  }, { main: scene === 'main', gap: MAIN_DOCK_GAP, side: SIDE_DOCK_QUERY })
  if (shot) { mkdirSync(SHOTS!, { recursive: true }); await tab.screenshot({ path: `${SHOTS}/layout-${shot}.png` }) }
  await ctx.close()
  return out
}

/** Each pair of boxes that overlap by more than a hairline. */
function overlaps(boxes: Box[]): string[] {
  const out: string[] = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5) out.push(`${a.name} x ${b.name}`)
    }
  }
  return out
}

describe.skipIf(!HAVE_CHROMIUM)('the placing cards in a real browser, in MAIN and in VIEW', () => {
  const sizes: Array<[string, number, number, boolean]> = [
    ['412x915 touch', 412, 915, true],
    ['360x800 touch', 360, 800, true],
    ['390x844 touch', 390, 844, true],
    ['844x390 touch', 844, 390, true],
    ['740x360 touch', 740, 360, true],
    ['667x375 touch', 667, 375, true],
    ['1280x800 mouse', 1280, 800, false],
  ]
  for (const scene of ['main', 'view'] as const) {
    for (const [name, w, h, touch] of sizes) {
      it(`${scene.toUpperCase()}, ${name}: no SCAN, no NUDGE, the cards just over the ${scene === 'main' ? 'hotbar' : 'row'}, MOVE first with its six arrows whole`, async () => {
        const m = await measure(scene, w, h, touch, SHOTS ? `${scene}-${w}x${h}` : null)
        expect(m.scan, 'SCAN').toBe(false)
        expect(m.nudge, 'VIEW\'s NUDGE').toBe(false)
        expect(m.cards).not.toBeNull()
        // The cards' NUDGE, in MAIN and in VIEW alike: at the left end of the row over the cards, BAG and GO/VIEW at its
        // right end, the row's height, 6px over the cards, none over another. The old dock (a short screen on its side)
        // has none.
        if (sideways(w, h)) expect(m.cardNudge, 'no NUDGE on the old dock').toBeNull()
        else {
          const n = m.cardNudge!
          expect(n, 'the cards\' NUDGE').not.toBeNull()
          expect(m.overRow.map((b) => b.name)).toEqual(['NUDGE', 'BAG', 'GO/VIEW'])
          expect(Math.abs(n.l - m.cards!.l), 'NUDGE at the cards\' left').toBeLessThanOrEqual(1)
          expect(Math.abs(m.overRow[2].r - m.cards!.r), 'GO/VIEW at the cards\' right').toBeLessThanOrEqual(1)
          expect(n.b - n.t, 'NUDGE tall').toBeGreaterThanOrEqual(42)
          expect(n.r - n.l, 'NUDGE wide').toBeGreaterThanOrEqual(84)
          expect(Math.abs(m.cards!.t - n.b - 6), 'NUDGE 6px over the cards').toBeLessThanOrEqual(1)
          expect(overlaps(m.overRow)).toEqual([])
          for (const b of m.overRow) expect(Math.abs(b.t - n.t), `${b.name} in NUDGE's row`).toBeLessThanOrEqual(0.5)
        }
        expect(m.under, 'something under the cards').not.toBeNull()
        const gap = m.under!.t - m.cards!.b
        expect(gap, `the gap over ${m.under!.name}`).toBeGreaterThanOrEqual(4)
        expect(gap, `the gap over ${m.under!.name}`).toBeLessThanOrEqual(12)
        expect(m.cards!.l).toBeGreaterThanOrEqual(-0.5)
        expect(m.cards!.r).toBeLessThanOrEqual(w + 0.5)
        // Clear of the toast at the top left (80px) and inside the screen.
        expect(m.cards!.t, 'the cards\' top').toBeGreaterThanOrEqual(80)
        expect(m.first).toMatch(/^MOVE, 1 of /)
        expect(m.moves.map((x) => x.name)).toEqual(['away', 'up', 'toward', 'left', 'down', 'right'].map((c) => `arrow ${c}`))
        for (const k of m.moves) {
          expect(k.inCard, `${k.name} inside the card`).toBe(true)
          expect(k.r - k.l, `${k.name} wide`).toBeGreaterThanOrEqual(36)
          expect(k.b - k.t, `${k.name} tall`).toBeGreaterThanOrEqual(36)
        }
        expect(overlaps(m.moves)).toEqual([])
        // One 3 by 2 pad, as NUDGE's (re-review of #1149), on every card, a short one too (owner, 2026-12-11: "the
        // layout should be 3x2 ... please just make it how it was"): FAR, up and NEAR straight over left, down and
        // right, the gap between the rows the gap between the columns, within 2px.
        const [away, up, toward, left, down, right] = m.moves
        const colGap = up.l - away.r
        expect(left.t, 'left, down and right under FAR, up and NEAR').toBeGreaterThan(away.b)
        for (const [a, b] of [[away, up], [up, toward], [left, down], [down, right]]) expect(Math.abs(a.t - b.t), `${a.name} and ${b.name} in one row`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(away.l - left.l), 'FAR over left').toBeLessThanOrEqual(2)
        expect(Math.abs(up.l - down.l), 'up over down').toBeLessThanOrEqual(2)
        expect(Math.abs(toward.l - right.l), 'NEAR over right').toBeLessThanOrEqual(2)
        expect(Math.abs((left.t - away.b) - colGap), `the rows ${Math.round(left.t - away.b)}px apart, the columns ${Math.round(colGap)}px`).toBeLessThanOrEqual(2)
        expect(m.nearFar, 'NEAR and FAR gone').toBe(false)
        // No distance from your avatar (owner, 2026-12-11: "that is useless").
        expect(m.away, 'no distance').toBe(false)
        // The zoom, +, the scale and − (NUDGE's order), whole inside the card, a finger's size, under the arrows (or beside the lower
        // row, on a short card), clear of every arrow.
        expect(m.zoom.map((z) => z.name)).toEqual(['zoom Coarser scale', 'zoom Scale 2^0. Reset to 2^0', 'zoom Finer scale'])
        const arrowsEnd = Math.max(...m.moves.map((k) => k.r)), arrowsBottom = Math.max(...m.moves.map((k) => k.b))
        for (const z of m.zoom) {
          expect(z.inCard, `${z.name} inside the card`).toBe(true)
          expect(z.r - z.l, `${z.name} wide`).toBeGreaterThanOrEqual(36)
          expect(z.b - z.t, `${z.name} tall`).toBeGreaterThanOrEqual(24)
          expect(z.t >= arrowsBottom - 0.5 || z.l >= arrowsEnd - 0.5, `${z.name} under or after the arrows`).toBe(true)
        }
        expect(overlaps([...m.moves, ...m.zoom])).toEqual([])
        if (scene === 'view') expect(m.viewShown, 'VIEW hidden over the cards').toBe(false)
        // Over MAIN, which stays at 2^0, the zoom keeps its place, hidden (review: + there changed MAIN's scale).
        expect(m.zoomShown, 'the zoom shown').toBe(scene === 'view')
        for (const s of m.spill) expect(s, 'nothing clipped under a card').toBeLessThanOrEqual(1)
        if (scene === 'view') expect(m.recallIcon ?? '', 'the return button wears the undo arrow').toContain('lucide-undo')
        // The MOVE card whole inside the cards.
        expect(m.moveCard!.b, 'the MOVE card inside the cards').toBeLessThanOrEqual(m.cards!.b + 0.5)
        // Where the ghost is on screen: over MAIN at the cross, the middle of the screen (first person); in VIEW where
        // BUILD's framing puts it, the middle of the scene left uncovered (lib/coverBand.ts, from the covers as they
        // stand). Never under the cards: 8px clear of the cross, 24px of the ghost about VIEW's cursor.
        const ghost = scene === 'main' ? { x: w / 2, y: h / 2 } : (() => { const band = uncoveredBand(w, h, m.covers); const sh = lensShift(w, h, band); return { x: w / 2 - sh.x, y: h / 2 - sh.y } })()
        const c = m.cards!
        const k = scene === 'main' ? 8 : 24
        const under = ghost.x > c.l - k && ghost.x < c.r + k && ghost.y > c.t - k && ghost.y < c.b + k
        expect(under, `the ghost at ${Math.round(ghost.x)},${Math.round(ghost.y)} under the cards ${Math.round(c.l)}..${Math.round(c.r)} x ${Math.round(c.t)}..${Math.round(c.b)}`).toBe(false)
      }, 30_000)
    }
  }
  for (const [name, w, h, touch] of sizes) {
    it(`VIEW, ${name}: the return button keeps the same cards and the same layout`, async () => {
      const before = await measure('view', w, h, touch, null)
      const after = await measure('viewAfterReturn', w, h, touch, SHOTS ? `view-${w}x${h}-after-return` : null)
      expect(after.layout).toEqual(before.layout)
      expect(after.nudge || after.scan).toBe(false)
      expect(after.overRow).toEqual(before.overRow)
    }, 30_000)
  }
})
