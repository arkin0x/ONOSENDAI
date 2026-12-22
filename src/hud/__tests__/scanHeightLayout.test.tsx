/**
 * scanHeightLayout.test.tsx - SCAN's height controls on VIEW's row (owner, 2026-12-05: "scan height adjustment buttons
 * are missing..."), measured in a real browser. #1109 moved the fly buttons' dock, which SCAN's controls wore
 * (.flyorbs), onto NUDGE's row and hid it on a touch screen and under 700px wide: on his foldable, unfolded, SCAN was on
 * and there was no height and no SCAN button at all; with a mouse the old round column stood over NUDGE's row.
 *
 * VIEW's bottom with SCAN on, as the app draws it (TouchControls, ChatDock with the star and GOAL, ScanControls, and
 * ViewHotbar and ViewFlyButtons, which stand down in SCAN), with the app's own stylesheet, in headless Chromium, at
 * phones, a foldable unfolded, a tablet and desktops, with a finger and with a mouse. Down, the height, up and SCAN are
 * shown, inside the screen, 44px tall at the least, in the hotbar's band on the row's own column edges (down on MENU's
 * column, the height from CHAT's column to RECALL's, up on BAG's (column 7, BAG stands down in SCAN), SCAN on the lit VIEW and under the
 * visor); nothing overlaps anything, the status line's room and the pay terms included; the keys are printed with a
 * mouse and only with a mouse; turning SCAN on moves nothing that stays; and the HOSAKA mark, while HOSAKA computes,
 * meets nothing on VIEW's row and stands down in SCAN (review of #1132: it stood on the down button and NUDGE). VIEW's
 * line clears the screen's centre; with the pad folded PLACE HERE, the line, the mark and the fly buttons meet none of
 * each other; and MAIN, the mark up, is box for box what v2 drew. The menu's columns are stood in for as
 * viewRowLayout.test.tsx does. Nothing
 * is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import 'fake-indexeddb/auto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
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
import { ScanControls } from '../ScanControls'
import { HosakaPulse } from '../HosakaPulse'
import { ViewHotbar } from '../../terrain/Hotbar'
import { HUD_LINE_DECK, HUD_LINE_UNDER, planLine, readLine } from '../../terrain/HudLine'
import { useTerrain } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { withHeld } from '../../lib/terrain/hotbarSlots'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useCyberspace } from '../../store/useCyberspace'
import { useScan } from '../../store/useScan'
import { useViewToggle } from '../../store/viewToggle'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('scanHeightLayout: Playwright Chromium is not installed here; the SCAN layout test is skipped')

const COVER_L = 336
const COVER_R = 316

/** The HOSAKA mark at its own shape: with no picture its alt text stood in, and wrapped taller than the mark ever is. */
const MARK = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="308" height="334"/>')}`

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
/** VIEW with SCAN off (the hotbar up) and on. */
let viewMarkup = ''
/** VIEW with its line saying something (terrain/Hotbar.tsx sayInView: the one line, terrain/HudLine.tsx). */
let viewLineMarkup = ''
let scanMarkup = ''
/** SCAN on with a long failure on the status line. */
let scanErrorMarkup = ''
/** SCAN on at a height HOSAKA computes: the price on SCAN and the pay terms between the rows. */
let scanHosakaMarkup = ''
/** VIEW and SCAN while HOSAKA computes: its mark up. */
let viewPulseMarkup = ''
let scanPulseMarkup = ''
/** VIEW with its line saying its longest words, with and without the HOSAKA mark. */
let viewLongLineMarkup = ''
/** VIEW's line saying the longest messages the app really says there (the tour's refusal, a missing shard). */
const REAL = ['The tour builds nothing. Build once it ends.', 'That shard is no longer in your workshop.', 'Finish or cancel what is lined up first.']
const viewRealLineMarkup: string[] = []
let viewPulseLineMarkup = ''
/** VIEW with its pad folded (no row: App draws no TouchControls) while HOSAKA computes, the CONTROLS chip up; and the
 * same with the line saying its longest words. */
let foldedPulseMarkup = ''
let foldedLineMarkup = ''
/** SCAN on with the pad folded (no row: App draws no TouchControls): plain, at a HOSAKA height, and while HOSAKA
 * computes (its mark up). */
let scanFoldedMarkup = ''
let scanFoldedHosakaMarkup = ''
let scanFoldedPulseMarkup = ''
/** SCAN at the top of this device's range: DEVICE MAX on the plate. */
let scanTopMarkup = ''

/** VIEW's longest line (terrain/Hotbar.tsx sayInView). */
const LONG = 'THAT SHARD IS NOT IN YOUR BAG ANY MORE. PICK ANOTHER ONE FROM THE BAG FIRST'

const drawFolded = (): string => [ViewHotbar, ChatDock, ViewFlyButtons, ScanControls, HosakaPulse].map((c) => renderToString(createElement(c))).join('')
  + '<button class="chip touchhint" aria-label="Show controls">CONTROLS</button>'
const draw = (): string => [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons, ScanControls, HosakaPulse].map((c) => renderToString(createElement(c))).join('')

/** HOSAKA as scanMode.test.ts sets it up: on, ASK, its caps and prices known. */
const LIMITS = { max_hop_height: 30, max_sidestep_height: 31, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 10_000_000, invoice_ttl_seconds: 600 }
const PROVIDER = { version: 1, name: 'HOSAKA', pricing: { hop: [], region_key: [{ max_height: 24, sats: 21, est_time: 'about 1 min', est_seconds: 60 }, { max_height: 30, sats: 900, est_time: 'about 10 min', est_seconds: 600 }] } }

beforeAll(async () => {
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  // The cursor off your avatar: RECALL up in VIEW's slot, the star beside CHAT, ROUTE and HOP HERE on NUDGE's row.
  const s = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...s.cursor, x: s.cursor.x + 4n } })
  useNewcomer.setState({ record: { seen: [] } })
  // Something VIEW places in the slot chosen, so PLACE HERE shows (it hides with nothing placeable in hand).
  useTerrain.setState({ inventory: withHeld({ ...emptyInventory(), slot: 0 }, { kind: 'item', id: 'k', name: 'Key' }, 0) })
  viewMarkup = draw()
  useTerrain.setState({ message: 'TOOLS AND BLOCKS WORK IN FIRST PERSON' })
  viewLineMarkup = draw()
  useTerrain.setState({ message: LONG })
  viewLongLineMarkup = draw()
  for (const words of REAL) { useTerrain.setState({ message: words }); viewRealLineMarkup.push(draw()) }
  useTerrain.setState({ message: null })
  useScan.getState().enter()
  if (!useScan.getState().active) throw new Error('SCAN did not come on')
  useScan.getState().setHeight(13)
  scanMarkup = draw()
  scanFoldedMarkup = drawFolded()
  useScan.setState({ result: { kind: 'failed', height: 13, message: 'HOSAKA could not take the job right now because its queue is full. Try again in a few minutes or scan a lower height here.' } })
  scanErrorMarkup = draw()
  useScan.setState({ result: null })
  useScan.getState().setHeight(99)
  scanTopMarkup = draw()
  if (!/scanorbs__max">DEVICE MAX</.test(scanTopMarkup)) throw new Error('no DEVICE MAX at the top')
  useScan.getState().setHeight(13)
  const cs = useCyberspace.getState()
  useCyberspace.setState({
    cloud: { ...cs.cloud, status: 'idle', job: null, limits: LIMITS as never, provider: PROVIDER as never },
    cloudPrefs: { ...cs.cloudPrefs, mode: 'ask', autoMaxSats: 100 },
  })
  useScan.getState().setHeight(22)
  scanHosakaMarkup = draw()
  scanFoldedHosakaMarkup = drawFolded()
  if (!scanHosakaMarkup.includes('payterms')) throw new Error('no pay terms at a HOSAKA height')
  useScan.getState().setHeight(13)
  useCyberspace.setState({ cloud: { ...useCyberspace.getState().cloud, status: 'computing' } })
  scanPulseMarkup = draw()
  scanFoldedPulseMarkup = drawFolded()
  useScan.getState().exit(true)
  viewPulseMarkup = draw()
  const folded = (): string => [ViewHotbar, ChatDock, ViewFlyButtons, HosakaPulse].map((c) => renderToString(createElement(c))).join('')
    + '<button class="chip touchhint" aria-label="Show controls">CONTROLS</button>'
  foldedPulseMarkup = folded()
  useTerrain.setState({ message: LONG })
  viewPulseLineMarkup = draw()
  foldedLineMarkup = folded()
  useTerrain.setState({ message: null })
  if (!foldedLineMarkup.includes('terrain-placehere') || !foldedLineMarkup.includes('flyorb')) throw new Error('no PLACE HERE or fly buttons with the pad folded')
  if (!viewPulseMarkup.includes('hosaka-pulse') || useScan.getState().active) throw new Error('no HOSAKA mark in VIEW')
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { await browser?.close() })

type Measured = {
  boxes: Box[]
  row: Box
  /** SCAN's controls, each with whether it is shown at all. */
  scan: Array<Box & { shown: boolean }>
  line: Box | null
  lineSpill: number
  /** The row's plates and buttons whose column edges the controls share. */
  edges: Record<'menu' | 'chat' | 'recall' | 'view', Box | null>
  /** The HOSAKA mark, shown or not. */
  pulse: (Box & { shown: boolean }) | null
  /** The height plate's own lines: SCAN HEIGHT, the tags, the MAX line (when it says something). */
  plate: { b: Box | null; tags: Box | null; max: Box | null }
  /** The lit visor's fill colour and the SCAN button's fill image. */
  looks: { visorFill: string; goImage: string }
  /** How many printed keys show on SCAN's controls. */
  keys: number
  /** The height's lines cut short. */
  truncated: string[]
  /** VIEW's line clamped (its words run past the lines it shows). */
  lineCut: boolean
}

async function measure(width: number, height: number, touch: boolean, menu: boolean, html: string): Promise<Measured> {
  const ctx = await browser!.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => r.abort())
  await tab.setContent(page(html.replace(/(class="hosaka-pulse" src=")[^"]*/, `$1${MARK}`), menu))
  // The one line (terrain/HudLine.tsx) picks its own spot with its own code, run as it is in the page, from the app's
  // own layer (where HudLine portals it).
  await tab.addScriptTag({ content: `window.__plan = ${planLine.toString()};\nwindow.__read = ${readLine.toString()};` })
  const out = await tab.evaluate((sel) => {
    const hud = document.querySelector('.hudline') as HTMLElement | null
    if (hud) {
      document.querySelector('.app')!.append(hud)
      const w = window as unknown as { __plan: unknown; __read: (...a: unknown[]) => { left: number; top: number; width: number; small?: boolean } | 'hold' | null }
      for (let i = 0; i < 2; i++) {
        const spot = w.__read(document, window, hud, hud.querySelector('.hudline__probe'), w.__plan, sel)
        if (spot && spot !== 'hold') Object.assign(hud.style, { left: `${spot.left}px`, top: `${spot.top}px`, width: `${spot.width}px`, right: 'auto', bottom: 'auto' })
        hud.classList.toggle('hudline--small', !!(spot && spot !== 'hold' && spot.small))
      }
    }
    const box = (e: Element, name: string): Box => { const r = e.getBoundingClientRect(); return { name, l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const shown = (e: Element): boolean => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && e.closest('[style*="display:none"], [hidden]') === null }
    const pick = (sel: string, name: (e: Element, i: number) => string): Box[] => [...document.querySelectorAll(sel)].filter(shown).map((e, i) => box(e, name(e, i)))
    const boxes = [
      ...pick('.terrain-viewbar .terrain-slot', (_e, i) => `slot ${i + 1}`),
      ...pick('.terrain-placehere', () => 'PLACE HERE'),
      ...pick('.touchops > button', (e) => String(e.className).split(' ')[0]),
      ...pick('.nudgebtn', () => 'NUDGE'),
      ...pick('.terraindock__btn--bag', () => 'BAG'),
      ...pick('.scanvisor', () => 'SCAN visor'),
      ...pick('.flyorb', (e) => String(e.className).split(' ')[1]),
      ...pick('.hamburger-menu', () => 'MENU'),
      ...pick('.chatdock__chip:not(.goalgroup, .starchip, .goalchip)', () => 'CHAT'),
      ...pick('.starchip, .viewstar', () => 'star'),
      ...pick('.goalchip', () => 'GOAL'),
      ...pick('.routebtn', () => 'ROUTE'),
      ...pick('.viewhop', () => 'HOP HERE'),
      ...pick('.scanorbs__step--down', () => 'height down'),
      ...pick('.scanorbs__value', () => 'the height'),
      ...pick('.scanorbs__step--up', () => 'height up'),
      ...pick('.scanorb', () => 'SCAN button'),
      ...pick('.scanorbs__line', () => 'the status line'),
      ...pick('.scanorbs__terms .payterms', () => 'the pay terms'),
      ...pick('.hosaka-pulse', () => 'HOSAKA mark'),
      ...pick('.hudline__text:not(.hudline__probe)', () => 'VIEW\'s line'),
      ...pick('.touchhint', () => 'CONTROLS'),
    ]
    const scan = ['.scanorbs__step--down', '.scanorbs__value', '.scanorbs__step--up', '.scanorb'].map((sel) => {
      const e = document.querySelector(sel)
      return e ? { ...box(e, sel), shown: shown(e) } : { name: sel, l: 0, t: 0, r: 0, b: 0, shown: false }
    })
    const lineEl = document.querySelector('.scanorbs__line')
    const first = lineEl?.firstElementChild as HTMLElement | null
    return {
      boxes,
      row: (() => { const e = document.querySelector('.terraindock--view'); return e ? box(e, 'the row') : { name: 'the row', l: 0, t: 0, r: 0, b: 0 } })(),
      scan,
      line: lineEl ? box(lineEl, 'the status line') : null,
      // How far the words run past the line's own room.
      lineSpill: lineEl && first ? Math.max(0, first.getBoundingClientRect().bottom - lineEl.getBoundingClientRect().bottom) : 0,
      keys: [...document.querySelectorAll('.scanorbs .terrain-key')].filter(shown).length,
      // The height's lines cut short (an ellipsis): SCAN HEIGHT, the tags' line, and each tag where it is a line.
      truncated: [...document.querySelectorAll('.scanorbs__value b, .scanorbs__tags, .scanorbs__tags > .scanorbs__tag')]
        .filter((e) => shown(e) && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth)
        .map((e) => e.textContent ?? ''),
      lineCut: (() => { const e = document.querySelector('.hudline__text:not(.hudline__probe)'); return !!e && shown(e) && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1) })(),
      edges: {
        menu: (() => { const e = document.querySelector('.terraindock__plate--menu'); return e ? box(e, 'MENU plate') : null })(),
        chat: (() => { const e = document.querySelector('.terraindock__plate--chat'); return e ? box(e, 'CHAT plate') : null })(),
        recall: (() => { const e = document.querySelector('.touchops > .touchops__cancel'); return e ? box(e, 'RECALL') : null })(),
        // VIEW's slot: VIEW, or RECALL in it while the cursor is off your avatar (owner, 2026-12-07, item 20).
        view: (() => { const e = document.querySelector('.touchops > .touchops__commit, .touchops > .touchops__recall'); return e ? box(e, 'VIEW') : null })(),
      },
      pulse: (() => { const e = document.querySelector('.hosaka-pulse'); return e ? { ...box(e, 'HOSAKA mark'), shown: shown(e) } : null })(),
      plate: {
        b: (() => { const e = document.querySelector('.scanorbs__value b'); return e ? box(e, 'SCAN HEIGHT') : null })(),
        tags: (() => { const e = document.querySelector('.scanorbs__tags'); return e ? box(e, 'the tags') : null })(),
        max: (() => { const e = document.querySelector('.scanorbs__max'); return e && e.textContent ? box(e, 'the MAX line') : null })(),
      },
      looks: {
        visorFill: (() => { const e = document.querySelector('.scanvisor'); return e ? getComputedStyle(e).backgroundColor : '' })(),
        goImage: (() => { const e = document.querySelector('.scanorb'); return e ? getComputedStyle(e).backgroundImage : '' })(),
      },
    }
  }, { under: HUD_LINE_UNDER, deck: HUD_LINE_DECK })

  await ctx.close()
  return out
}

/** Clear of the screen's centre, where the cursor's cube stands in VIEW: its box (about 32px across at VIEW's distance)
 * and 40px more, either way (review of #1132: 26px under the centre still read as words hanging off the cursor). */
const RETICLE = 56
function clearOfCentre(b: Box, w: number, h: number): boolean {
  return b.r <= w / 2 - RETICLE || b.l >= w / 2 + RETICLE || b.b <= h / 2 - RETICLE || b.t >= h / 2 + RETICLE
}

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

describe.skipIf(!HAVE_CHROMIUM)('SCAN\'s height controls on VIEW\'s row, in a real browser', () => {
  // [name, width, height, a finger, the menu's columns open]
  const cases: Array<[string, number, number, boolean, boolean]> = [
    ['a 390x844 phone', 390, 844, true, false],
    ['a 412x915 phone', 412, 915, true, false],
    ['a 360x800 phone', 360, 800, true, false],
    ['700x900, a finger', 700, 900, true, false],
    ['a foldable unfolded, 840x1000, a finger', 840, 1000, true, false],
    ['a tablet, 768x1024, a finger', 768, 1024, true, false],
    ['768x1024 with a mouse', 768, 1024, false, false],
    ['a 412 mouse window', 412, 915, false, false],
    ['a phone on its side, 844x390', 844, 390, true, false],
    ['1280x800 desktop', 1280, 800, false, false],
    ['1280x800 desktop, menu open', 1280, 800, false, true],
    ['1920x1080 desktop', 1920, 1080, false, false],
    ['1920x1080 desktop, menu open', 1920, 1080, false, true],
  ]
  for (const [name, w, h, touch, menu] of cases) {
    it(`${name}: down, the height, up and SCAN shown, on screen, on the row's columns, overlapping nothing; nothing moves`, async () => {
      const m = await measure(w, h, touch, menu, scanMarkup)
      for (const c of m.scan) {
        expect(c.shown, `${c.name} shown`).toBe(true)
        expect(c.l >= -0.5 && c.r <= w + 0.5 && c.t >= -0.5 && c.b <= h + 0.5, `${c.name} on screen`).toBe(true)
        expect(c.b - c.t, `${c.name} tall enough to tap`).toBeGreaterThanOrEqual(44)
      }
      const [down, value, up, go] = m.scan
      expect(value.r - value.l, 'the height wide enough for its words').toBeGreaterThanOrEqual(120)
      // On the row's own column edges, in the hotbar's band over it (review of #1132: at 360 down was 44px against
      // MENU's 37px column, up stood mid-RECALL and SCAN ran 8px wider than VIEW).
      const { menu: menuPlate, chat, view } = m.edges
      expect(menuPlate && chat && view, 'the row\'s plates and buttons').toBeTruthy()
      const before = await measure(w, h, touch, menu, viewMarkup)
      const slot6 = before.boxes.find((b) => b.name === 'slot 6')!
      const near = (a: number, b: number, what: string): void => { expect(Math.abs(a - b), what).toBeLessThanOrEqual(1) }
      near(down.l, menuPlate!.l, 'down on MENU\'s column, left'); near(down.r, menuPlate!.r, 'down on MENU\'s column, right')
      near(value.l, chat!.l, 'the height from CHAT\'s column')
      // The height to column 6's right edge (where STOP stands when there is one), up in column 7, where BAG stands while
      // the hotbar is up (#1133).
      near(value.r, slot6.r, 'the height to column 6\'s right edge')
      near(up.r - up.l, down.r - down.l, 'up one column wide, as down')
      expect(value.r, 'the height ends before up').toBeLessThan(up.l)
      near(go.l, view!.l, 'SCAN on VIEW\'s columns, left'); near(go.r, view!.r, 'SCAN on VIEW\'s columns, right')
      expect(down.b).toBeLessThan(m.row.t)
      // The visor on the top bar's columns 5 and 6, between PLACE HERE and ROUTE (owner, 2026-12-07, item 19: NUDGE,
      // PLACE HERE, SCAN, ROUTE, HOP HERE), no longer over SCAN's own button.
      const visor = m.boxes.find((b) => b.name === 'SCAN visor')!
      expect(visor).toBeDefined()
      near(visor.l, before.boxes.find((b) => b.name === 'slot 5')!.l, 'the visor from column 5')
      near(visor.r, slot6.r, 'the visor to column 6')
      // Nothing overlaps anything, the status line's kept room included: ROUTE and HOP HERE stand down for it, and GOAL
      // is gone from VIEW (owner, 2026-12-07, item 18).
      expect(m.boxes.find((b) => b.name === 'GOAL')).toBeUndefined()
      expect(m.boxes.find((b) => b.name === 'ROUTE')).toBeUndefined()
      expect(m.boxes.find((b) => b.name === 'HOP HERE')).toBeUndefined()
      expect(overlaps(m.boxes)).toEqual([])
      if (menu) for (const c of m.scan) expect(c.l >= COVER_L - 0.5 && c.r <= w - COVER_R + 0.5, `${c.name} clear of the menu's columns`).toBe(true)
      // Keys printed with a mouse (, . SPACE), none on a touch screen.
      expect(m.keys).toBe(touch ? 0 : 3)
      expect(m.truncated, 'the height\'s lines cut short').toEqual([])
      // Turning SCAN on moves nothing that stays: NUDGE, the visor, RECALL, MENU, CHAT, the star.
      expect(before.scan.every((c) => !c.shown)).toBe(true)
      for (const n of ['NUDGE', 'SCAN visor', 'touchops__cancel', 'MENU', 'CHAT', 'star']) {
        const a = before.boxes.find((b) => b.name === n), b = m.boxes.find((x) => x.name === n)
        expect(a && b, n).toBeTruthy()
        expect(Math.abs(b!.t - a!.t), `${n} moved`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(b!.l - a!.l), `${n} moved`).toBeLessThanOrEqual(0.5)
      }
      const bag = before.boxes.find((b) => b.name === 'BAG')
      expect(bag, 'BAG on VIEW\'s row (VIEW from MAIN)').toBeDefined()
      near(up.l, bag!.l, 'up on BAG\'s column, left'); near(up.r, bag!.r, 'up on BAG\'s column, right')
      expect(m.boxes.find((b) => b.name === 'BAG'), 'BAG stands down in SCAN').toBeUndefined()
      // The controls stand where the hotbar stood (its band), so the one swaps for the other.
      const slot1 = before.boxes.find((b) => b.name === 'slot 1')
      expect(slot1, 'the hotbar in VIEW').toBeDefined()
      near(down.b, slot1!.b, 'on the hotbar\'s foot'); near(down.t, slot1!.t, 'the hotbar\'s height')
      // NUDGE's row keeps the gap the hotbar keeps over the row, in VIEW and in SCAN (owner, 2026-12-05: "why is there so
      // much space above the hotbar? that space should not be there. bring the nudge row of buttons down").
      const nudgeV = before.boxes.find((b) => b.name === 'NUDGE')!, nudgeS = m.boxes.find((b) => b.name === 'NUDGE')!
      near(slot1!.t - nudgeV.b, before.row.t - slot1!.b, 'VIEW: NUDGE\'s row to the hotbar, as the hotbar to the row')
      near(down.t - nudgeS.b, m.row.t - down.b, 'SCAN: NUDGE\'s row to the controls, as the controls to the row')
      // VIEW's line, saying something, stands over NUDGE's row and meets nothing.
      const said = await measure(w, h, touch, menu, viewLineMarkup)
      const line = said.boxes.find((b) => b.name === 'VIEW\'s line')
      expect(line, 'VIEW\'s line shown').toBeDefined()
      expect(line!.l >= -0.5 && line!.r <= w + 0.5 && line!.t >= -0.5, 'VIEW\'s line on screen').toBe(true)
      // Where the one line stands (terrain/HudLine.tsx, #1137): its top edge 60px or more under the middle, or on a short
      // screen as far beside the cross; never cut, meeting nothing (the visor, NUDGE's row, the hotbar).
      const placed = (l: Box, what: string): void => {
        const under = l.t >= h / 2 + 59.5
        if (h <= 520) expect(under || l.l >= w / 2 + 59.5 || l.r <= w / 2 - 59.5, `${what} under the cut or beside the cross`).toBe(true)
        else expect(under, `${what} under the cut`).toBe(true)
      }
      placed(line!, 'the line')
      expect(said.lineCut, 'the line cut short').toBe(false)
      expect(overlaps(said.boxes)).toEqual([])
      // Its longest words too, and either way clear of the screen's centre, where the cursor stands in VIEW (review of
      // #1132: at 844x390 the line sat on it).
      const long = await measure(w, h, touch, menu, viewLongLineMarkup)
      const longLine = long.boxes.find((b) => b.name === 'VIEW\'s line')!
      expect(longLine.l >= -0.5 && longLine.r <= w + 0.5 && longLine.t >= -0.5, 'the long line on screen').toBe(true)
      placed(longLine, 'the long line')
      expect(long.lineCut, 'the long line cut short').toBe(false)
      expect(overlaps(long.boxes)).toEqual([])
      for (const l of [line!, longLine]) expect(clearOfCentre(l, w, h), `the line clear of the centre: ${JSON.stringify(l)}`).toBe(true)
    }, 30_000)
  }

  for (const [name, w, h, touch, menu] of cases) {
    it(`${name}: at a HOSAKA height the pay terms show between the rows, on screen, meeting nothing`, async () => {
      const m = await measure(w, h, touch, menu, scanHosakaMarkup)
      const terms = m.boxes.find((b) => b.name === 'the pay terms')
      expect(terms, 'the pay terms shown').toBeDefined()
      expect(terms!.l >= -0.5 && terms!.r <= w + 0.5, 'the pay terms on screen').toBe(true)
      expect(terms!.b, 'over the controls').toBeLessThanOrEqual(m.scan[0].t)
      expect(overlaps(m.boxes)).toEqual([])
    }, 30_000)

    it(`${name}: the HOSAKA mark meets nothing on VIEW's row while HOSAKA computes, and stands down in SCAN`, async () => {
      const v = await measure(w, h, touch, menu, viewPulseMarkup)
      expect(v.pulse?.shown, 'the mark shown in VIEW').toBe(true)
      const p = v.pulse!
      expect(p.l >= -0.5 && p.r <= w + 0.5 && p.t >= -0.5 && p.b <= h + 0.5, 'the mark on screen').toBe(true)
      expect(overlaps(v.boxes)).toEqual([])
      // VIEW's line yields to the mark.
      const vl = await measure(w, h, touch, menu, viewPulseLineMarkup)
      expect(vl.boxes.find((b) => b.name === 'VIEW\'s line'), 'VIEW\'s line shown').toBeDefined()
      expect(overlaps(vl.boxes)).toEqual([])
      const sc = await measure(w, h, touch, menu, scanPulseMarkup)
      expect(sc.pulse?.shown, 'the mark in SCAN').toBe(false)
      expect(overlaps(sc.boxes)).toEqual([])
    }, 30_000)
  }

  for (const [w, h] of [[667, 375], [640, 360], [568, 320]] as const) {
    it(`a small phone on its side, ${w}x${h}: every real message VIEW says reads whole, clear of the visor and the centre (review of #1132: three lines cut them all at 568)`, async () => {
      for (const html of viewRealLineMarkup) {
        const m = await measure(w, h, true, false, html)
        const line = m.boxes.find((b) => b.name === 'VIEW\'s line')!
        const visor = m.boxes.find((b) => b.name === 'SCAN visor')!
        expect(m.lineCut, 'the message cut short').toBe(false)
        expect(visor, 'the visor').toBeDefined()
        expect(line.r <= w + 0.5 && line.t >= -0.5, 'on screen').toBe(true)
        expect(clearOfCentre(line, w, h), 'clear of the centre').toBe(true)
        expect(overlaps(m.boxes)).toEqual([])
      }
    }, 60_000)
  }

  for (const [w, h] of [[667, 375], [568, 320]] as const) {
    it(`a small phone on its side, ${w}x${h}: words longer than any real message read whole too (never cut), clear of the visor and the centre`, async () => {
      const m = await measure(w, h, true, false, viewLongLineMarkup)
      const line = m.boxes.find((b) => b.name === 'VIEW\'s line')!
      const visor = m.boxes.find((b) => b.name === 'SCAN visor')!
      expect(line && visor).toBeTruthy()
      expect(line.r <= w + 0.5 && line.t >= -0.5, 'on screen').toBe(true)
      expect(m.lineCut, 'cut short').toBe(false)
      expect(clearOfCentre(line, w, h), 'clear of the centre').toBe(true)
      expect(overlaps(m.boxes)).toEqual([])
    }, 30_000)
  }

  it('the lit visor keeps the dark plate; only the button that runs the scan is solid (review of #1132: both read lit over a pale scene)', async () => {
    const m = await measure(412, 915, true, false, scanMarkup)
    const rgb = /rgba?\((\d+), (\d+), (\d+)/.exec(m.looks.visorFill)
    expect(rgb, m.looks.visorFill).not.toBeNull()
    expect(Math.max(Number(rgb![1]), Number(rgb![2]), Number(rgb![3])), 'the lit visor\'s fill is the dark plate').toBeLessThan(40)
    expect(m.looks.goImage).toMatch(/linear-gradient/)
  }, 30_000)

  for (const [name, w, h, touch] of [['a 360 phone', 360, 800, true], ['a 412 phone', 412, 915, true], ['the foldable', 840, 1000, true], ['1280 with a mouse', 1280, 800, false]] as const) {
    it(`${name}: DEVICE MAX at the top of the range moves neither line on the plate and meets neither`, async () => {
      const mid = await measure(w, h, touch, false, scanMarkup)
      const top = await measure(w, h, touch, false, scanTopMarkup)
      expect(mid.plate.max, 'no MAX line below the top').toBeNull()
      const { b, tags, max } = top.plate
      expect(b && tags && max).toBeTruthy()
      expect(Math.abs(b!.t - mid.plate.b!.t), 'SCAN HEIGHT moved').toBeLessThanOrEqual(0.5)
      expect(Math.abs(tags!.t - mid.plate.tags!.t), 'the tags moved').toBeLessThanOrEqual(0.5)
      // Centred on the plate, and the MAX line on its bottom edge, inside it, under the tags.
      const value = top.scan[1]
      expect(Math.abs((b!.t + tags!.b) / 2 - (value.t + value.b) / 2), 'the two lines centred').toBeLessThanOrEqual(1)
      expect(max!.t, 'MAX under the tags').toBeGreaterThanOrEqual(tags!.b - 0.5)
      expect(max!.b, 'MAX inside the plate').toBeLessThanOrEqual(value.b + 0.5)
    }, 30_000)
  }

  // VIEW with its pad folded: the HOSAKA mark at its own place (as on v2), PLACE HERE, VIEW's line and the fly buttons
  // meet none of each other (review of #1132: PLACE HERE stood 82x29 on the line at 412, the mark on the back button).
  for (const [w, h, touch] of [[360, 800, true], [412, 915, true], [390, 844, true], [768, 1024, true], [844, 390, true], [840, 1000, true], [1000, 800, false]] as const) {
    it(`VIEW with the pad folded at ${w}x${h}${touch ? '' : ' with a mouse'}: PLACE HERE, the line, the HOSAKA mark and the fly buttons meet none of each other`, async () => {
      for (const html of [foldedPulseMarkup, foldedLineMarkup]) {
        const m = await measure(w, h, touch, false, html)
        const mark = m.boxes.find((b) => b.name === 'HOSAKA mark')
        expect(mark, 'the mark shown').toBeDefined()
        expect(mark!.l >= -0.5 && mark!.r <= w + 0.5 && mark!.t >= -0.5 && mark!.b <= h + 0.5, 'the mark on screen').toBe(true)
        const four = m.boxes.filter((b) => b.name === 'PLACE HERE' || b.name === 'VIEW\'s line' || b.name === 'HOSAKA mark' || b.name.startsWith('flyorb--'))
        if (html === foldedLineMarkup) expect(four.some((b) => b.name === 'VIEW\'s line'), 'the line shown').toBe(true)
        expect(overlaps(four)).toEqual([])
        const line = m.boxes.find((b) => b.name === 'VIEW\'s line')
        if (line) expect(clearOfCentre(line, w, h), 'the line clear of the centre').toBe(true)
      }
    }, 30_000)
  }

  it('a long failure stays inside the status line\'s room on NUDGE\'s row and meets nothing (a 360 phone and the foldable)', async () => {
    for (const [w, h] of [[360, 800], [840, 1000]] as const) {
      const m = await measure(w, h, true, false, scanErrorMarkup)
      expect(m.line).not.toBeNull()
      expect(m.lineSpill).toBeLessThanOrEqual(1)
      expect(overlaps(m.boxes)).toEqual([])
    }
  }, 30_000)
})

/** MAIN's bottom as desktopTouchLayout.test.ts draws it, with the HOSAKA mark up while a job computes. */
function mainPage(css: string, touch: boolean, menu: boolean): string {
  const slot = (n: number, cls = ''): string => `<button class="terrain-slot${cls}"><span class="terrain-slot__num">${n}</span><span class="terrain-slot__count"></span></button>`
  const slots = [slot(1, ' terrain-slot--compiler'), slot(2, ' is-on'), ...[3, 4, 5, 6, 7, 8, 9].map((n) => slot(n))].join('')
  const root = menu ? '--hud-cover-l: 336px; --hud-cover-r: 316px; --terrain-keys-h: 33px;' : '--terrain-keys-h: 14px;'
  return `<!doctype html><html style="${root}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHAMFER}\n${css}</style></head><body>`
    + '<div class="app">'
    + (menu ? '<div class="hud hud--menu" style="display:none"><div class="hud__col hud__col--left"></div><div class="hud__col hud__col--right"></div></div>' : '')
    + '<button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>'
    + '<div class="terrainview">'
    + `<div class="terrain-hotbar">${slots}<button type="button" class="terrain-gravity chamfered">GRAVITY<kbd class="terrain-key">Z</kbd></button></div>`
    + '<div class="terrain-tools">'
    + '<button class="terrain-act terrain-act--place">PLACE<kbd class="terrain-key">E</kbd></button>'
    + '<span class="terrain-tools__slot terrain-tools__slot--smash"><button class="terrain-act terrain-act--smash is-bare">SMASH<kbd class="terrain-key">F</kbd><span class="terrain-act__bar"></span></button></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--air"><span class="terrain-air"><button class="terrain-air__btn"></button><button class="terrain-air__value">3</button><button class="terrain-air__btn"></button></span><span class="terrain-air__hint">WHEEL</span></span>'
    + '<span class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act terrain-act--survey">SURVEY<kbd class="terrain-key">G</kbd><span class="terrain-act__bar"></span></button></span>'
    + '</div>'
    + `<div class="terraindock${touch ? ' terraindock--touch' : ''}"></div>`
    + '</div>'
    + '<div><div class="touchpad touchpad--mode-walk touchpad--terrain"><span class="walkstick-slot"><div class="walkstick-home walkstick-home--keys is-terrain"><span class="walkstick-home__caps"><span class="walkstick-home__cap walkstick-home__cap--w">W</span><span class="walkstick-home__cap walkstick-home__cap--a">A</span><span class="walkstick-home__cap walkstick-home__cap--s">S</span><span class="walkstick-home__cap walkstick-home__cap--d">D</span></span><span class="walkstick-home__word">MOVE</span></div></span></div></div>'
    + '<div><div class="walkside"><button class="touchpad__key touchpad__key--jump"><span class="touchpad__sub">JUMP</span><span class="touchpad__keyhint">SPACE</span></button><button class="touchpad__key touchpad__key--down"><span class="touchpad__sub">DOWN</span><span class="touchpad__keyhint">C</span></button></div></div>'
    + '<img class="hosaka-pulse" src="data:," alt="" width="308" height="334">'
    + '</div></body></html>'
}

/** The stylesheet where this branch left v2 (git merge-base), or null where git or v2 is not to hand. */
const V2_CSS = ((): string | null => {
  try {
    const opts = { cwd: fileURLToPath(new URL('../../..', import.meta.url)), encoding: 'utf8' as const, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'] }
    const base = execFileSync('git', ['merge-base', 'HEAD', 'origin/v2'], opts).trim()
    return execFileSync('git', ['show', `${base}:src/styles.css`], { ...opts, maxBuffer: 64 * 1024 * 1024 })
  } catch { return null }
})()

describe.skipIf(!HAVE_CHROMIUM || V2_CSS === null)('MAIN as v2 left it, the HOSAKA mark up (review of #1132: this change is VIEW\'s only)', () => {
  // With the menu's columns open beside the scene on a touch screen the right thumb's cluster (JUMP and DOWN, SMASH,
  // SURVEY, PLACE and the ghost block's distance) slides inboard as one group (owner, 2026-12-09; airStripLayout.test.ts
  // measures it). There everything else is compared; a closed menu and a phone compare the cluster too.
  const where = async (css: string, w: number, h: number, touch: boolean, menu: boolean): Promise<string[]> => {
    const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
    try {
      const tab = await ctx.newPage()
      await tab.route('**/*', (r) => r.abort())
      await tab.setContent(mainPage(css, touch, menu))
      // The columns are beside the scene exactly when the app has turned the right one into a shift.
      const slid = await tab.evaluate(() => {
        const probe = document.createElement('div')
        probe.style.cssText = 'position: absolute; width: var(--hud-shift-r); height: 1px'
        document.body.append(probe)
        const w = probe.getBoundingClientRect().width
        probe.remove()
        return w > 0
      })
      return await tab.evaluate((skip) => [...document.querySelectorAll('.app *')].filter((e) => !skip || !e.closest('.walkside, .terrain-tools')).map((e) => {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e)
        return `${String(e.className)} ${cs.display} ${cs.visibility} ${r.left},${r.top},${r.width}x${r.height}`
      }), touch && slid)
    } finally {
      await ctx.close()
    }
  }
  for (const [w, h, touch, menu] of [[360, 800, true, false], [412, 915, true, false], [768, 1024, true, false], [840, 1000, true, false], [844, 390, true, false], [1000, 800, false, false], [1280, 800, true, false], [1280, 800, false, true], [1920, 1080, true, true]] as const) {
    it(`${w}x${h}${touch ? ', a finger' : ', a mouse'}${menu ? ', the menu open' : ''}: every box in MAIN, the mark and the stick included, where v2 drew it`, async () => {
      const now = await where(CSS, w, h, touch, menu)
      const then = await where(V2_CSS!, w, h, touch, menu)
      expect(now.some((x) => x.startsWith('hosaka-pulse '))).toBe(true)
      expect(now).toEqual(then)
    }, 30_000)
  }
})

describe.skipIf(!HAVE_CHROMIUM)('SCAN on with the pad folded: the controls where v2 stood them, over the menu button (review of #1132)', () => {
  // [name, width, height, a finger]
  const sizes: Array<[string, number, number, boolean]> = [
    ['1280x800 with a mouse', 1280, 800, false],
    ['a phone on its side, 844x390', 844, 390, true],
    ['a 412x915 phone', 412, 915, true],
    ['a 360x800 phone', 360, 800, true],
    ['a foldable unfolded, 840x1000', 840, 1000, true],
    ['1920x1080 with a mouse', 1920, 1080, false],
  ]
  for (const [name, w, h, touch] of sizes) {
    it(`${name}: down, the height, up and SCAN shown, on screen, in v2's dock over the menu button (a phone on its side: the hotbar's band), meeting nothing`, async () => {
      for (const html of [scanFoldedMarkup, scanFoldedHosakaMarkup, scanFoldedPulseMarkup]) {
        const m = await measure(w, h, touch, false, html)
        for (const c of m.scan) {
          expect(c.shown, `${c.name} shown`).toBe(true)
          expect(c.l >= -0.5 && c.r <= w + 0.5 && c.t >= -0.5 && c.b <= h + 0.5, `${c.name} on screen`).toBe(true)
          expect(c.b - c.t, `${c.name} tall enough to tap`).toBeGreaterThanOrEqual(44)
        }
        const [down, value, up, go] = m.scan
        expect(go.l).toBeGreaterThanOrEqual(value.r)
        const menuBtn = m.boxes.find((b) => b.name === 'MENU')!
        expect(menuBtn, 'the menu button').toBeDefined()
        if (h > 520) {
          // v2's dock: up, the height and down in one column, SCAN to its right, over the menu button on its left edge.
          expect(up.b).toBeLessThanOrEqual(value.t + 0.5)
          expect(value.b).toBeLessThanOrEqual(down.t + 0.5)
          expect(Math.abs(up.l + 22 - (value.l + value.r) / 2), 'up over the height').toBeLessThanOrEqual(1)
          expect(Math.abs(value.l - menuBtn.l), 'the dock on the menu button\'s left edge').toBeLessThanOrEqual(1)
          expect(down.b, 'over the menu button').toBeLessThanOrEqual(menuBtn.t)
        } else {
          // A phone on its side: v2's place beside the menu button is CHAT's, the star's and GOAL's now, so the hotbar's
          // band (free in SCAN), as on VIEW's row: down, the height, up and SCAN in a row, clear of the centre.
          const slot1 = (await measure(w, h, touch, false, foldedPulseMarkup)).boxes.find((b) => b.name === 'slot 1')!
          expect(Math.abs(down.b - slot1.b), 'on the hotbar\'s foot').toBeLessThanOrEqual(1)
          expect(Math.abs(down.l - slot1.l), 'from the hotbar\'s left').toBeLessThanOrEqual(1)
          for (const n of ['the status line', 'the pay terms']) {
            const b = m.boxes.find((x) => x.name === n)
            if (b) expect(clearOfCentre(b, w, h), `${n} clear of the centre`).toBe(true)
          }
        }
        // SCAN's controls, its line, its pay terms and the HOSAKA mark meet nothing.
        const ours = new Set(['height down', 'the height', 'height up', 'SCAN button', 'the status line', 'the pay terms', 'HOSAKA mark'])
        expect(overlaps(m.boxes).filter((x) => x.split(' x ').some((n) => ours.has(n)))).toEqual([])
        if (html === scanFoldedHosakaMarkup) expect(m.boxes.find((b) => b.name === 'the pay terms'), 'the pay terms shown').toBeDefined()
        if (html === scanFoldedPulseMarkup) expect(m.pulse?.shown, 'the HOSAKA mark, as on v2').toBe(true)
        expect(m.keys).toBe(touch ? 0 : 3)
        // The time estimate and the other tags whole (review of #1132: UNKNOWN · UNDER 1 SEC cut short in the column).
        expect(m.truncated, 'the height\'s lines cut short').toEqual([])
      }
    }, 30_000)
  }
})

