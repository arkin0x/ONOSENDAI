/**
 * placingLayout.test.tsx - the one placing layout on every screen (hud/DeployBar.tsx deploybar--placing, styles.css
 * "One placing layout") measured in a real browser with the app's own stylesheet, GO (over MAIN) and VIEW, at 390x844,
 * 360x800, 412x915 and 1014x622 (the owner's window), as the owner asked on 2026-12-11:
 *   5. "MOVE: ... the layout should be 3x2: forward (into screen), up, backward (out of screen), then the next row right
 *      below it: left, down, right" (as VIEW's NUDGE pad): FAR, up and NEAR straight over left, down and right, past
 *      the tour too (owner, 2026-12-19, #1263's swap undone); in VIEW
 *      the zoom beside the lower row, clear of every arrow; over MAIN the zoom hidden in its place;
 *   6. "Keep the place card categories as small icon buttons along the top": the pager one row of small icons over
 *      the cards, never the wide two-column list of names;
 *   8. "the hide button should be 3/4 and the cancel button should be 1/4 in terms of size on the right hand side";
 *   9. "We don't need the 'away from avatar' text+count": none on the MOVE card.
 *
 * The markup is the app's own, drawn on the server, which has the placing layout as every screen does but a short one on
 * its side (terrain/TerrainDock.tsx usePlacingLayout); the detailed checks also put the class on the bar in the page, so
 * they measure it whatever the markup says. Nothing is fetched. Skipped, saying so, where Playwright's Chromium is not
 * installed.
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
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
vi.mock('../../terrain/HeldCharge', async (o) => ({ ...(await o<typeof import('../../terrain/HeldCharge')>()), HeldCharge: () => null }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../TouchControls'
import { DeployBar } from '../DeployBar'
import { ViewHotbar } from '../../terrain/Hotbar'
import { TerrainView } from '../../terrain/TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useWorkshop } from '../../store/useWorkshop'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useViewToggle } from '../../store/viewToggle'
import { endMainPlacing } from '../../store/mainPlace'
import { useHotbarReturn } from '../../store/hotbarPlace'
import { useNudge } from '../../store/nudge'
import { MenuButton } from '../MenuButton'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory } from '../../lib/terrain/terrainDb'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('placingLayout: Playwright Chromium is not installed here; the placing layout test is skipped')

const page = (body: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:#03070c}</style></head><body><div class="app">${body}</div></body></html>`

let browser: Browser | null = null
/** The cards alone (the bar and the row over it, NUDGE's pad in it), NUDGE shut and open, in GO and in VIEW. */
const cardsOnly: Record<string, string> = {}
const cardsNow = (): string => renderToString(createElement(DeployBar, { pad: true }))
const withNudge = (open: boolean): string => { useNudge.setState({ open }); try { return cardsNow() } finally { useNudge.setState({ open: false }) } }
const scenes: Record<'main' | 'view' | 'viewBar', string> = { main: '', view: '', viewBar: '' }

beforeAll(async () => {
  await placeSpawn()
  useNewcomer.setState({ record: { seen: [] } })
  useCyberspace.setState({ live: false })
  useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
  const inv = { ...emptyInventory(), counts: { 1: 12, 5: 4 }, hotbar: [1, 5, 0, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard' as const, id: 'lantern-1', name: 'Lantern' }, null, null, null, null, null], slot: 3 }
  // GO: MAIN, walking, the cards up over it at an aim three cells off.
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true, loading: false, sheet: false, inventory: inv })
  const p = useCyberspace.getState().position
  useCyberspace.setState({ placeAim: { x: p.x + 3n, y: p.y, z: p.z } })
  useShards.getState().startDeployShard('lantern-1')
  if (useShards.getState().pending?.type !== 'shard') throw new Error('GO: nothing lined up')
  scenes.main = [TouchControls, TerrainView].map((c) => renderToString(createElement(c))).join('') + renderToString(createElement(DeployBar, { pad: true }))
  cardsOnly['GO, NUDGE shut'] = withNudge(false)
  cardsOnly['GO, NUDGE open'] = withNudge(true)
  useShards.getState().cancelDeploy()
  endMainPlacing()
  // VIEW opened from MAIN, the cursor three cells off, the same shard lined up: VIEW's placing session, its hotbar up.
  useTerrain.setState({ active: false })
  useCyberspace.setState({ walking: false })
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  const c = useCyberspace.getState().cursor
  useCyberspace.setState({ cursor: { ...c, x: c.x + 3n } })
  useShards.getState().startDeployShard('lantern-1')
  if (!useBuilder.getState().active) throw new Error('VIEW: no placing session')
  scenes.view = [TouchControls, ViewHotbar].map((k) => renderToString(createElement(k))).join('') + renderToString(createElement(DeployBar, { pad: true }))
  cardsOnly['VIEW, NUDGE shut'] = withNudge(false)
  cardsOnly['VIEW, NUDGE open'] = withNudge(true)
  // The same, lined up from VIEW's hotbar (PLACE HERE, store/hotbarPlace.ts), where the placing layout is VIEW's too.
  useHotbarReturn.setState({ on: true })
  scenes.viewBar = [TouchControls, ViewHotbar].map((k) => renderToString(createElement(k))).join('') + renderToString(createElement(DeployBar, { pad: true }))
  useHotbarReturn.setState({ on: false })
  useShards.getState().cancelDeploy()
  useBuilder.getState().exit()
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 90_000)
afterAll(async () => { await browser?.close() })

type Box = { name: string; l: number; t: number; r: number; b: number; shown: boolean }

async function measure(scene: keyof typeof scenes, w: number, h: number, touch = true) {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(scenes[scene]))
  const out = await tab.evaluate(() => {
    const bar = document.querySelector('.deploybar') as HTMLElement
    bar.classList.add('deploybar--placing')
    const box = (e: Element, name: string): Box => {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e)
      return { name, l: r.left, t: r.top, r: r.right, b: r.bottom, shown: cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 }
    }
    const reach = bar.querySelector('.dcard--moves')!
    const pager = bar.querySelector('.dcards__pager')!
    return {
      bar: box(bar, 'cards'),
      card: box(reach, 'MOVE card'),
      moves: [...reach.querySelectorAll('.dmove__key[data-cell]')].map((e) => box(e, (e as HTMLElement).dataset.cell!)),
      zoom: [...reach.querySelectorAll('.dmove__zoom')].map((e) => ({ ...box(e, e.getAttribute('aria-label') ?? ''), font: parseFloat(getComputedStyle(e).fontSize) })),
      words: (reach as HTMLElement).innerText ?? '',
      // How far each card's content runs past its height (no card scrolls: owner, 2026-12-11).
      spill: [...bar.querySelectorAll('.dcards__track > .dcard')].map((e) => ({ name: e.className, by: e.scrollHeight - e.clientHeight })),
      face: box(pager.querySelector('.dcards__tile .dcards__face')!, 'first face'),
      hide: box(bar.querySelector('.deploybar__deploy')!, 'HIDE'),
      cancel: box(bar.querySelector('.deploybar__cancel')!, 'CANCEL'),
      // How far HIDE's and CANCEL's words run past their buttons' width (none is cut off in the narrow column).
      sideSpill: ['.deploybar__deploy', '.deploybar__cancel'].map((sel) => { const e = bar.querySelector(sel)!; return e.scrollWidth - e.clientWidth }),
      pager: box(pager, 'pager'),
      track: box(bar.querySelector('.dcards__track')!, 'track'),
      tiles: [...pager.querySelectorAll('.dcards__tile')].map((e) => box(e, e.getAttribute('aria-label') ?? '')),
      names: [...pager.querySelectorAll('.dcards__tile-name')].filter((e) => getComputedStyle(e).display !== 'none').length,
      // PLACE's key on HIDE (E in GO, SPACE in VIEW), a desktop's (styles.css .deploybar__deploy .terrain-key), and how far its words run past HIDE.
      key: (() => { const k = bar.querySelector('.deploybar__deploy .terrain-key--desktop'); return k ? box(k, k.textContent ?? '') : null })(),
      // The hotbar under the cards (MAIN's or VIEW's, whichever is shown), its slots' tops with it.
      hotbar: (() => {
        const shown = [...document.querySelectorAll('.terrain-hotbar')].map((e) => box(e, 'hotbar')).filter((b) => b.shown)
        if (shown.length === 0) return null
        const slots = [...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((e) => box(e, 'slot')).filter((b) => b.shown)
        const top = Math.min(...shown.map((b) => b.t), ...slots.map((b) => b.t))
        return { ...shown[0], t: top }
      })(),
    }
  })
  await ctx.close()
  return out
}

describe.skipIf(!HAVE_CHROMIUM)('the one placing layout on a touch screen, GO and VIEW', () => {
  // [width, height, a finger]: the owner's 858x772 window with a mouse too (owner, 2026-12-18), where the column carries
  // PLACE's E key.
  const sizes: Array<[number, number, boolean]> = [[390, 844, true], [390, 664, true], [360, 800, true], [360, 640, true], [412, 915, true], [1014, 622, true], [1440, 900, true], [858, 772, false]]
  for (const scene of ['main', 'view'] as const) {
    for (const [w, h, touch] of sizes) {
      const where = `${scene === 'main' ? 'GO' : 'VIEW'}, ${w}x${h}${touch ? '' : ' with a mouse'}`
      it(`${where}: MOVE's arrows 3 by 2 as NUDGE's pad, no distance, HIDE 3/4 and CANCEL 1/4, the categories small icons on top`, async () => {
        const m = await measure(scene, w, h, touch)
        // 5. Three on one row, three on the row right under it, column for column, in NUDGE's places: FAR, up, NEAR over
        // left, down, right, past the tour (as here) as on the tour (owner, 2026-12-19, #1263's swap undone).
        expect(m.moves.map((k) => k.name)).toEqual(['away', 'up', 'toward', 'left', 'down', 'right'])
        const [t1, t2, t3, b1, b2, b3] = m.moves
        for (const k of m.moves) {
          expect(k.shown, k.name).toBe(true)
          expect(k.r - k.l, `${k.name} wide`).toBeGreaterThanOrEqual(34)
          expect(k.b - k.t, `${k.name} tall`).toBeGreaterThanOrEqual(30)
          expect(k.l >= m.card.l - 0.5 && k.r <= m.card.r + 0.5 && k.t >= m.card.t - 0.5 && k.b <= m.card.b + 0.5, `${k.name} inside the card`).toBe(true)
        }
        for (const k of [t2, t3]) expect(Math.abs(k.t - t1.t), `${k.name} on the top row`).toBeLessThanOrEqual(1)
        for (const k of [b2, b3]) expect(Math.abs(k.t - b1.t), `${k.name} on the lower row`).toBeLessThanOrEqual(1)
        expect(t1.r).toBeLessThan(t2.l + 0.5)
        expect(t2.r).toBeLessThan(t3.l + 0.5)
        expect(b1.t, 'the lower row under the top one').toBeGreaterThanOrEqual(t1.b - 0.5)
        expect(b1.t - t1.b, 'right below it').toBeLessThanOrEqual(8)
        for (const [a, b] of [[t1, b1], [t2, b2], [t3, b3]]) expect(Math.abs(a.l - b.l), `${a.name} over ${b.name}`).toBeLessThanOrEqual(1)
        // The zoom (owner, 2026-12-11: "+/scale/-", "in their own column to the right of the original 6 buttons"): in
        // VIEW a column of its own right of the arrows, +, the scale and − top to bottom, as tall as the two rows; over
        // MAIN hidden in its place.
        expect(m.zoom.map((z) => z.name)).toEqual(['Coarser scale', 'Scale 2^0. Reset to 2^0', 'Finer scale'])
        for (const [i, z] of m.zoom.entries()) {
          expect(z.shown, `${z.name} shown`).toBe(scene === 'view')
          expect(z.l, `${z.name} right of the arrows`).toBeGreaterThanOrEqual(t3.r - 0.5)
          expect(z.r, `${z.name} inside the card`).toBeLessThanOrEqual(m.card.r + 0.5)
          expect(z.b - z.t, `${z.name} a finger's size`).toBeGreaterThanOrEqual(24)
          expect(z.font, `${z.name}'s glyph not shrunk`).toBeGreaterThanOrEqual(13)
          if (i > 0) {
            expect(z.t, `${z.name} under ${m.zoom[i - 1].name}`).toBeGreaterThanOrEqual(m.zoom[i - 1].b - 0.5)
            expect(Math.abs(z.l - m.zoom[0].l), `${z.name} in the one column`).toBeLessThanOrEqual(0.5)
          }
        }
        expect(m.zoom[0].t, 'the column from the top row').toBeGreaterThanOrEqual(t1.t - 1)
        expect(m.zoom[2].b, 'to the lower row').toBeLessThanOrEqual(b3.b + 1)
        // Nothing but the arrows on MOVE (owner: "the only thing that needs to be on this card is the arrow controls"):
        // no name, no count, no distance. And no extra space under them (owner: "shore this up").
        expect(m.words.replace(/\s+/g, ' ')).not.toMatch(/MOVE|AWAY|GIBSON|from your avatar|\d+\s*\/\s*\d+/i)
        expect(m.card.b - Math.max(b1.b, b2.b, b3.b), 'no extra space under the arrows').toBeLessThanOrEqual(8)
        expect(t1.t - m.card.t, 'none over them').toBeLessThanOrEqual(8)
        // No card scrolls: every card's content inside its height.
        for (const c of m.spill) expect(c.by, `${c.name} runs past its height`).toBeLessThanOrEqual(1)
        // The categories flush with the cards' left edge (owner: "it should be flush with the left side").
        expect(Math.abs(m.face.l - m.track.l), 'MOVE\'s category flush left').toBeLessThanOrEqual(1)
        // 8. HIDE three quarters of the column, CANCEL a quarter, one over the other.
        const hide = m.hide.b - m.hide.t, cancel = m.cancel.b - m.cancel.t
        expect(Math.abs(m.hide.l - m.cancel.l)).toBeLessThanOrEqual(1)
        expect(m.hide.l, 'HIDE and CANCEL in the column on the right of the cards').toBeGreaterThanOrEqual(m.track.r - 0.5)
        expect(m.hide.t, 'from the top of the panel').toBeLessThanOrEqual(m.pager.t + 0.5)
        expect(m.cancel.t).toBeGreaterThanOrEqual(m.hide.b - 0.5)
        // A quarter, or 30px where the column is too short for a quarter to take a finger (a screen on its side).
        expect(Math.abs(cancel - Math.max(30, (hide + cancel) / 4)), `HIDE ${Math.round(hide)}px, CANCEL ${Math.round(cancel)}px`).toBeLessThanOrEqual(1)
        expect(hide, 'HIDE the larger').toBeGreaterThan(cancel)
        // The column only as wide as CANCEL needs (owner, 2026-12-13: "a bit wider than necessary ... UI space is at a
        // premium on mobile"): 66px on every screen (it was 92px, 74px at 360 wide), a finger's width, nothing cut off,
        // and the width it gave up the cards' on its left, the usual 8px between.
        for (const b of [m.hide, m.cancel]) expect(b.r - b.l, `${b.name} ${Math.round(b.r - b.l)}px wide`).toBeCloseTo(66, 0)
        expect(m.cancel.r - m.cancel.l, 'a finger wide').toBeGreaterThanOrEqual(44)
        for (const by of m.sideSpill) expect(by, 'HIDE and CANCEL say all their words').toBeLessThanOrEqual(0)
        expect(m.hide.l - m.track.r, 'the cards up to the column').toBeLessThanOrEqual(8.5)
        // A desktop's key on HIDE, whole inside it in the 66px column; a finger's screen prints none.
        if (!touch) expect(m.key?.shown && m.key.name).toBe(scene === 'main' ? 'E' : 'SPACE')
        if (!touch && m.key?.shown) {
          expect(m.key.l >= m.hide.l - 0.5 && m.key.r <= m.hide.r + 0.5 && m.key.t >= m.hide.t - 0.5 && m.key.b <= m.hide.b + 0.5, 'the key inside HIDE').toBe(true)
        }
        if (touch) expect(m.key?.shown ?? false, 'no key on a finger\'s screen').toBe(false)
        // 6. The categories: one row of small icons along the top of the cards, no names, never the two-column list.
        expect(m.pager.shown).toBe(true)
        expect(m.pager.b, 'over the cards').toBeLessThanOrEqual(m.track.t + 0.5)
        expect(m.names, 'no names').toBe(0)
        const shown = m.tiles.filter((t) => t.shown)
        for (const t of shown) {
          expect(t.r - t.l, `${t.name} small`).toBeLessThanOrEqual(44)
          expect(Math.abs(t.t - shown[0].t), `${t.name} on the one row`).toBeLessThanOrEqual(1)
        }
      }, 30_000)
    }
  }
  // The cards stand over the hotbar, never on it (owner's 858x772 window; a 1280x720 laptop): its top at least 4px
  // under the cards' bottom, the two overlapping across. In VIEW placing from its hotbar, where the hotbar stays under the
  // cards (terrain/TerrainDock.tsx useViewBag).
  for (const scene of ['main', 'viewBar'] as const) {
    for (const [w, h] of [[858, 772], [1280, 720]] as const) {
      it(`${scene === 'main' ? 'GO' : 'VIEW'}, ${w}x${h} with a mouse: the cards 4px or more over the hotbar, not on it`, async () => {
        const m = await measure(scene, w, h, false)
        expect(m.hotbar, 'the hotbar shown').not.toBeNull()
        expect(m.hotbar!.t - m.bar.b, `the gap over the hotbar (cards to ${Math.round(m.bar.b)}, hotbar from ${Math.round(m.hotbar!.t)})`).toBeGreaterThanOrEqual(4)
        expect(m.hotbar!.r > m.bar.l && m.hotbar!.l < m.bar.r, 'the hotbar under the cards').toBe(true)
      }, 30_000)
    }
  }
})

/**
 * The layout the owner approved (#1202, carried onto v2 by #1266), pinned on every screen, a desktop with a mouse too
 * (owner, 2026-12-18: "the VIEW/GO toggle is gone, and the bag icon is gone - they were both on top where I wanted
 * them"; of the menu row, "it was supposed to be gone"): BAG and the GO/VIEW toggle over the cards, right-aligned;
 * HIDE over CANCEL in the column right of the cards, never a row over them; the bottom row (menu, star, RECALL) gone
 * while placing; and each category's icon centred in its button (owner, 2026-12-17: "they need to be centered").
 * The bar's placing class comes from the markup itself here (terrain/TerrainDock.tsx usePlacingLayout on a server with
 * no touch screen), never added by the test.
 */
/** The app's MENU button as App draws it, shut: over MAIN on the terrain's row, in VIEW on its own plate. */
const menuButton = (terrainOn: boolean): string => renderToString(createElement(MenuButton, {
  open: false, panelsOpen: false, setPanelsOpen: () => {}, covering: false, terrainOn, noHudNow: false, offerUp: false, spectating: false, veil: '', guard: () => {},
}))

describe.skipIf(!HAVE_CHROMIUM)('the approved placing layout on every screen, GO and VIEW', () => {
  const screens: Array<{ w: number; h: number; touch: boolean }> = [{ w: 858, h: 772, touch: false }, { w: 1440, h: 900, touch: false }, { w: 390, h: 844, touch: true }]
  // VIEW placing from its hotbar, and from anywhere else (the bag, MAKE, a composer, MOVE: owner, 2026-12-18: "PLACE
  // should be the same for all things").
  for (const where of ['main', 'viewBar', 'view'] as const) {
    for (const { w, h, touch } of screens) {
      it(`${where} at ${w}x${h}${touch ? ' (touch)' : ' (mouse)'}: NUDGE top left, BAG and GO/VIEW top right, HIDE and CANCEL on the right, no bottom row, icons centred`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent(page(scenes[where] + menuButton(where === 'main')))
        const m = await tab.evaluate(() => {
          const box = (e: Element | null) => {
            if (!e) return null
            const r = e.getBoundingClientRect(); const cs = getComputedStyle(e)
            let shown = cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0
            for (let p = e.parentElement; shown && p; p = p.parentElement) if (getComputedStyle(p).display === 'none') shown = false
            return { l: r.left, t: r.top, r: r.right, b: r.bottom, shown }
          }
          const bar = document.querySelector('.deploybar')!
          const pager = bar.querySelector('.dcards__pager')!
          return {
            placing: bar.classList.contains('deploybar--placing'),
            bar: box(bar)!,
            over: box(document.querySelector('.deploybar__over')),
            bag: box(document.querySelector('.deploybar__over .terraindock__btn--bag')),
            nudge: box(document.querySelector('.deploybar__over .nudgebtn')),
            viewNudge: [...document.querySelectorAll('.nudgebtn')].filter((e) => !e.closest('.deploybar__over')).map((e) => box(e)!.shown).some(Boolean),
            hotbar: [...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((e) => box(e)!).filter((b) => b.shown).length,
            toggle: box(document.querySelector('.deploybar__over .terraindock__btn--view')),
            hide: box(bar.querySelector('.deploybar__deploy'))!,
            cancel: box(bar.querySelector('.deploybar__cancel'))!,
            track: box(bar.querySelector('.dcards__track'))!,
            pager: box(pager)!,
            row: [...document.querySelectorAll('.terraindock, .viewstar, .touchops__cancel, .hamburger-menu')].map((e) => ({ name: e.className, ...box(e)! })),
            menu: document.querySelectorAll('.hamburger-menu').length,
            // Against the button's own face: MOVE's tile stands flush with the left edge by design (#1266, item 6).
            icons: [...pager.querySelectorAll('.dcards__tile')].map((tile) => {
              const svg = tile.querySelector('.dcards__face svg'); const t = tile.querySelector('.dcards__face')!.getBoundingClientRect(); const i = svg?.getBoundingClientRect()
              return { name: tile.getAttribute('aria-label') ?? '', off: i ? Math.max(Math.abs((i.left + i.right) / 2 - (t.left + t.right) / 2), Math.abs((i.top + i.bottom) / 2 - (t.top + t.bottom) / 2)) : 0 }
            }),
          }
        })
        await ctx.close()
        expect(m.placing, 'the placing layout').toBe(true)
        // BAG and GO/VIEW on top: over the cards, at the bar's right.
        expect(m.over?.shown, 'the row over the cards').toBe(true)
        expect(m.toggle?.shown, 'the GO/VIEW toggle').toBe(true)
        expect(m.bag?.shown, 'the bag button').toBe(true)
        expect(m.over!.b, 'over the cards').toBeLessThanOrEqual(m.bar.t + 1)
        expect(Math.abs(m.over!.r - m.bar.r), 'right-aligned with the cards').toBeLessThanOrEqual(2)
        expect(m.bag!.r, 'BAG left of the toggle').toBeLessThanOrEqual(m.toggle!.l + 0.5)
        // NUDGE at the top left, VIEW's own yellow button (owner, 2026-12-18: "This nudge button needs to be on the top
        // left of the place panel in any place mode/for any place item"), on the row over the cards; VIEW's own NUDGE
        // over its hotbar gone meanwhile.
        expect(m.nudge?.shown, 'the cards\' NUDGE').toBe(true)
        expect(Math.abs(m.nudge!.l - m.bar.l), 'NUDGE at the cards\' left').toBeLessThanOrEqual(2)
        expect(Math.abs(m.nudge!.t - m.toggle!.t), 'NUDGE on the toggle\'s row').toBeLessThanOrEqual(0.5)
        expect(m.nudge!.r, 'NUDGE left of BAG').toBeLessThanOrEqual(m.bag!.l + 0.5)
        expect(m.viewNudge, 'VIEW\'s own NUDGE gone').toBe(false)
        // The hotbar under the cards, wherever the placement came from.
        expect(m.hotbar, 'the hotbar under the cards').toBe(9)
        // HIDE over CANCEL in the column right of the cards, never a row across their top.
        expect(m.hide.l, 'HIDE right of the cards').toBeGreaterThanOrEqual(m.track.r - 0.5)
        expect(m.cancel.l, 'CANCEL right of the cards').toBeGreaterThanOrEqual(m.track.r - 0.5)
        expect(m.hide.b, 'HIDE over CANCEL').toBeLessThanOrEqual(m.cancel.t + 0.5)
        expect(m.hide.l, 'HIDE right of the category row').toBeGreaterThanOrEqual(m.pager.r - 0.5)
        // The bottom row stands down while placing, MENU with it (the app's own button, drawn into the page).
        expect(m.menu, 'MENU in the page').toBe(1)
        for (const e of m.row) expect(e.shown, `${e.name} hidden while placing`).toBe(false)
        // Each category's icon centred in its button.
        expect(m.icons.length).toBeGreaterThan(5)
        for (const i of m.icons) expect(i.off, `${i.name}'s icon centred`).toBeLessThanOrEqual(1)
      }, 60_000)
    }
  }
})

describe('no key printed twice over the cards (review of #1348)', () => {
  // The keys printed on the cards and the row over them: the MOVE card's, the NUDGE pad's, and HIDE's.
  const keys = (html: string): { all: string[]; hide: string | null } => {
    const all = [...html.matchAll(/class="(?:dmove__keyhint|touchpad__keyhint|terrain-key[^"]*)"[^>]*>([^<]+)</g)].map((m) => m[1].trim()).filter(Boolean)
    const hide = /class="deploybar__deploy[^"]*"[\s\S]*?terrain-key[^>]*>([^<]+)</.exec(html.slice(0, html.indexOf('deploybar__cancel')))?.[1] ?? null
    return { all, hide }
  }
  for (const where of ['GO, NUDGE shut', 'GO, NUDGE open', 'VIEW, NUDGE shut', 'VIEW, NUDGE open']) {
    it(`${where}: every printed key once, HIDE's E in GO with NUDGE shut and SPACE in VIEW, where E is a zoom −`, () => {
      const k = keys(cardsOnly[where])
      expect(k.all.length - new Set(k.all).size, `printed twice: ${k.all.join(' ')}`).toBe(0)
      expect(k.hide, 'on HIDE').toBe(where.startsWith('VIEW') ? 'SPACE' : where === 'GO, NUDGE shut' ? 'E' : null)
      // In VIEW E zooms: the MOVE card's − prints it, or the pad's while NUDGE is open.
      if (where.startsWith('VIEW')) expect(k.all).toEqual(expect.arrayContaining(['Q', 'E']))
    })
  }
})

describe('the chat open over a placement', () => {
  it('BAG and the GO/VIEW toggle over the cards go with the rest of the HUD under the chat, never left live over it', () => {
    // styles.css "While the chat is open": one list of what goes. The toggle row stands outside the bar (hud/DeployBar.tsx
    // PlacingTop), above the chat's dock, so it must be named itself (review of #1266).
    const at = CSS.indexOf('.app:has(section.chatdock) :is(')
    expect(at, 'the chat-open rule').toBeGreaterThanOrEqual(0)
    const list = CSS.slice(at, CSS.indexOf(')', CSS.indexOf(':is(', at)))
    expect(list).toContain('.deploybar,')
    expect(list).toContain('.deploybar__over')
  })
})
