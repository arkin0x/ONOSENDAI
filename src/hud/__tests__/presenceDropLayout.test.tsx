/**
 * presenceDropLayout.test.tsx - who is here's open list right under its chip, measured in a real browser (owner,
 * 2026-12-11).
 *
 * "can we make the nearby chip overlay not have a row of empty space between it and its chip button on mobile?" On a
 * phone beside the big compass the status row keeps its fullest case's height (InstrumentStack.tsx fitStatusRow
 * `reserve`), and the list stood under all of it: an empty row between the chip and the list. Now it starts right under
 * its own chip, the row's 6px panel gap between (statusPanels.ts placeDropUnderChip, styles.css .presence--drop).
 *
 * The real PresenceChip, open with two people, rendered with the app's own stylesheet into the row as App.tsx and
 * ChainExplorer.tsx draw it, in headless Chromium at 390x844 and 412x915 upright, in MAIN (the big compass) and VIEW,
 * with NEARBY (as it comes and goes, and at its fullest), NOW PLAYING and the fold arrow in the stack: the list's top
 * is the chip's foot plus 6px, never over the chip. Nothing is fetched: the page is set from a string, every request
 * but data: refused. With NEARBYGAP_SHOTS=before|after each case is also saved as a picture
 * (onosendai/screenshots-nearbygap/). Skipped, saying so, where Playwright's Chromium is not installed.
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
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: (pk: string) => ({ name: pk.startsWith('b') ? 'XOR' : 'stl1988' }) }))
vi.mock('../ProfileBadge', async (orig) => ({ ...(await orig<typeof import('../ProfileBadge')>()), ProfilePic: () => null }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { useCyberspace } from '../../store/useCyberspace'
import { usePresence, type Person } from '../../store/usePresence'
import { PresenceChip } from '../PresenceChip'
import { placeDropUnderChip, useStatusPanel } from '../statusPanels'
import { fitStatusRow } from '../InstrumentStack'
import type { Position } from '../../lib/space'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('presenceDropLayout: Playwright Chromium is not installed here; the open list layout test is skipped')
const SHOTS = process.env.NEARBYGAP_SHOTS ? { dir: '/data/Sync/agents/claude/onosendai/screenshots-nearbygap', tag: process.env.NEARBYGAP_SHOTS } : null

const SIZES = [
  { name: '390x844', w: 390, h: 844 },
  { name: '412x915', w: 412, h: 915 },
]
/** The panel gap under a chip, as every panel dropping from the stack has it (styles.css). */
const GAP = 6

const ME = 'a'.repeat(64)
const here: Position = { x: 5n, y: 5n, z: 5n }
const person = (pubkey: string, lastActive: number): Person => ({
  pubkey, position: { ...here, x: here.x + 1n }, plane: 0, lastActive, type: 'hop', checkedAt: lastActive, actionId: pubkey.slice(0, 8), frozen: false, head: 'pass',
} as Person)

let openChip = ''
let browser: Browser | null = null

const AUDIO = '<div class="statchip-wrap" role="status"><button class="statchip statchip--audio chamfered"><svg width="13" height="13"></svg><span class="statchip__n">1</span></button></div>'
type Case = { name: string; nearby: false | number | 'plus'; audio: boolean }
const CASES: Case[] = [
  { name: 'every chip', nearby: 4, audio: true },
  { name: 'NEARBY at its fullest', nearby: 'plus', audio: true },
  { name: 'no NEARBY', nearby: false, audio: true },
  { name: 'CHAIN and who is here', nearby: false, audio: false },
]

/** The stack as App.tsx draws it: the row (CHAIN, NEARBY, who is here open, NOW PLAYING), the notice line, the fold arrow. */
const stack = (c: Case, view: boolean): string => '<div class="instruments instruments--shown">'
  + '<div class="instruments__group instruments__group--row"><div class="explorer"><div class="explorer__chiprow statusrow">'
  + '<button class="explorer__toggle explorer__toggle--compact chamfered is-ok"><svg class="explorer__icon" width="13" height="13"></svg><span class="explorer__words">CHAIN</span>'
  + '<span class="explorer__bar"><i></i></span><span class="livedot livedot--live"></span><svg class="explorer__chev" width="12" height="12"></svg></button>'
  + (c.nearby === false ? '' : `<button class="statchip statchip--nearby chamfered${c.nearby === 'plus' ? ' is-fresh' : ''}"><svg width="13" height="13"></svg><span class="statchip__n">${c.nearby === 'plus' ? 168 : c.nearby}</span>${c.nearby === 'plus' ? '<span class="statchip__plus">+12</span>' : ''}</button>`)
  + openChip + (c.audio ? AUDIO : '') + '</div></div>'
  + '<div class="hudnotices" role="status"><div class="hudnotices__first"><button class="hudnotice hudnotice--warn chamfered"><span class="hudnotice__words">PUBLISHING PAUSED</span></button></div></div></div>'
  + '<div class="instruments__group instruments__group--return"></div><div class="instruments__group instruments__group--status"></div>'
  + '<div class="instruments__group instruments__group--toast"></div>'
  + '<button class="chipfold chamfered" aria-label="Fold">‹</button></div>'
  + '<div class="compassdock"><div class="compass-3d compass-3d--tappable"><div class="compass-3d__plate chamfered"></div></div></div>'
  + (view ? '' : '<div class="terrainview"></div>')

beforeAll(async () => {
  useCyberspace.setState({
    identity: { ...useCyberspace.getState().identity, pubkey: ME },
    spectate: null, position: here, headPlane: 0, anchor: here, anchorPlane: 0, cursor: here, plane: 0, targets: {},
  } as never)
  const now = Math.floor(Date.now() / 1000)
  usePresence.setState({ loading: false, people: { ['b'.repeat(64)]: person('b'.repeat(64), now - 5), ['c'.repeat(64)]: person('c'.repeat(64), now - 60) } })
  useStatusPanel.setState({ open: 'people' })
  openChip = renderToString(createElement(PresenceChip))
  useStatusPanel.setState({ open: null })
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 90_000)
afterAll(async () => { await browser?.close() })

describe('who is here, open, as rendered', () => {
  it('draws its list as the chip\'s next sibling, the one placeDropUnderChip reads', () => {
    expect(openChip).toMatch(/statchip--presence[^>]*>.*<\/button><div[^>]*presence--drop/)
    expect(openChip).toContain('2 IN THIS SECTOR')
  })
})

describe.skipIf(!HAVE_CHROMIUM)('who is here\'s list right under its chip, in a real browser', () => {
  for (const { name, w, h } of SIZES) {
    for (const mode of ['MAIN', 'VIEW'] as const) {
      it(`${name} ${mode}: the list's top is the chip's foot plus the panel gap, with the stack's other chips there or not`, async () => {
        const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
        const tab = await ctx.newPage()
        await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
        await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
          + `<style>${CHAMFER}\n${CSS}\nbody{background:linear-gradient(160deg,#0a2a3a,#03070c)} *{transition:none !important; animation:none !important}</style></head><body><div class="app"></div></body></html>`)
        const seen: string[] = []
        for (const c of CASES) {
          await tab.evaluate((html) => { document.querySelector('.app')!.innerHTML = html }, stack(c, mode === 'VIEW'))
          // The row fitted to its fullest case and the list placed, as useStatusRowHeight and useDropUnderChip do.
          await tab.evaluate(`(() => { const row = document.querySelector('.statusrow'); const fit = (${fitStatusRow.toString()})(row);`
            + ` row.classList.toggle('statusrow--tight', fit.tight); row.style.minHeight = fit.reserve > 0 ? fit.reserve + 'px' : '';`
            + ` (${placeDropUnderChip.toString()})(document.querySelector('.presence--drop')) })()`)
          const m = await tab.evaluate(() => {
            const r = (q: string): DOMRect => document.querySelector(q)!.getBoundingClientRect()
            const row = document.querySelector('.statusrow') as HTMLElement
            return { chip: r('.statchip--presence'), drop: r('.presence--drop'), row: r('.statusrow'), kept: row.style.minHeight }
          })
          seen.push(`${c.name}: chip foot ${m.chip.bottom}, list top ${m.drop.top}, row foot ${m.row.bottom}, kept ${m.kept || 'none'}`)
          if (SHOTS) await tab.screenshot({ path: `${SHOTS.dir}/${SHOTS.tag}-${name}-${mode.toLowerCase()}-${c.name.replace(/\W+/g, '-').toLowerCase()}.png` })
          expect(m.drop.top, `${c.name}: the list's top`).toBeCloseTo(m.chip.bottom + GAP, 1)
          expect(m.drop.top, `${c.name}: never over the chip`).toBeGreaterThan(m.chip.bottom)
          expect(m.drop.left, `${c.name}: from the row's left edge, as before`).toBeCloseTo(m.row.left, 1)
        }
        console.log(`presenceDrop ${name} ${mode}:\n  ${seen.join('\n  ')}`)
        await ctx.close()
      }, 60_000)
    }
  }
})
