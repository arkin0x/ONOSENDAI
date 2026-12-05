/**
 * scanHeightLayout.test.tsx - SCAN's height controls on VIEW's row (owner, 2026-12-05: "scan height adjustment buttons
 * are missing..."), measured in a real browser. #1109 moved the fly buttons' dock, which SCAN's controls wore
 * (.flyorbs), onto NUDGE's row and hid it on a touch screen and under 700px wide: on his foldable, unfolded, SCAN was on
 * and there was no height and no SCAN button at all; with a mouse the old round column stood over NUDGE's row.
 *
 * VIEW's bottom with SCAN on, as the app draws it (TouchControls, ChatDock with the star and GOAL, ScanControls, and
 * ViewHotbar and ViewFlyButtons, which stand down in SCAN), with the app's own stylesheet, in headless Chromium, at
 * phones, a foldable unfolded, a tablet and desktops, with a finger and with a mouse. Down, the height, up and SCAN are
 * shown, inside the screen, 44px at the least, on the row's columns in the hotbar's band, SCAN under the visor; nothing
 * overlaps anything, the status line's room included; the keys are printed with a mouse and only with a mouse; and
 * turning SCAN on moves nothing that stays. The menu's columns are stood in for as viewRowLayout.test.tsx does. Nothing
 * is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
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
import { ViewHotbar } from '../../terrain/Hotbar'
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
let scanMarkup = ''
/** SCAN on with a long failure on the status line. */
let scanErrorMarkup = ''

const draw = (): string => [TouchControls, ViewHotbar, ChatDock, ViewFlyButtons, ScanControls].map((c) => renderToString(createElement(c))).join('')

beforeAll(async () => {
  await placeSpawn()
  useCyberspace.getState().cancel()
  useCyberspace.getState().viewHere()
  useViewToggle.setState({ fromMain: true })
  // The cursor off your avatar: RECALL up, and the star and GOAL beside CHAT (GOAL on NUDGE's row).
  const s = useCyberspace.getState()
  useCyberspace.setState({ cursor: { ...s.cursor, x: s.cursor.x + 4n } })
  useNewcomer.setState({ record: { seen: [] } })
  viewMarkup = draw()
  useScan.getState().enter()
  if (!useScan.getState().active) throw new Error('SCAN did not come on')
  useScan.getState().setHeight(13)
  scanMarkup = draw()
  useScan.setState({ result: { kind: 'failed', height: 13, message: 'HOSAKA could not take the job right now because its queue is full. Try again in a few minutes or scan a lower height here.' } })
  scanErrorMarkup = draw()
  useScan.setState({ result: null })
  if (HAVE_CHROMIUM) browser = await chromium.launch()
}, 60_000)
afterAll(async () => { await browser?.close() })

type Measured = {
  boxes: Box[]
  row: Box
  /** SCAN's controls, each with whether it is shown at all. */
  scan: Array<Box & { shown: boolean }>
  line: Box | null
  lineSpill: number
  /** How many printed keys show on SCAN's controls. */
  keys: number
}

async function measure(width: number, height: number, touch: boolean, menu: boolean, html: string): Promise<Measured> {
  const ctx = await browser!.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => r.abort())
  await tab.setContent(page(html, menu))
  const out = await tab.evaluate(() => {
    const box = (e: Element, name: string): Box => { const r = e.getBoundingClientRect(); return { name, l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const shown = (e: Element): boolean => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && e.closest('[style*="display:none"], [hidden]') === null }
    const pick = (sel: string, name: (e: Element, i: number) => string): Box[] => [...document.querySelectorAll(sel)].filter(shown).map((e, i) => box(e, name(e, i)))
    const boxes = [
      ...pick('.terrain-viewbar .terrain-slot', (_e, i) => `slot ${i + 1}`),
      ...pick('.terrain-placehere', () => 'PLACE HERE'),
      ...pick('.touchops > button', (e) => String(e.className).split(' ')[0]),
      ...pick('.nudgebtn', () => 'NUDGE'),
      ...pick('.scanvisor', () => 'SCAN visor'),
      ...pick('.flyorb', (e) => String(e.className).split(' ')[1]),
      ...pick('.hamburger-menu', () => 'MENU'),
      ...pick('.chatdock__chip:not(.goalgroup, .starchip, .goalchip)', () => 'CHAT'),
      ...pick('.starchip, .viewstar', () => 'star'),
      ...pick('.goalchip', () => 'GOAL'),
      ...pick('.scanorbs__step--down', () => 'height down'),
      ...pick('.scanorbs__value', () => 'the height'),
      ...pick('.scanorbs__step--up', () => 'height up'),
      ...pick('.scanorb', () => 'SCAN button'),
      ...pick('.scanorbs__line', () => 'the status line'),
    ]
    const scan = ['.scanorbs__step--down', '.scanorbs__value', '.scanorbs__step--up', '.scanorb'].map((sel) => {
      const e = document.querySelector(sel)
      return e ? { ...box(e, sel), shown: shown(e) } : { name: sel, l: 0, t: 0, r: 0, b: 0, shown: false }
    })
    const lineEl = document.querySelector('.scanorbs__line')
    const first = lineEl?.firstElementChild as HTMLElement | null
    return {
      boxes,
      row: box(document.querySelector('.terraindock--view')!, 'the row'),
      scan,
      line: lineEl ? box(lineEl, 'the status line') : null,
      // How far the words run past the line's own room.
      lineSpill: lineEl && first ? Math.max(0, first.getBoundingClientRect().bottom - lineEl.getBoundingClientRect().bottom) : 0,
      keys: [...document.querySelectorAll('.scanorbs .terrain-key')].filter(shown).length,
    }
  })
  await ctx.close()
  return out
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
      for (const b of [down, up, go]) expect(b.r - b.l, `${b.name} wide enough to tap`).toBeGreaterThanOrEqual(44)
      expect(value.r - value.l, 'the height wide enough for its words').toBeGreaterThanOrEqual(120)
      // On the row's columns: from the row's left edge to its right edge, in the hotbar's band over it.
      expect(Math.abs(down.l - m.row.l)).toBeLessThanOrEqual(1)
      expect(Math.abs(go.r - m.row.r)).toBeLessThanOrEqual(1)
      expect(down.b).toBeLessThan(m.row.t)
      expect(down.l < value.l && value.l < up.l && up.l < go.l, 'down, the height, up, SCAN').toBe(true)
      // SCAN under the visor, its very columns.
      const visor = m.boxes.find((b) => b.name === 'SCAN visor')!
      expect(visor).toBeDefined()
      expect(Math.abs(go.l - visor.l)).toBeLessThanOrEqual(1)
      expect(Math.abs(go.r - visor.r)).toBeLessThanOrEqual(1)
      // Nothing overlaps anything, the status line's kept room included.
      expect(m.boxes.find((b) => b.name === 'GOAL')).toBeDefined()
      expect(overlaps(m.boxes)).toEqual([])
      if (menu) for (const c of m.scan) expect(c.l >= COVER_L - 0.5 && c.r <= w - COVER_R + 0.5, `${c.name} clear of the menu's columns`).toBe(true)
      // Keys printed with a mouse (, . SPACE), none on a touch screen.
      expect(m.keys).toBe(touch ? 0 : 3)
      // Turning SCAN on moves nothing that stays: NUDGE, the visor, the row, MENU, CHAT, the star, GOAL.
      const before = await measure(w, h, touch, menu, viewMarkup)
      expect(before.scan.every((c) => !c.shown)).toBe(true)
      for (const n of ['NUDGE', 'SCAN visor', 'touchops__cancel', 'touchops__commit', 'MENU', 'CHAT', 'star', 'GOAL']) {
        const a = before.boxes.find((b) => b.name === n), b = m.boxes.find((x) => x.name === n)
        expect(a && b, n).toBeTruthy()
        expect(Math.abs(b!.t - a!.t), `${n} moved`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(b!.l - a!.l), `${n} moved`).toBeLessThanOrEqual(0.5)
      }
      // The controls stand where the hotbar stood (its band), so the one swaps for the other.
      const slot1 = before.boxes.find((b) => b.name === 'slot 1')
      if (slot1) expect(Math.abs(down.b - slot1.b), 'on the hotbar\'s foot').toBeLessThanOrEqual(1)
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
