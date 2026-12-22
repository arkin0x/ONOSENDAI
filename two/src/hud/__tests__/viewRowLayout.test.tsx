/**
 * viewRowLayout.test.tsx - VIEW's bottom on MAIN's frame (owner, 2026-12-03: "The VIEW mode menu button and
 * everything else is still a totally different layout and totally inconsistent with what I view to be the correct
 * layout in MAIN"), measured in a real browser: VIEW's row (MENU, CHAT and the star's plates, HOP HERE, RECALL, MAIN's
 * BAG, the lit VIEW), NUDGE and SCAN over it, and the hotbar with PLACE HERE, as TouchControls and ViewHotbar draw them with the
 * app's own stylesheet, in headless Chromium at a phone and at desktop widths, with the menu's columns shut and open.
 * Nothing overlaps anything else, and the hotbar stands on the row's columns (at 1280 with the menu open the hotbar sat
 * 10px off the row and PLACE HERE ran toward HOP HERE).
 *
 * The whole bottom is drawn: MENU (App.tsx's button), CHAT, the star and GOAL (ChatDock.tsx, the cursor off your
 * avatar) and the fly buttons (ViewFlyButtons.tsx) as well, at phones upright and on their side, with a finger and with
 * a mouse (a key pressed on a phone, a narrow window), and at 844 to 1920 wide with both menu columns open. MENU, CHAT
 * and the star stand on their own plates (columns 1 to 3); nothing stands under a menu column or off the screen
 * (review of #1109: the fly buttons over NUDGE and slots 1 and 2 at 360 and 412 wide with a mouse, CHAT on MENU's
 * slot at 844x390, PLACE HERE 20px under the right column at 1280 with the menu open). The menu's columns are stood
 * in for as desktopTouchLayout.test.ts does: a .hud__col in the page and --hud-cover-l / --hud-cover-r on the root.
 * Nothing is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import 'fake-indexeddb/auto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// The old placing dock only where the app keeps it: a short screen on its side (terrain/placingLayout.ts
// usePlacingLayout, '(max-height: 522px) and (orientation: landscape)'). The server cannot ask the screen, so the placing
// VIEW is drawn twice, with the one placing layout and with the old dock, and a sideways size is given the old dock's.
const dock = vi.hoisted(() => ({ old: false }))
vi.mock('../../terrain/placingLayout', () => ({ usePlacingLayout: () => !dock.old }))
const sideways = (w: number, h: number): boolean => h <= 522 && w > h
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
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

import { TouchControls } from '../TouchControls'
import { ViewFlyButtons } from '../ViewFlyButtons'
import { ChatDock } from '../ChatDock'
import { ViewHotbar } from '../../terrain/Hotbar'
import { DeployBar } from '../DeployBar'
import { RouteOverlay } from '../RouteOverlay'
import { toggleRoutePlan, useRoutePlan } from '../../store/routePlan'
import { useHopHold } from '../../store/hopHold'
import { useViewFly, viewFollow } from '../../lib/viewFly'
import { fingerInput, setFingerInput } from '../../hooks/useFingerInput'
import { viewDockNow } from '../../hooks/useViewTouch'
import { tapScene, usePad } from '../../store/usePad'
import { useShards } from '../../store/useShards'
import { useBuilder } from '../../store/useBuilder'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { samePosition as samePos, useCyberspace } from '../../store/useCyberspace'
import { useViewToggle, viewSlotRecalls } from '../../store/viewToggle'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { useTerrain } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { withHeld } from '../../lib/terrain/hotbarSlots'
import { useNudge } from '../../store/nudge'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('viewRowLayout: Playwright Chromium is not installed here; the VIEW row layout test is skipped')

/** The menu's columns while open (hooks/useMenuInset.ts sets these on the root), as desktopTouchLayout.test.ts has them. */
const COVER_L = 336
const COVER_R = 316

/** VIEW's bottom as the app draws it, with the menu's columns open or shut. */
function page(markup: string, menu: boolean): string {
  const root = menu ? `--hud-cover-l: ${COVER_L}px; --hud-cover-r: ${COVER_R}px;` : ''
  return `<!doctype html><html style="${root}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${CSS}</style></head>`
    + '<body><div class="app">'
    + (menu ? '<div class="hud hud--menu" style="display:none"><div class="hud__col hud__col--left"></div><div class="hud__col hud__col--right"></div></div>' : '')
    + '<button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>'
    + `${markup}</div></body></html>`
}

type Box = { name: string; l: number; t: number; r: number; b: number }

let browser: Browser | null = null
let markup = ''
/** The same VIEW with the cursor home: HOP HERE and ROUTE hidden in their places, VIEW back in its slot. */
let homeMarkup = ''
/**
 * The same VIEW while placing (#1105's quiet session, store/placeSession.ts), lined up from anywhere: the one placing
 * layout (the cards over the hotbar, NUDGE, BAG and GO/VIEW over them, the row gone), and on a short screen on its side
 * the old dock (the cards over the row, the hotbar down).
 */
let placingMarkup = ''
let placingOldMarkup = ''
/** The same VIEW with NUDGE open: the pad up over NUDGE, the fly buttons gone (owner, 2026-12-11). */
let nudgeMarkup = ''

beforeAll(async () => {
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  // The cursor off your avatar: HOP HERE and RECALL both up, and the star and GOAL beside CHAT.
  const s = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...s.cursor, x: s.cursor.x + 4n } })
  // Past the tour, so a placement is VIEW's quiet session (store/placeSession.ts buildRetired), not BUILD.
  useNewcomer.setState({ record: { seen: [] } })
  // Something VIEW places in the slot chosen, so PLACE HERE shows (it hides with nothing placeable in hand).
  useTerrain.setState({ inventory: withHeld({ ...emptyInventory(), slot: 0 }, { kind: 'item', id: 'k', name: 'Key' }, 0) })
  markup = [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons].map((c) => renderToString(createElement(c))).join('')
  useNudge.setState({ open: true })
  nudgeMarkup = [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons].map((c) => renderToString(createElement(c))).join('')
  useNudge.setState({ open: false })
  const off = useCyberspace.getState().cursor
  useCyberspace.setState({ cursor: { ...useCyberspace.getState().position } })
  homeMarkup = [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons].map((c) => renderToString(createElement(c))).join('')
  useCyberspace.setState({ cursor: off })
  // Not live: the hide stays on this device, so the cards carry LOCAL (the case with the most to show).
  useCyberspace.setState({ live: false })
  useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
  if (!useBuilder.getState().active || !useBuilder.getState().quiet) throw new Error('the placement is not a quiet session')
  // As App.tsx draws it while placing: no ChatDock (`!deploying`), the cards up.
  const placingView = (): string => [TouchControls, ViewHotbar, ViewFlyButtons].map((c) => renderToString(createElement(c))).join('')
    + renderToString(createElement(DeployBar, { pad: true }))
  placingMarkup = placingView()
  dock.old = true
  placingOldMarkup = placingView()
  dock.old = false
  useShards.setState({ pending: null })
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { await browser?.close() })

type Measured = { boxes: Box[]; rowLeft: number; barLeft: number; plates: Record<string, Box | undefined>; cards: { act: Box[]; steps: Box[]; moves: Array<Box & { inCard: boolean; cardH: number }>; eye: Box | null; local: Array<Box & { shown: boolean }>; faces: Array<{ name: string; spill: number; controls: boolean }>; spill: [number, number] } | null }

/** Every part of VIEW's bottom on screen, the row's plates, and the row's and the hotbar's left edges. */
async function measure(width: number, height: number, touch: boolean, menu: boolean, html: string = markup): Promise<Measured> {
  const ctx = await browser!.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  // Nothing leaves the page: it is set from a string.
  await tab.route('**/*', (r) => r.abort())
  await tab.setContent(page(html, menu))
  const out = await tab.evaluate(() => {
    const box = (e: Element, name: string): Box => { const r = e.getBoundingClientRect(); return { name, l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const shown = (e: Element): boolean => getComputedStyle(e).visibility !== 'hidden'
    const pick = (sel: string, name: (e: Element, i: number) => string): Box[] => [...document.querySelectorAll(sel)].filter(shown).map((e, i) => box(e, name(e, i)))
      .filter((x) => x.r > x.l && x.b > x.t)
    const boxes = [
      ...pick('.terrain-viewbar .terrain-slot', (_e, i) => `slot ${i + 1}`),
      ...pick('.terrain-placehere', () => 'PLACE HERE'),
      ...pick('.touchops > button', (e) => String(e.className).split(' ')[0]),
      ...pick('.terraindock__btn--bag', () => 'BAG'),
      ...pick('.nudgebtn', (e) => (e.closest('.deploybar__over') ? 'the cards\' NUDGE' : 'NUDGE')),
      ...pick('.deploybar__over .terraindock__btn--view', () => 'GO/VIEW'),
      ...pick('.scanvisor', () => 'SCAN'),
      ...pick('.flyorb', (e) => String(e.className).split(' ')[1]),
      ...pick('.hamburger-menu', () => 'MENU'),
      ...pick('.chatdock__chip:not(.goalgroup, .starchip, .goalchip)', () => 'CHAT'),
      ...pick('.starchip, .viewstar', () => 'star'),
      ...pick('.goalchip', () => 'GOAL'),
      ...pick('.routebtn', () => 'ROUTE'),
      ...pick('.viewhop', () => 'HOP HERE'),
      ...pick('.deploybar', () => 'the cards'),
    ]
    const plates: Record<string, Box | undefined> = {}
    for (const k of ['menu', 'chat', 'star']) {
      const e = document.querySelector(`.terraindock__plate--${k}`)
      plates[k] = e && shown(e) ? box(e, k) : undefined
    }
    // No row with the controls folded (the item 25 case below): the page's edge stands in.
    const row = (document.querySelector('.terraindock--view') ?? document.body).getBoundingClientRect()
    // No hotbar while placing: its left edge is the row's then, as nothing stands there.
    const bar = document.querySelector('.terrain-viewbar .terrain-slot')?.getBoundingClientRect() ?? row
    // The cards' own buttons (PLACE / HIDE, CANCEL) and how far their content spills past the cards' box (clipped).
    const deck = document.querySelector('.deploybar')
    const cards = deck ? {
      act: [...deck.querySelectorAll('.deploybar__deploy, .deploybar__cancel')].map((e) => box(e, String(e.className).split(' ')[0])),
      steps: [...deck.querySelectorAll('.dcard__step')].map((e) => box(e, 'a step key')),
      // The MOVE card's six arrows (NUDGE's, while it stands down), each in its own card's box: the keys that name a
      // direction, not the zoom's keys under them (#1194).
      moves: [...deck.querySelectorAll('.dmove__key[data-cell]')].map((e) => {
        const c = e.closest('.dcard')!.getBoundingClientRect()
        return { ...box(e, `arrow ${(e as HTMLElement).dataset.cell}`), cardH: c.height, inCard: e.getBoundingClientRect().left >= c.left - 0.5 && e.getBoundingClientRect().right <= c.right + 0.5 && e.getBoundingClientRect().top >= c.top - 0.5 && e.getBoundingClientRect().bottom <= c.bottom + 0.5 }
      }),
      // What is being placed, and LOCAL (nothing published) when it is: drawn, whatever the room (review of #1109, round 8).
      eye: (() => { const e = deck.querySelector('.deploybar__eye'); return e ? box(e, 'the item\'s icon') : null })(),
      local: [...deck.querySelectorAll('.deploybar__local')].map((e) => ({ ...box(e, 'LOCAL'), shown: getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' })),
      // Each card: how far its parts run past its own clipped box (down; its padding may be short a pixel or two, its
      // parts may not), and whether its controls stand inside it.
      faces: [...deck.querySelectorAll('.dcard')].map((c) => {
        const r = c.getBoundingClientRect()
        const ctl = c.querySelector('.dcard__controls')?.getBoundingClientRect()
        return {
          name: c.getAttribute('aria-label') ?? 'a card',
          spill: Math.max(0, ...[...c.children].filter((k) => k.getBoundingClientRect().height > 0).map((k) => k.getBoundingClientRect().bottom - r.bottom)),
          // A card with nothing to press (BAG says where the hide goes) has no controls row.
          controls: !ctl || (ctl.height > 0 && ctl.top >= r.top - 0.5 && ctl.bottom <= r.bottom + 0.5),
        }
      }),
      spill: [deck.scrollWidth - deck.clientWidth, deck.scrollHeight - deck.clientHeight] as [number, number],
    } : null
    return { boxes, rowLeft: row.left, barLeft: bar.left, plates, cards }
  })
  await ctx.close()
  return out
}

/** Each pair of parts that overlap by more than a hairline. */
function overlaps(boxes: Box[]): string[] {
  const out: string[] = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t)
      if (w > 0.5 && h > 0.5) out.push(`${a.name} x ${b.name}`)
    }
  }
  return out
}

/** Each part off the screen or under an open menu column (the columns stand 16px in, App's --hud-shift). */
function outside(boxes: Box[], width: number, menu: boolean): string[] {
  const covered = menu && width >= 1101
  const left = covered ? COVER_L : 0
  const right = covered ? width - COVER_R : width
  return boxes.filter((b) => b.l < left - 0.5 || b.r > right + 0.5).map((b) => `${b.name} (${Math.round(b.l)} to ${Math.round(b.r)})`)
}

/**
 * The top while placing, as the app has it: the stack at the top left steps aside but for its toast (App.tsx, while
 * `deploying`: no CHAIN, no notices, no tour reminder, no back key), and the compass with its plane button stands at
 * the top right, down to 120px (measured at 844x390 and 412x915). The toast, two lines at most from 12px down, stays
 * inside 80px.
 */
function topCorners(width: number): Box[] {
  return [
    { name: 'the toast', l: 0, t: 0, r: Math.min(490, width), b: 80 },
    { name: 'the compass', l: width - 120, t: 0, r: width, b: 120 },
  ]
}

const centre = (b: Box): [number, number] => [(b.l + b.r) / 2, (b.t + b.b) / 2]
const inside = (b: Box, p: Box | undefined): boolean => { if (!p) return false; const [x, y] = centre(b); return x >= p.l && x <= p.r && y >= p.t && y <= p.b }

describe.skipIf(!HAVE_CHROMIUM)('VIEW\'s bottom in a real browser, on MAIN\'s frame', () => {
  // [name, width, height, a finger (touch screen), the menu's columns open, the fly buttons shown]
  const cases: Array<[string, number, number, boolean, boolean, boolean]> = [
    ['a 412 phone', 412, 915, true, false, false],
    ['a 360 phone', 360, 800, true, false, false],
    ['a 412 mouse window', 412, 915, false, false, false],
    ['a 360 window', 360, 800, false, false, false],
    ['a phone on its side, 844x390', 844, 390, true, false, false],
    ['844x390 with a mouse', 844, 390, false, false, true],
    ['1024 desktop', 1024, 768, false, false, true],
    ['1280 desktop', 1280, 800, false, false, true],
    ['1280 desktop, menu open', 1280, 800, false, true, true],
    ['1440 desktop, menu open', 1440, 771, false, true, true],
    ['1920 desktop', 1920, 1080, false, false, true],
    ['1920 desktop, menu open', 1920, 1080, false, true, true],
  ]
  for (const [name, w, h, touch, menu, fly] of cases) {
    it(`${name}: nothing overlaps or stands under the menu, MENU, CHAT and the star on their plates, the hotbar on the row's columns`, async () => {
      const { boxes, rowLeft, barLeft, plates } = await measure(w, h, touch, menu)
      const named = (n: string): Box | undefined => boxes.find((b) => b.name === n)
      const slot = (i: number): Box => named(`slot ${i}`)!
      // Centred over columns i to j of the hotbar.
      const over = (b: Box | undefined, i: number, j: number): boolean => !!b && Math.abs(centre(b)[0] - (slot(i).l + slot(j).r) / 2) <= 1
      // VIEW's top bar, left to right (owner, 2026-12-07, item 19): NUDGE, PLACE HERE, SCAN, ROUTE, HOP HERE, on the
      // hotbar's columns, one row, each two columns wide but ROUTE's one.
      expect(over(named('NUDGE'), 1, 2), 'NUDGE over 1 and 2').toBe(true)
      expect(over(named('PLACE HERE'), 3, 4), 'PLACE HERE over 3 and 4').toBe(true)
      expect(over(named('SCAN'), 5, 6), 'SCAN over 5 and 6').toBe(true)
      expect(over(named('ROUTE'), 7, 7), 'ROUTE over 7').toBe(true)
      expect(over(named('HOP HERE'), 8, 9), 'HOP HERE over 8 and 9').toBe(true)
      const bar = ['NUDGE', 'PLACE HERE', 'SCAN', 'ROUTE', 'HOP HERE'].map((n) => named(n)!)
      for (const b of bar) expect(Math.abs(b.t - bar[0].t), 'one row').toBeLessThanOrEqual(0.5)
      // No GOAL: ROUTE stands in its place.
      expect(named('GOAL')).toBeUndefined()
      // MAIN's BAG in VIEW's row, in MAIN's column 7 (owner, 2026-12-05); with the cursor off your avatar RECALL stands in
      // VIEW's slot, 8 and 9 (owner, 2026-12-07, item 20), and VIEW is not drawn.
      expect(named('BAG')).toBeDefined()
      expect(Math.abs(centre(named('BAG')!)[0] - centre(slot(7))[0])).toBeLessThanOrEqual(1)
      expect(over(named('touchops__cancel'), 8, 9), 'RECALL in VIEW\'s slot').toBe(true)
      expect(named('touchops__commit')).toBeUndefined()
      // A mouse's fly buttons in the bottom row's columns 4 and 5, which HOP HERE left.
      expect(boxes.some((b) => b.name.startsWith('flyorb--'))).toBe(fly)
      if (fly) {
        expect(over(named('flyorb--fwd'), 4, 4)).toBe(true)
        expect(over(named('flyorb--back'), 5, 5)).toBe(true)
        expect(Math.abs(named('flyorb--fwd')!.t - named('MENU')!.t)).toBeLessThanOrEqual(1)
      }
      expect(overlaps(boxes)).toEqual([])
      expect(outside(boxes, w, menu)).toEqual([])
      expect(inside(named('MENU')!, plates.menu)).toBe(true)
      expect(inside(named('CHAT')!, plates.chat)).toBe(true)
      expect(inside(named('star')!, plates.star)).toBe(true)
      expect(Math.abs(barLeft - rowLeft)).toBeLessThanOrEqual(1)
    }, 30_000)
  }

  // The cursor coming home moves nothing (owner, 2026-12-07: no layout jumps): HOP HERE and ROUTE are hidden in their
  // places, VIEW comes back in the slot RECALL had, and every other part stands exactly where it stood.
  for (const [name, w, h, touch, menu] of [['a 412 phone', 412, 915, true, false], ['1024 tablet', 1024, 768, true, false], ['1440 desktop', 1440, 900, false, false]] as Array<[string, number, number, boolean, boolean]>) {
    it(`${name}: the cursor off your avatar and home, nothing moves`, async () => {
      const off = await measure(w, h, touch, menu)
      const home = await measure(w, h, touch, menu, homeMarkup)
      const at = (m: Measured, n: string): Box | undefined => m.boxes.find((b) => b.name === n)
      expect(at(home, 'HOP HERE'), 'HOP HERE hidden at home').toBeUndefined()
      expect(at(home, 'ROUTE'), 'ROUTE hidden at home').toBeUndefined()
      // RECALL in both, a free VIEW's button wherever its cursor is (owner, 2026-12-21), in the one place.
      const view = at(home, 'touchops__cancel')!
      const recall = at(off, 'touchops__cancel')!
      expect(Math.abs(view.l - recall.l) + Math.abs(view.t - recall.t) + Math.abs(view.r - recall.r)).toBeLessThanOrEqual(1)
      for (const n of ['MENU', 'CHAT', 'star', 'BAG', 'NUDGE', 'SCAN', 'PLACE HERE', 'slot 1', 'slot 9']) {
        const a = at(off, n), b = at(home, n)
        expect(a && b, n).toBeTruthy()
        expect(Math.abs(a!.l - b!.l) + Math.abs(a!.t - b!.t), `${n} moved`).toBeLessThanOrEqual(0.5)
      }
      expect(overlaps(home.boxes)).toEqual([])
    }, 30_000)
  }

  // NUDGE open (owner, 2026-12-11): the fly buttons for W and S go from the row, which W and S no longer fly, and nothing
  // else on it moves; the pad stands over NUDGE, 3 by 2 (owner, 2026-12-19, #1263's swap undone): FAR (R), up (W), NEAR (F)
  // over left, down (S), right, each with its icon and its key.
  for (const [name, w, h] of [['1440 desktop', 1440, 900], ['1024 desktop', 1024, 768], ['1920 desktop', 1920, 1080]] as Array<[string, number, number]>) {
    it(`${name}: NUDGE open, the fly buttons gone and nothing else moves; the pad 3 by 2, its keys on it`, async () => {
      const shut = await measure(w, h, false, false)
      const open = await measure(w, h, false, false, nudgeMarkup)
      const at = (m: Measured, n: string): Box | undefined => m.boxes.find((b) => b.name === n)
      expect(at(shut, 'flyorb--fwd') && at(shut, 'flyorb--back'), 'the fly buttons with NUDGE shut').toBeTruthy()
      expect(open.boxes.some((b) => b.name.startsWith('flyorb--')), 'no fly buttons with NUDGE open').toBe(false)
      for (const n of ['MENU', 'CHAT', 'star', 'BAG', 'NUDGE', 'SCAN', 'ROUTE', 'HOP HERE', 'touchops__cancel', 'slot 1', 'slot 4', 'slot 5', 'slot 9']) {
        const a = at(shut, n), b = at(open, n)
        expect(a && b, n).toBeTruthy()
        expect(Math.abs(a!.l - b!.l) + Math.abs(a!.t - b!.t) + Math.abs(a!.r - b!.r), `${n} moved`).toBeLessThanOrEqual(0.5)
      }
      // PLACE HERE hides while NUDGE is open (owner, 2026-12-15); with NUDGE shut it stands in the row.
      expect(at(shut, 'PLACE HERE'), 'PLACE HERE with NUDGE shut').toBeTruthy()
      expect(at(open, 'PLACE HERE'), 'no PLACE HERE with NUDGE open').toBeUndefined()
      expect(overlaps(open.boxes)).toEqual([])
      // The pad's six: where each stands, what it wears and the key printed on it.
      const ctx = await browser!.newContext({ viewport: { width: w, height: h } })
      const tab = await ctx.newPage()
      await tab.route('**/*', (r) => r.abort())
      await tab.setContent(page(nudgeMarkup, false))
      const keys = await tab.evaluate(() => Object.fromEntries(['away', 'up', 'toward', 'left', 'down', 'right'].map((c) => {
        const e = document.querySelector(`.touchpad.is-open .touchpad__key--${c}`)!
        const r = e.getBoundingClientRect()
        return [c, { x: Math.round(r.left), y: Math.round(r.top), svg: !!e.querySelector('svg'), text: (e.firstChild?.textContent ?? ''), key: e.querySelector('.touchpad__keyhint')?.textContent ?? '' }]
      })))
      await ctx.close()
      // Top row FAR, up, NEAR; under it left, down, right; columns shared.
      expect(keys.away.y).toBe(keys.up.y)
      expect(keys.up.y).toBe(keys.toward.y)
      expect(keys.left.y).toBe(keys.down.y)
      expect(keys.down.y).toBe(keys.right.y)
      expect(keys.left.y).toBeGreaterThan(keys.away.y)
      expect(keys.away.x).toBe(keys.left.x)
      expect(keys.up.x).toBe(keys.down.x)
      expect(keys.toward.x).toBe(keys.right.x)
      expect(keys.away.x).toBeLessThan(keys.up.x)
      expect(keys.up.x).toBeLessThan(keys.toward.x)
      expect(keys.up).toMatchObject({ svg: false, text: '▲', key: 'W' })
      expect(keys.away).toMatchObject({ svg: true, key: 'R' })
      expect(keys.down).toMatchObject({ svg: false, text: '▼', key: 'S' })
      expect(keys.left).toMatchObject({ text: '◀', key: '←' })
      expect(keys.toward).toMatchObject({ svg: true, key: 'F' })
      expect(keys.right).toMatchObject({ text: '▶', key: '→' })
    }, 30_000)
  }

  // Placing in VIEW, on a short screen on its side (the old dock; review of #1109, rounds 3 to 5): the hotbar stands
  // down, and the row and MENU stay exactly where they stood; NUDGE and SCAN stand down (owner, 2026-12-05), and the
  // cards stand just over the row, on nothing, clear of the top, whole, the MOVE card's six arrows with them. Anywhere
  // else, the one placing layout whatever lined the placement up (owner, 2026-12-18). A grid of phones on
  // their side (640 to 932 wide, 360 to 430 tall) with a finger and a mouse, phones upright, and desktops short and
  // tall with the menu's columns shut and open.
  const placingCases: Array<[string, number, number, boolean, boolean]> = []
  for (const w of [640, 667, 740, 844, 932]) {
    for (const h of [360, 375, 390, 430]) {
      placingCases.push([`${w}x${h}, a finger`, w, h, true, false], [`${w}x${h}, a mouse`, w, h, false, false])
    }
  }
  // Landscape phones with the browser's bars (Safari on an iPhone SE: 325 to 330px; a 360px Android in Chrome: 300 to
  // 310px; review of #1109, round 7).
  for (const w of [640, 667, 740]) {
    for (const h of [300, 320, 340]) {
      placingCases.push([`${w}x${h}, a finger`, w, h, true, false], [`${w}x${h}, a mouse`, w, h, false, false])
    }
  }
  placingCases.push(
    ['a 412 phone', 412, 915, true, false],
    ['a 360 phone', 360, 800, true, false],
    ['a 360x640 phone', 360, 640, true, false],
    ['a 412 mouse window', 412, 915, false, false],
    ['1280x500', 1280, 500, false, false],
    ['1280x500, menu open', 1280, 500, false, true],
    ['1280x530', 1280, 530, false, false],
    ['1280x530, menu open', 1280, 530, false, true],
    ['1440x500', 1440, 500, false, false],
    ['1440x500, menu open', 1440, 500, false, true],
    ['1280 desktop', 1280, 800, false, false],
    ['1280 desktop, menu open', 1280, 800, false, true],
    ['1920 desktop', 1920, 1080, false, false],
  )
  for (const [name, w, h, touch, menu] of placingCases) {
    const old = sideways(w, h)
    it(old
      ? `placing, ${name}, the old dock: the row does not move, the cards on nothing and clear of the top, PLACE, CANCEL and the steps whole`
      : `placing, ${name}, the one placing layout: the hotbar under the cards, NUDGE, BAG and GO/VIEW over them, the row gone, PLACE, CANCEL and the steps whole`, async () => {
      const before = await measure(w, h, touch, menu)
      const { boxes, cards } = await measure(w, h, touch, menu, old ? placingOldMarkup : placingMarkup)
      const named = (bs: Box[], n: string): Box | undefined => bs.find((b) => b.name === n)
      const deck = named(boxes, 'the cards')!
      expect(deck).toBeDefined()
      if (!old) {
        // The one placing layout for anything lined up in VIEW, as from its hotbar (owner, 2026-12-18: "PLACE should be
        // the same for all things"): the hotbar where the row stood, the cards the house 8px over it, the row and VIEW's
        // own NUDGE, SCAN and HOP HERE gone, and over the cards NUDGE at the left, BAG and GO/VIEW at the right.
        const slots = boxes.filter((b) => b.name.startsWith('slot '))
        expect(slots.length, 'the hotbar under the cards').toBe(9)
        const barTop = Math.min(...slots.map((b) => b.t))
        expect(barTop - deck.b, 'the gap over the hotbar').toBeGreaterThanOrEqual(4)
        expect(barTop - deck.b, 'the gap over the hotbar').toBeLessThanOrEqual(12)
        for (const n of ['touchops__cancel', 'touchops__commit', 'MENU', 'star', 'NUDGE', 'SCAN', 'HOP HERE', 'ROUTE', 'PLACE HERE']) expect(named(boxes, n), `${n} gone while placing`).toBeUndefined()
        const nudge = named(boxes, 'the cards\' NUDGE'), bag = named(boxes, 'BAG'), toggle = named(boxes, 'GO/VIEW')
        expect(nudge, 'the cards\' NUDGE').toBeDefined()
        expect(bag, 'BAG over the cards').toBeDefined()
        expect(toggle, 'GO/VIEW over the cards').toBeDefined()
        expect(Math.abs(nudge!.l - deck.l), 'NUDGE at the cards\' left').toBeLessThanOrEqual(1)
        expect(Math.abs(toggle!.r - deck.r), 'GO/VIEW at the cards\' right').toBeLessThanOrEqual(1)
        expect(bag!.r, 'BAG left of GO/VIEW').toBeLessThanOrEqual(toggle!.l + 0.5)
        for (const b of [nudge!, bag!, toggle!]) {
          expect(Math.abs(deck.t - b.b - 6), `${b.name} 6px over the cards`).toBeLessThanOrEqual(1)
          expect(b.b - b.t, `${b.name} tall`).toBeGreaterThanOrEqual(42)
        }
        expect(overlaps(boxes)).toEqual([])
        expect(outside(boxes, w, menu)).toEqual([])
        for (const corner of topCorners(w)) for (const b of [deck, nudge!, bag!, toggle!]) expect(overlaps([b, corner]), `${b.name} clear of ${corner.name}`).toEqual([])
      } else {
      expect(named(boxes, 'slot 1')).toBeUndefined()
      // VIEW stands down in its place while a placement is lined up (#1194: hidden, its box kept, so nothing moves).
      expect(named(boxes, 'touchops__commit'), 'VIEW hidden in place while placing').toBeUndefined()
      for (const n of ['touchops__cancel', 'MENU', 'star']) {
        const a = named(before.boxes, n), b = named(boxes, n)
        expect(b, n).toBeDefined()
        expect(Math.abs(b!.t - a!.t), `${n} moved`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(b!.l - a!.l), `${n} moved`).toBeLessThanOrEqual(0.5)
      }
      // NUDGE and SCAN stand down while the cards are up (owner, 2026-12-05: "scan goes away during hide overlay"; the MOVE
      // card holds NUDGE's arrows), and the cards stand the house 8px over the row, the row's width.
      expect(named(boxes, 'NUDGE')).toBeUndefined()
      expect(named(boxes, 'SCAN')).toBeUndefined()
      const rowTop = Math.min(...['touchops__cancel', 'MENU', 'star'].map((n) => named(boxes, n)!.t))
      expect(rowTop - deck.b, 'the gap under the cards').toBeGreaterThanOrEqual(4)
      expect(rowTop - deck.b, 'the gap under the cards').toBeLessThanOrEqual(12)
      expect(overlaps(boxes)).toEqual([])
      expect(outside(boxes, w, menu)).toEqual([])
      for (const corner of topCorners(w)) expect(overlaps([deck, corner])).toEqual([])
      }
      // Wide enough for the cards (PLACE / HIDE and CANCEL side by side, the steps 3 across), and whole: PLACE and
      // CANCEL inside the cards at full size, the step keys tap-sized, nothing spilling out of the cards' box.
      expect(deck.r - deck.l, 'the cards\' width').toBeGreaterThanOrEqual(200)
      expect(cards!.act.length).toBe(2)
      for (const b of cards!.act) {
        expect(b.l >= deck.l - 0.5 && b.r <= deck.r + 0.5 && b.t >= deck.t - 0.5 && b.b <= deck.b + 0.5, `${b.name} inside the cards`).toBe(true)
        expect(b.r - b.l, `${b.name} wide`).toBeGreaterThanOrEqual(44)
        expect(b.b - b.t, `${b.name} tall`).toBeGreaterThanOrEqual(40)
      }
      expect(cards!.steps.length).toBeGreaterThan(0)
      for (const b of cards!.steps) {
        expect(b.r - b.l, 'a step key wide').toBeGreaterThanOrEqual(36)
        expect(b.b - b.t, 'a step key tall').toBeGreaterThanOrEqual(36)
      }
      expect(cards!.moves.map((m) => m.name)).toEqual(['away', 'up', 'toward', 'left', 'down', 'right'].map((c) => `arrow ${c}`))
      for (const m of cards!.moves) {
        expect(m.inCard, `${m.name} inside its card`).toBe(true)
        expect(m.r - m.l, `${m.name} wide`).toBeGreaterThanOrEqual(36)
        // A finger's 36px, but on a compact card (124px or less: a phone on its side with its browser's bars, a short
        // window) the pad's two rows share what height there is, 28px each at the least (owner, 2026-12-11: 3 by 2 at
        // every size, never one row).
        expect(m.b - m.t, `${m.name} tall`).toBeGreaterThanOrEqual(m.cardH > 124 ? 36 : 28)
      }
      expect(overlaps(cards!.moves), 'the arrows apart').toEqual([])
      // One 3 by 2 pad at every size, a short card's too (re-review of #1149; owner, 2026-12-11: "the layout should be
      // 3x2"): FAR, up and NEAR over left, down and right, the rows as far apart as the columns, within 2px.
      const [ma, mu, mt, ml, md, mr] = cards!.moves
      expect(ml.t, 'left, down and right under FAR, up and NEAR').toBeGreaterThan(ma.b)
      for (const [a, b] of [[ma, ml], [mu, md], [mt, mr]]) expect(Math.abs(a.l - b.l), `${a.name} over ${b.name}`).toBeLessThanOrEqual(2)
      expect(Math.abs((ml.t - ma.b) - (mu.l - ma.r)), 'the arrows\' rows as far apart as their columns').toBeLessThanOrEqual(2)
      expect(cards!.spill[0], 'nothing clipped across').toBeLessThanOrEqual(1)
      expect(cards!.spill[1], 'nothing clipped down').toBeLessThanOrEqual(1)
      // The item's icon and LOCAL in view in the cards, at every size (review of #1109, round 8: under 202px of cards
      // the line naming the item had gone, LOCAL with it).
      const within = (b: Box): boolean => b.r - b.l > 0.5 && b.b - b.t > 0.5 && b.l >= deck.l - 0.5 && b.r <= deck.r + 0.5 && b.t >= deck.t - 0.5 && b.b <= deck.b + 0.5
      expect(cards!.eye && within(cards!.eye), 'the item\'s icon in view').toBe(true)
      expect(cards!.local.length, 'the test\'s message stays local').toBe(1)
      for (const l of cards!.local) expect(l.shown && within(l), 'LOCAL in view').toBe(true)
      // Every card whole (review of #1109, round 6: at 667x375 HEIGHT's - / + / AUTO were cut off under the card, and
      // nothing scrolled to them): nothing runs past a card's box, and its controls stand inside it, no scroll needed.
      expect(cards!.faces.length).toBeGreaterThan(0)
      for (const f of cards!.faces) {
        expect(f.spill, `${f.name}: nothing clipped`).toBeLessThanOrEqual(1)
        expect(f.controls, `${f.name}: its controls in view`).toBe(true)
      }
    }, 30_000)
  }
})

// The touch part of item 25 (owner, 2026-12-09): with a finger, a tap on the scene folded VIEW's controls, and folded,
// VIEW fell back to the old layout with the star and ROUTE over CHAT. A tap folds nothing while VIEW's row is up, as a
// mouse's click (#1206, #1212). Here the bottom is drawn as App draws it, the controls only while the pad is out and the
// CONTROLS chip while it is folded, before and after a finger's tap through the same call App.tsx makes
// (tapScene(!fingerInput() || viewDockNow()), pinned in viewTouch.test.tsx), at a phone upright and on its side and at
// a tablet, each with a touch screen: the controls stay out, nothing moves, and the star, ROUTE and CHAT stand clear.
describe.skipIf(!HAVE_CHROMIUM)('a finger\'s tap on the scene in VIEW folds nothing, in a real browser (item 25, touch)', () => {
  const draw = (): string => {
    const out = usePad.getState().open
    return (out ? [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons] : [ViewHotbar, ChatDock, ViewFlyButtons])
      .map((c) => renderToString(createElement(c))).join('')
      + (out ? '' : '<button class="chip touchhint" aria-label="Show controls">CONTROLS</button>')
  }
  const parts = ['CHAT', 'star', 'ROUTE'] as const
  for (const [name, w, h] of [['a 390 phone', 390, 844], ['a phone on its side, 844x390', 844, 390], ['a 1024 tablet', 1024, 1366]] as Array<[string, number, number]>) {
    it(`${name}: the controls stay out, nothing moves, and the star and ROUTE stay clear of CHAT`, async () => {
      const finger = fingerInput()
      setFingerInput(true)
      usePad.getState().setOpen(true)
      try {
        const before = await measure(w, h, true, false, draw())
        tapScene(!fingerInput() || viewDockNow())
        expect(usePad.getState().open, 'the controls folded on a tap').toBe(true)
        const after = await measure(w, h, true, false, draw())
        for (const m of [before, after]) {
          const shown = m.boxes.filter((b) => (parts as readonly string[]).includes(b.name))
          expect(overlaps(shown)).toEqual([])
          expect(overlaps(m.boxes)).toEqual([])
          expect(shown.map((b) => b.name).sort()).toEqual([...parts].sort())
        }
        for (const n of parts) {
          const a = before.boxes.find((b) => b.name === n)!, b = after.boxes.find((x) => x.name === n)!
          expect(Math.abs(a.l - b.l) + Math.abs(a.t - b.t), `${n} moved`).toBeLessThanOrEqual(0.5)
        }
      } finally {
        usePad.getState().setOpen(true)
        setFingerInput(finger)
      }
    }, 30_000)
  }
})

describe('PLACE HERE only when placeable (owner, 2026-12-07)', () => {
  it('hidden in its place with nothing, a block or a tool chosen; shown with something VIEW places', () => {
    const draw = (): string => renderToString(createElement(ViewHotbar))
    const placeHere = (html: string): string => /<button[^>]*terrain-placehere[^>]*>/.exec(html)?.[0] ?? ''
    useTerrain.setState({ inventory: { ...emptyInventory(), slot: 0 } })
    expect(placeHere(draw())).toContain('is-hidden')
    useTerrain.setState({ inventory: { ...emptyInventory(), hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], counts: { 5: 3 }, slot: 0 } })
    expect(placeHere(draw())).toContain('is-hidden')
    useTerrain.setState({ inventory: withHeld({ ...emptyInventory(), slot: 0 }, { kind: 'item', id: 'k', name: 'Key' }, 0) })
    expect(placeHere(draw())).not.toContain('is-hidden')
    expect(placeHere(draw())).not.toBe('')
  })
  // Owner, 2026-12-15: "the place button should not show when nudge is open".
  it('hidden in its place while NUDGE is open, with something VIEW places in hand', () => {
    const draw = (): string => renderToString(createElement(ViewHotbar))
    const placeHere = (html: string): string => /<button[^>]*terrain-placehere[^>]*>/.exec(html)?.[0] ?? ''
    useTerrain.setState({ inventory: withHeld({ ...emptyInventory(), slot: 0 }, { kind: 'item', id: 'k', name: 'Key' }, 0) })
    try {
      useNudge.setState({ open: true })
      expect(placeHere(draw())).toContain('is-hidden')
      expect(placeHere(draw())).toContain('tabindex="-1"')
      useNudge.setState({ open: false })
      expect(placeHere(draw())).not.toContain('is-hidden')
    } finally {
      useNudge.setState({ open: false })
    }
  })
})

describe('ROUTE, HOP HERE and RECALL on VIEW\'s bar (owner, 2026-12-07, items 18 to 20)', () => {
  it('ROUTE wears an icon the size of NUDGE\'s and SCAN\'s, and is a toggle', () => {
    const icon = (cls: string): string => new RegExp(`<button[^>]*class="${cls}[^"]*"[^>]*>\\s*<svg[^>]* width="(\\d+)"`).exec(markup)?.[1] ?? ''
    expect(icon('routebtn')).toBe('16')
    expect(icon('nudgebtn')).toBe('16')
    expect(icon('scanvisor')).toBe('16')
    expect(/<button[^>]*class="routebtn[^"]*"[^>]*aria-pressed="false"/.test(markup)).toBe(true)
  })

  it('ROUTE on lays the route out over the bar in VIEW (the old route overlay\'s list), off takes it away', () => {
    useRoutePlan.setState({ on: false })
    expect(renderToString(createElement(RouteOverlay))).toBe('')
    toggleRoutePlan()
    try {
      const html = renderToString(createElement(RouteOverlay))
      expect(html).toMatch(/class="routeov\b[^"]*\brouteov--view chamfered"/)
      expect(html).toContain('<span class="routeov__title">ROUTE</span>')
      expect(html).toMatch(/route__step[^]*route__kind">HOP</)
      // ROUTE's own press shows it on.
      expect(/<button[^>]*class="routebtn[^"]*is-on[^"]*"[^>]*aria-pressed="true"/.test(renderToString(createElement(TouchControls)))).toBe(true)
    } finally {
      toggleRoutePlan()
    }
    expect(useRoutePlan.getState().on).toBe(false)
  })

  it('with the cursor off your avatar: HOP HERE and ROUTE shown, RECALL in VIEW\'s slot with its word; home: the two hidden in place, RECALL still (owner, 2026-12-21)', () => {
    const button = (html: string, cls: string): string => new RegExp(`<button[^>]*class="[^"]*${cls}[^"]*"[^>]*>`).exec(html)?.[0] ?? ''
    expect(button(markup, 'viewhop')).not.toContain('touchops__away')
    expect(button(markup, 'routebtn')).not.toContain('touchops__away')
    expect(button(markup, 'touchops__recall')).not.toBe('')
    expect(markup).toContain('<span class="touchops__word">RECALL</span>')
    expect(button(markup, 'is-view')).toBe('')
    expect(button(homeMarkup, 'viewhop')).toContain('touchops__away')
    expect(button(homeMarkup, 'routebtn')).toContain('touchops__away')
    expect(button(homeMarkup, 'touchops__recall')).not.toBe('')
    expect(button(homeMarkup, 'is-view')).toBe('')
  })
})

// Owner phone test of #1230 (2026-12-11): "the recall button blocks the view toggle button so i cant fully test this".
// The cursor stays where it was left now (owner item 58), so a fly leaves it on your avatar: VIEW stays in its slot, and
// RECENTER under the compass takes the camera back. The cursor off your avatar still puts RECALL there.
describe('VIEW\'s slot after a fly with the cursor left home (owner phone test of #1230)', () => {
  const draw = (): string => renderToString(createElement(TouchControls))
  const button = (html: string, cls: string): string => new RegExp(`<button[^>]*class="[^"]*${cls}[^"]*"[^>]*>`).exec(html)?.[0] ?? ''
  const flownOff = (fn: () => void): void => {
    const s = useCyberspace.getState()
    const was = { cursor: s.cursor, anchor: s.anchor, focus: s.focus }
    // The cursor home, the view flown far enough to have re-anchored (scene/ViewFly.ts reanchorView): the anchor off you.
    const far = { ...s.position, x: s.position.x + 4096n }
    useCyberspace.setState({ cursor: { ...s.position }, anchor: far, focus: s.focus ? { ...s.focus, position: far } : s.focus })
    useViewFly.setState({ flown: true })
    try { fn() } finally {
      useViewFly.setState({ flown: false })
      useCyberspace.setState(was)
    }
  }

  it('flown off with the cursor on you: RECALL, as in any free VIEW (owner, 2026-12-21), one press from behind you', () => {
    expect(useCyberspace.getState().viewing()).toBe(true)
    flownOff(() => {
      const html = draw()
      expect(button(html, 'touchops__recall')).not.toBe('')
      expect(button(html, 'is-view')).toBe('')
      expect(viewSlotRecalls()).toBe(true)
    })
  })

  it('the old way (viewFollow.cursor on, the cursor landing where the view flew): RECALL in VIEW\'s slot, as on v2', () => {
    viewFollow.cursor = true
    try {
      flownOff(() => {
        const html = draw()
        expect(button(html, 'touchops__recall')).not.toBe('')
        expect(button(html, 'is-view')).toBe('')
        expect(viewSlotRecalls()).toBe(true)
      })
    } finally { viewFollow.cursor = false }
  })
})

// Owner, 2026-12-11: "if you move the cursor in view, then HOP, after the hop is successful you'll still have to
// "recall" before you can switch out of view ... after a hop your avatar is at the cursor, so the recall should go away
// on its own". A hop from your own VIEW lands the avatar on the cursor but leaves the view's anchor where VIEW was
// (useCyberspace finishProof moves the anchor only at your head), so "the view off your avatar" read true after every
// hop. With the cursor staying where it was left, only the cursor counts: landed on it, VIEW is back.
describe('VIEW\'s slot after a hop from VIEW lands on the cursor (owner, 2026-12-11)', () => {
  const draw = (): string => renderToString(createElement(TouchControls))
  const button = (html: string, cls: string): string => new RegExp(`<button[^>]*class="[^"]*${cls}[^"]*"[^>]*>`).exec(html)?.[0] ?? ''
  const slot = (): 'RECALL' | 'VIEW' | 'none' => {
    const html = draw()
    return button(html, 'touchops__recall') !== '' ? 'RECALL' : button(html, 'is-view') !== '' ? 'VIEW' : 'none'
  }
  let was: Pick<ReturnType<typeof useCyberspace.getState>, 'cursor' | 'position' | 'anchor' | 'focus' | 'plane' | 'headPlane' | 'anchorPlane'>
  beforeEach(() => {
    const s = useCyberspace.getState()
    was = { cursor: s.cursor, position: s.position, anchor: s.anchor, focus: s.focus, plane: s.plane, headPlane: s.headPlane, anchorPlane: s.anchorPlane }
    // VIEW at your avatar, the cursor moved a few cells off (NUDGE): RECALL in VIEW's slot, a hop lined up.
    useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 3n }, anchor: { ...s.position } })
  })
  afterEach(() => { useCyberspace.setState(was) })
  /** The landing as finishProof writes it in your own VIEW: the avatar on the cursor, the plane landed in; the anchor stays. */
  const land = (): void => {
    const s = useCyberspace.getState()
    useCyberspace.setState({ position: { ...s.cursor }, headPlane: s.anchorPlane, plane: s.anchorPlane })
  }

  it('before the hop: RECALL in VIEW\'s slot, and V recalls first', () => {
    expect(useCyberspace.getState().viewing()).toBe(true)
    expect(slot()).toBe('RECALL')
    expect(viewSlotRecalls()).toBe(true)
  })

  // Since 2026-12-21 a free VIEW's button is RECALL whatever its cursor does, one press from behind you.
  it('the hop lands on the cursor: RECALL stands, and takes the camera behind you, the anchor still where VIEW was', () => {
    land()
    const s = useCyberspace.getState()
    expect(s.anchor).not.toEqual(s.position)
    expect(slot()).toBe('RECALL')
    expect(viewSlotRecalls()).toBe(true)
  })

  it('and stays so through the landing\'s glide and a re-anchor of the view on the new spot', () => {
    land()
    // The view re-anchored on where you now stand (rideView), or not: either way the cursor is on you.
    useCyberspace.setState({ anchor: { ...useCyberspace.getState().position } })
    expect(slot()).toBe('RECALL')
    expect(viewSlotRecalls()).toBe(true)
  })

  it('a plane switch (the view turned to the other plane, the cursor on you): landed, RECALL', () => {
    const s = useCyberspace.getState()
    const other = s.headPlane === 0 ? 1 : 0
    useCyberspace.setState({ cursor: { ...s.position }, anchorPlane: other, focus: s.focus ? { ...s.focus, plane: other } : s.focus })
    land()
    expect(useCyberspace.getState().headPlane).toBe(other)
    expect(slot()).toBe('RECALL')
    expect(viewSlotRecalls()).toBe(true)
  })

  it('a hop refused or cancelled lands nothing: the cursor still off you, RECALL stays', () => {
    // Refused (TOO FAR, the head moved, the signer said no): the proof says why, the avatar where it was.
    useCyberspace.setState({ proof: { ...useCyberspace.getState().proof, status: 'infeasible', message: 'refused' } })
    try {
      expect(samePos(useCyberspace.getState().cursor, useCyberspace.getState().position)).toBe(false)
      expect(slot()).toBe('RECALL')
      expect(viewSlotRecalls()).toBe(true)
    } finally {
      useCyberspace.setState({ proof: { ...useCyberspace.getState().proof, status: 'idle', message: null } })
    }
    // Cancelled (STOP mid-proof): idle again, nothing landed.
    expect(slot()).toBe('RECALL')
    expect(viewSlotRecalls()).toBe(true)
  })
})

// Review of #1212: RECALL's slot never turns into VIEW mid-hop, ROUTE is lit only while its plan shows, and HOP HERE
// carries no HOLD word (owner, 2026-12-10).
describe('VIEW\'s slot mid-hop, ROUTE\'s light and HOP HERE\'s hold', () => {
  const draw = (): string => renderToString(createElement(TouchControls))
  const button = (html: string, cls: string): string => new RegExp(`<button[^>]*class="[^"]*${cls}[^"]*"[^>]*>[^]*?</button>`).exec(html)?.[0] ?? ''
  const computing = (on: boolean): void => {
    useCyberspace.setState({ proof: { ...useCyberspace.getState().proof, status: on ? 'computing' : 'idle' } })
  }

  it('with the cursor off your avatar a proof running makes VIEW\'s slot STOP, in place; home too', () => {
    useShards.setState({ pending: null })
    useBuilder.getState().exit()
    const s = useCyberspace.getState()
    useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 4n } })
    computing(true)
    try {
      let html = draw()
      const slot = button(html, 'touchops__recall')
      expect(slot).toContain('<span class="touchops__word">STOP</span>')
      expect(html.match(/touchops__cancel/g)).toHaveLength(1)
      expect(button(html, 'is-view')).toBe('')
      useCyberspace.setState({ cursor: { ...s.position } })
      html = draw()
      expect(button(html, 'touchops__recall')).toContain('<span class="touchops__word">STOP</span>')
      expect(html.match(/touchops__cancel/g)).toHaveLength(1)
    } finally {
      computing(false)
      useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 4n } })
    }
  })

  it('ROUTE lit with its plan on, dim while HOP HERE is held (the plan steps aside), and it prints G', () => {
    useRoutePlan.setState({ on: true })
    try {
      expect(button(draw(), 'routebtn')).toMatch(/class="routebtn chamfered is-on/)
      expect(button(draw(), 'routebtn')).toContain('<kbd class="terrain-key terrain-key--desktop">G</kbd>')
      useHopHold.setState({ phase: 'holding' })
      expect(button(draw(), 'routebtn')).not.toContain('is-on')
      expect(renderToString(createElement(RouteOverlay))).toBe('')
    } finally {
      useHopHold.setState({ phase: null })
      useRoutePlan.setState({ on: false })
    }
  })

  it('a route nobody can prove says why in one line, under OUT OF REACH', () => {
    const s = useCyberspace.getState()
    useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + (1n << 200n) } })
    useRoutePlan.setState({ on: true })
    try {
      const html = renderToString(createElement(RouteOverlay))
      expect(html).toMatch(/routeov__sum">(OUT OF REACH|[0-9]+\+ hops)/i)
      expect(html).toMatch(/<p class="routeov__why">(Farther than this machine or HOSAKA can prove from here\.|More steps than the list can hold\.)<\/p>/)
    } finally {
      useRoutePlan.setState({ on: false })
      useCyberspace.setState({ cursor: { ...s.position, x: s.position.x + 4n } })
    }
  })

  it('HOP HERE with a finger: a press mark in the corner where a mouse sees SPACE (its key past the tour, owner 2026-12-15), no HOLD word, and a bar along its foot that fills over the hold', () => {
    setFingerInput(true)
    try {
      const hop = button(draw(), 'viewhop')
      expect(hop).not.toMatch(/HOLD/)
      expect(hop).toMatch(/<span class="viewhop__mark" aria-hidden="true"><svg[^>]*lucide-fingerprint/)
      expect(hop).toContain('<span class="viewhop__bar" aria-hidden="true"></span>')
      expect(hop).toMatch(/style="--hold-ms:2000ms;--hold-ease:cubic-bezier/)
    } finally {
      setFingerInput(false)
    }
    const hop = button(draw(), 'viewhop')
    expect(hop).toContain('<kbd class="terrain-key">SPACE</kbd>')
    expect(hop).toContain('aria-keyshortcuts="Space"')
    expect(hop).not.toContain('viewhop__mark')
    expect(CSS).toContain('.viewhop.is-holding .viewhop__bar::after { animation: terrain-hold var(--hold-ms, 2000ms) var(--hold-ease, linear) forwards; }')
  })
})
