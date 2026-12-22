/**
 * xorBitsChip.test.tsx - the XOR BITS chip beside the other chips, and its values in VIEW (owner item 66, 2026-12-11:
 * "the XOR BITS chip: isn't the same size as the other ones. moving the cursor in VIEW does not change the XOR BITS
 * values").
 *
 * Size: the top-left stack as App.tsx draws it (the status row's CHAIN and count chips, a notice, then the real
 * BitReadout among the statuses), the app's own stylesheet, in headless Chromium at 390x844 with a finger and 1440x900
 * with a mouse. The XOR BITS plate is as tall as the row's chips (--row-h), in the same font size, padding and chamfer,
 * and the whole chip is the tap area: nothing round it is taller than the plate.
 * Values: the opened readout rendered in VIEW with the cursor on two different cells shows two different trg and xor
 * rows (store/useCyberspace.ts readoutPair).
 * Nothing is fetched: the page is set from a string. Skipped, saying so, where Playwright's Chromium is not installed.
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
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => { const hook = real.create(init); return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook) }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { BitReadout } from '../BitReadout'
import { setStatusPanel } from '../statusPanels'
import { useCyberspace } from '../../store/useCyberspace'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('xorBitsChip: Playwright Chromium is not installed here; the chip size test is skipped')

const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]

/** The stack, App.tsx's order: the status row, a notice under it, XOR BITS among the statuses. */
const stack = (bits: string): string => '<div class="instruments instruments--shown">'
  + '<div class="instruments__group instruments__group--row"><div class="explorer"><div class="explorer__chiprow statusrow">'
  + '<button class="explorer__toggle explorer__toggle--compact chamfered is-ok"><span class="explorer__words">CHAIN</span></button>'
  + '<button class="statchip statchip--nearby chamfered"><span class="statchip__n">4</span></button>'
  + '<div class="statchip-wrap" role="status"><button class="statchip statchip--presence chamfered"><span class="statchip__n">2</span></button></div>'
  + '</div></div>'
  + '<div class="hudnotices" role="status"><div class="hudnotices__first"><button class="hudnotice hudnotice--warn chamfered"><span class="hudnotice__words">PUBLISHING PAUSED</span></button></div></div></div>'
  + '<div class="instruments__group instruments__group--return"></div>'
  + `<div class="instruments__group instruments__group--status">${bits}</div>`
  + '<div class="instruments__group instruments__group--toast"></div></div>'

let browser: Browser | null = null
let closedBits = ''
beforeAll(async () => {
  setStatusPanel('bits', false)
  closedBits = renderToString(createElement(BitReadout))
  if (HAVE_CHROMIUM) browser = await layoutBrowser()
}, 90_000)
afterAll(async () => { await browser?.close() })

type Chip = { h: number; font: string; padL: string; padR: string; chamfer: string; spacing: string; t: number; b: number }

describe.skipIf(!HAVE_CHROMIUM)('the XOR BITS chip beside the other chips, in a real browser', () => {
  for (const { name, w, h, touch } of SIZES) {
    it(`${name}: the plate is the row chips' size, font, padding and chamfer, and the whole chip`, async () => {
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
      const tab = await ctx.newPage()
      await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
      await tab.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
        + `<style>${CHAMFER}\n${CSS}\nbody{background:#03070c} *{transition:none !important}</style></head><body><div class="app">${stack(closedBits)}</div></body></html>`)
      const m = await tab.evaluate(() => {
        const one = (sel: string): Chip => {
          const e = document.querySelector(sel)!
          const cs = getComputedStyle(e)
          const r = e.getBoundingClientRect()
          return { h: r.height, font: cs.fontSize, padL: cs.paddingLeft, padR: cs.paddingRight, chamfer: cs.getPropertyValue('--chamfer').trim(), spacing: cs.letterSpacing, t: r.top, b: r.bottom }
        }
        return { chain: one('.explorer__toggle--compact'), stat: one('.statchip'), notice: one('.hudnotice'), plate: one('.bits__plate'), toggle: one('.bits__toggle'), text: document.querySelector('.bits__plate')!.textContent }
      })
      await ctx.close()
      expect(m.text).toBe('XOR BITS')
      expect(m.plate.h, `plate ${m.plate.h}px, CHAIN ${m.chain.h}px`).toBeCloseTo(m.chain.h, 1)
      expect(m.plate.h).toBeCloseTo(m.stat.h, 1)
      expect(m.plate.h).toBeCloseTo(m.notice.h, 1)
      expect(m.plate.font).toBe(m.chain.font)
      expect([m.plate.padL, m.plate.padR]).toEqual([m.chain.padL, m.chain.padR])
      expect(m.plate.chamfer).toBe(m.chain.chamfer)
      expect(m.plate.spacing).toBe(m.chain.spacing)
      // The tap area is the plate: no margin taken back above or below it, nothing round it taller.
      expect(m.toggle.h).toBeCloseTo(m.plate.h, 1)
      expect(m.toggle.t).toBeCloseTo(m.plate.t, 1)
    })
  }
})

describe('XOR BITS values follow VIEW\'s cursor', () => {
  it('the opened readout shows different trg and xor rows for two cursor cells', () => {
    const s = useCyberspace.getState()
    const here = s.position
    useCyberspace.setState({ focus: { position: { ...here }, plane: s.anchorPlane, label: 'VIEW', drive: true, view: true }, exploreIndex: null, spectate: null, transit: null, scaleExp: 0 })
    setStatusPanel('bits', true)
    const rows = (html: string): string[] => [...html.matchAll(/<div class="bits__row--(?:trg|xor)">([\s\S]*?)<\/div>/g)].map((x) => x[1]!.replace(/<[^>]+>/g, ''))
    useCyberspace.setState({ cursor: { ...here, x: here.x ^ 0x01n } })
    const a = rows(renderToString(createElement(BitReadout)))
    useCyberspace.setState({ cursor: { ...here, x: here.x ^ 0x13n } })
    const b = rows(renderToString(createElement(BitReadout)))
    expect(a.length).toBe(6)
    expect(b.length).toBe(6)
    expect(a).not.toEqual(b)
    setStatusPanel('bits', false)
    useCyberspace.setState({ focus: null, cursor: { ...here } })
  })
})
