/**
 * starWalkLayout.test.tsx - MAIN's star while walking (owner, 2026-12-05: "look at the star button while moving. it
 * looks off", then "it looks like a totally different star button while walking. we should just keep the star button
 * while still. remove this other one. while walking, the same star button that you see while still should be there").
 *
 * While WALK runs ahead of the chain the cursor, which your avatar and the camera follow, stands ahead of the proven
 * head. The folded CHAT chip read that as the spot on screen being off your avatar and turned into VIEW's star and GOAL
 * group (hud/StarChip.tsx), a second star drawn over slots 2 and 3 of MAIN's row, CHAT gone. Walking, the cursor is
 * your avatar (lib/starred.ts bottomChip), so MAIN keeps its one star (terrain/TerrainDock.tsx DockStar) and CHAT.
 *
 * MAIN's bottom (the hotbar, the row and the chat dock, as TerrainView, Hotbar, TerrainDock and ChatDock render them,
 * with the app's own stylesheet) is drawn in headless Chromium at 412x915 and 360x800 with a finger, standing still and
 * after the stick has started a walk the way the app does: TERRAIN's WALK (store/useTerrain.ts enter) and a push of the
 * stick (store/walkHold.ts stickHold). Exactly one star either way, at the same box, its chamfered frame on its own
 * box, clear of the hotbar. Nothing is fetched and nothing is published: the page is set from a string, and proofs and
 * relays are stood in for. With STAR_SHOTS set, each case is saved as a picture there (STAR_SHOTS=dir/prefix).
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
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
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { ChatDock } from '../../hud/ChatDock'
import { HotbarSlots } from '../Hotbar'
import { TerrainDock } from '../TerrainDock'
import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { useTerrain } from '../../store/useTerrain'
import { useFluidWalk } from '../../store/fluidSwitch'
import { stickHold } from '../../store/walkHold'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../../hud/ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('starWalkLayout: Playwright Chromium is not installed here; the layout test is skipped')
const SHOTS = process.env.STAR_SHOTS ?? null

const page = (m: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#4f7a52,#9fbf8a)}</style></head>`
  + `<body><div class="app"><button type="button" class="hamburger-menu" aria-label="Show panels"><span class="hamburger-menu__bars"></span></button>${m}</div></body></html>`

/** MAIN's bottom as App and TerrainView draw it: the hotbar and the row inside the view, the chat dock beside it. */
const main = (): string => `<div class="terrainview">${renderToString(createElement(HotbarSlots))}${renderToString(createElement(TerrainDock))}</div>${renderToString(createElement(ChatDock))}`

type Box = [number, number, number, number]
interface Seen {
  /** Every star button that can be seen: its class and box. */
  stars: Array<{ cls: string; box: Box; frame: Box | null }>
  slots: Box[]
  chat: boolean
}

let browser: Browser | null = null
let still = ''
let walking = ''

async function look(html: string, w: number, h: number, shot: string | null): Promise<Seen> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
  try {
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    await tab.setContent(page(html))
    const out = await tab.evaluate(() => {
      const rect = (r: DOMRect): [number, number, number, number] => [r.left, r.top, r.right, r.bottom]
      const shown = (e: Element): boolean => { const st = getComputedStyle(e); const r = e.getBoundingClientRect(); return st.visibility !== 'hidden' && st.display !== 'none' && r.width > 0 && r.height > 0 }
      // A star: any button drawing lucide's star (MAIN's, the folded chat's star chip, VIEW's).
      const stars = [...document.querySelectorAll('button')].filter((b) => b.querySelector('svg.lucide-star') && shown(b)).map((b) => {
        // The chamfered frame is the button's ::before ring (hud/ui/chamfer.css): its box, from its computed inset.
        const r = b.getBoundingClientRect()
        const ring = getComputedStyle(b, '::before')
        const px = (v: string): number => (v.endsWith('px') ? parseFloat(v) : 0)
        const frame: [number, number, number, number] | null = ring.content === 'none' || ring.content === '' ? null
          : [r.left + px(ring.left), r.top + px(ring.top), r.right - px(ring.right), r.bottom - px(ring.bottom)]
        return { cls: String(b.className), box: rect(r), frame }
      })
      const slots = [...document.querySelectorAll('.terrain-hotbar .terrain-slot')].map((e) => rect(e.getBoundingClientRect()))
      const chat = [...document.querySelectorAll('.chatdock__chip:not(.goalgroup, .starchip, .goalchip)')].some(shown)
      return { stars, slots, chat }
    })
    if (shot) await tab.screenshot({ path: shot })
    return out
  } finally {
    await ctx.close()
  }
}

const meet = (a: Box, b: Box): boolean => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5
const round = (b: Box | null): number[] => (b ? b.map(Math.round) : [])

beforeAll(async () => {
  useFluidWalk.setState({ on: false })
  await placeSpawn()
  useCyberspace.getState().cancel()
  // TERRAIN's WALK, as store/useTerrain.ts enter starts it.
  useWalk.getState().enter({ noFall: true })
  useTerrain.setState({ active: true })
  expect(useCyberspace.getState().walking).toBe(true)
  still = main()
  // The stick pushed forward (hud/WalkStick.tsx): a step at once, the cursor ahead of the chain's head.
  stickHold({ fwd: 1, strafe: 0, mag: 1 }, { fwd: 1, strafe: 0 })
  const s = useCyberspace.getState()
  expect(s.cursor).not.toEqual(s.position)
  walking = main()
  stickHold({ fwd: 0, strafe: 0, mag: 0 }, null)
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 60_000)
afterAll(async () => { useWalk.getState().exit(); await browser?.close() })

describe.skipIf(!HAVE_CHROMIUM)('MAIN\'s star while walking, in a real browser', () => {
  for (const [w, h] of [[412, 915], [360, 800]] as const) {
    it(`${w}x${h}: one star, still and walking, at the same box, its frame on it, clear of the hotbar; CHAT stays`, async () => {
      const a = await look(still, w, h, SHOTS && `${SHOTS}-still-${w}x${h}.png`)
      const b = await look(walking, w, h, SHOTS && `${SHOTS}-walking-${w}x${h}.png`)
      for (const seen of [a, b]) {
        expect(seen.stars.map((s) => s.cls.split(' ').slice(0, 2).join(' '))).toEqual(['terraindock__btn terraindock__btn--star'])
        const [star] = seen.stars
        expect(round(star.frame)).toEqual(round(star.box))
        expect(seen.slots.length).toBe(9)
        expect(seen.slots.filter((s) => meet(s, star.box))).toEqual([])
        expect(seen.chat).toBe(true)
      }
      expect(round(b.stars[0].box)).toEqual(round(a.stars[0].box))
    }, 30_000)
  }
})
