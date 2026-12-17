/**
 * placingLayout.test.tsx - the one placing layout on a touch screen (hud/DeployBar.tsx deploybar--placing, styles.css
 * "One placing layout") measured in a real browser with the app's own stylesheet, GO (over MAIN) and VIEW, at 390x844,
 * 360x800, 412x915 and 1014x622 (the owner's window), as the owner asked on 2026-12-11:
 *   5. "MOVE: ... the layout should be 3x2: forward (into screen), up, backward (out of screen), then the next row right
 *      below it: left, down, right" (as VIEW's NUDGE pad): FAR, up and NEAR straight over left, down and right, and past
 *      the tour in NUDGE's swapped places (#1263: up, FAR, down over left, NEAR, right); in VIEW
 *      the zoom beside the lower row, clear of every arrow; over MAIN the zoom hidden in its place;
 *   6. "Keep the place card categories as small icon buttons along the top": the pager one row of small icons over
 *      the cards, never the wide two-column list of names;
 *   8. "the hide button should be 3/4 and the cancel button should be 1/4 in terms of size on the right hand side";
 *   9. "We don't need the 'away from avatar' text+count": none on the MOVE card.
 *
 * The markup is the app's own, drawn on the server (no touch screen there, so the placing layout's class is put on the
 * bar in the page, as DeployBar puts it on a touch screen). Nothing is fetched. Skipped, saying so, where Playwright's
 * Chromium is not installed.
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
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
vi.mock('../../terrain/HeldCharge', async (o) => ({ ...(await o<typeof import('../../terrain/HeldCharge')>()), HeldCharge: () => null }))
// A touch screen, as the placing layout needs (terrain/TerrainDock.tsx usePlacingLayout): BAG and GO/VIEW drawn over the cards.
vi.mock('../../terrain/TerrainDock', async (o) => ({ ...(await o<typeof import('../../terrain/TerrainDock')>()), usePlacingLayout: () => true }))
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
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { emptyInventory } from '../../lib/terrain/terrainDb'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('placingLayout: Playwright Chromium is not installed here; the placing layout test is skipped')

const page = (body: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:#03070c}</style></head><body><div class="app">${body}</div></body></html>`

let browser: Browser | null = null
const scenes: Record<'main' | 'view' | 'chest', string> = { main: '', view: '', chest: '' }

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
  useShards.getState().cancelDeploy()
  // HIDE CHEST over MAIN, as the bag's MAKE lines it up (the owner's screenshot, 2026-12-17).
  useCyberspace.setState({ placeAim: { x: p.x + 3n, y: p.y, z: p.z } })
  useShards.getState().startPlaceChest(null)
  if (useShards.getState().pending?.type !== 'chest') throw new Error('GO: no chest lined up')
  scenes.chest = [TouchControls, TerrainView].map((c) => renderToString(createElement(c))).join('') + renderToString(createElement(DeployBar, { pad: true }))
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
  useShards.getState().cancelDeploy()
  useBuilder.getState().exit()
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 90_000)
afterAll(async () => { await browser?.close() })

type Box = { name: string; l: number; t: number; r: number; b: number; shown: boolean }

async function measure(scene: keyof typeof scenes, w: number, h: number) {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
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
    }
  })
  await ctx.close()
  return out
}

describe.skipIf(!HAVE_CHROMIUM)('the one placing layout on a touch screen, GO and VIEW', () => {
  const sizes: Array<[number, number]> = [[390, 844], [390, 664], [360, 800], [360, 640], [412, 915], [1014, 622], [1440, 900]]
  for (const scene of ['main', 'view'] as const) {
    for (const [w, h] of sizes) {
      const where = `${scene === 'main' ? 'GO' : 'VIEW'}, ${w}x${h}`
      it(`${where}: MOVE's arrows 3 by 2 as NUDGE's pad, no distance, HIDE 3/4 and CANCEL 1/4, the categories small icons on top`, async () => {
        const m = await measure(scene, w, h)
        // 5. Three on one row, three on the row right under it, column for column. Past the tour (as here) in NUDGE's
        // swapped places (owner, 2026-12-11, #1263: up, FAR, down over left, NEAR, right), so the two pads match; the tour
        // keeps FAR, up, NEAR over left, down, right.
        expect(m.moves.map((k) => k.name)).toEqual(['up', 'away', 'down', 'left', 'toward', 'right'])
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

/**
 * The owner's list for the placing card (2026-12-17), measured in the browser with the app's own stylesheet, HIDE CHEST
 * over MAIN as in his screenshot. With a mouse: a touch screen that also has a keyboard (his), keys printed; with a
 * finger: none.
 *   1. "it's really just the icon centering that is a problem": every category's icon centred in its button, both ways,
 *      within 1px;
 *   2. "PLACE doesn't need a right arrow": none under PLACE CHEST;
 *   3. "PLACE's key hint should be black keycap over the green bg";
 *   4. "CANCEL needs a key, probably ESC, with a keycap hint in white";
 *   6. "Why is the bag icon missing its hint keycap?": BAG's I in its corner, as MAIN's row prints it.
 */
async function measureKeys(w: number, h: number, finger: boolean) {
  const ctx = await browser!.newContext(finger ? { viewport: { width: w, height: h }, hasTouch: true, isMobile: true } : { viewport: { width: w, height: h } })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(scenes.chest))
  const out = await tab.evaluate(() => {
    const rect = (e: Element | null) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 } }
    const key = (sel: string) => {
      const e = document.querySelector(sel)
      if (!e) return null
      const cs = getComputedStyle(e)
      return { shown: cs.display !== 'none' && cs.visibility !== 'hidden', bg: cs.backgroundColor, color: cs.color, border: cs.borderTopColor, borderW: cs.borderTopWidth, font: cs.fontSize, box: rect(e), text: e.textContent }
    }
    const pager = document.querySelector('.deploybar .dcards__pager')!
    const tiles = [...pager.querySelectorAll('.dcards__tile')].map((t) => ({ name: t.getAttribute('aria-label') ?? '', face: rect(t.querySelector('.dcards__face')), icon: rect(t.querySelector('.dcards__face > svg')) }))
    const deploy = document.querySelector('.deploybar__deploy')!
    return {
      verb: (deploy.childNodes[0]?.textContent ?? '').trim(),
      arrows: deploy.querySelectorAll('.go-arrow').length,
      deploy: rect(deploy),
      cancel: rect(document.querySelector('.deploybar__cancel')),
      bag: rect(document.querySelector('.deploybar__over .terraindock__btn--bag')),
      e: key('.deploybar__deploy .terrain-key'),
      esc: key('.deploybar__cancel .terrain-key'),
      i: key('.deploybar__over .terraindock__btn--bag .terrain-key'),
      // The row's own keycap, MAIN's dock BAG I, for the white keycap's look.
      tiles,
    }
  })
  await ctx.close()
  return out
}

describe.skipIf(!HAVE_CHROMIUM)('the placing card: the owner\'s list of 2026-12-17', () => {
  const sizes: Array<[number, number]> = [[1440, 900], [884, 925], [390, 844], [360, 640]]
  for (const finger of [false, true]) {
    for (const [w, h] of sizes) {
      it(`${w}x${h} with a ${finger ? 'finger' : 'mouse'}: icons centred, no arrow, PLACE's E black, CANCEL's ESC white, BAG's I`, async () => {
        const m = await measureKeys(w, h, finger)
        // 1. Each category's icon centred in its button, across and up and down, within 1px.
        expect(m.tiles.length).toBeGreaterThan(3)
        for (const t of m.tiles) {
          expect(t.face && t.icon, t.name).toBeTruthy()
          expect(Math.abs(t.icon!.cx - t.face!.cx), `${t.name} across`).toBeLessThanOrEqual(1)
          expect(Math.abs(t.icon!.cy - t.face!.cy), `${t.name} up and down`).toBeLessThanOrEqual(1)
        }
        // 2. PLACE CHEST, no arrow.
        expect(m.verb).toBe('PLACE CHEST')
        expect(m.arrows).toBe(0)
        if (finger) {
          // No keyboard: no keys printed anywhere on the card.
          for (const k of [m.e, m.esc, m.i]) expect(k?.shown ?? false).toBe(false)
          return
        }
        // 3. A black keycap over the green: black face, white letter and edge.
        expect(m.e?.shown).toBe(true)
        expect(m.e!.text).toBe('E')
        expect(m.e!.bg).toBe('rgb(0, 0, 0)')
        expect(m.e!.color).toBe('rgb(255, 255, 255)')
        expect(m.e!.box!.l >= m.deploy!.l && m.e!.box!.r <= m.deploy!.r && m.e!.box!.t >= m.deploy!.t && m.e!.box!.b <= m.deploy!.b, 'inside PLACE').toBe(true)
        // 4. CANCEL's ESC in white: white letter and edge on the faint face every white keycap in the HUD has (kbd), inside CANCEL.
        expect(m.esc?.shown).toBe(true)
        expect(m.esc!.text).toBe('ESC')
        expect(m.esc!.color).toBe('rgb(255, 255, 255)')
        expect(m.esc!.bg).toBe('rgba(0, 229, 255, 0.06)')
        expect(m.esc!.border).toBe('rgba(255, 255, 255, 0.45)')
        expect(m.esc!.box!.l >= m.cancel!.l && m.esc!.box!.r <= m.cancel!.r && m.esc!.box!.t >= m.cancel!.t && m.esc!.box!.b <= m.cancel!.b, 'inside CANCEL').toBe(true)
        // The three keycaps the one size, as every keycap in the HUD.
        for (const k of [m.e!, m.esc!, m.i!]) expect(k.font, k.text ?? '').toBe('8px')
        // 6. BAG's I in its top right corner, white, as MAIN's row prints it.
        expect(m.i?.shown).toBe(true)
        expect(m.i!.text).toBe('I')
        expect(m.i!.color).toBe('rgb(255, 255, 255)')
        expect(m.i!.border).toBe('rgba(255, 255, 255, 0.45)')
        expect(m.i!.box!.r).toBeLessThanOrEqual(m.bag!.r)
        expect(m.bag!.r - m.i!.box!.r).toBeLessThanOrEqual(4)
        expect(m.i!.box!.t - m.bag!.t).toBeLessThanOrEqual(4)
        expect(m.i!.box!.t).toBeGreaterThanOrEqual(m.bag!.t)
      }, 30_000)
    }
  }
})
