/**
 * thumbButtonColors.test.tsx - one look for the right thumb's buttons (owner, 2026-12-11), measured in a real browser
 * with the app's own stylesheet:
 *
 * - "survey, smash, and place are all slightly different border, bg, icon, and text colors. Jump and Down are
 *   'correct'": idle, SMASH (fist and hammer alike), SURVEY and PLACE have JUMP's line, fill, icon and word colours.
 * - "the survey button border and bright mint is nice for an ACTIVE state color (while pressing/holding)": pressed or
 *   held, all five (JUMP and DOWN too) take the one lit look, the mint line, word and icon.
 * - "while in GO mode the VIEW button was supposed to be GO with an appropriate icon that is not footsteps. probably a
 *   person silhouette. and green, like the gravity on button color": MAIN's mode button reads GO with lucide's
 *   person-ellipse, filled as DOWN's GRAVITY face is. VIEW's own lit VIEW is left as it was ("already perfect").
 * - The bag is green in VIEW's row as in MAIN's.
 *
 * Nothing is fetched: the page is set from a string. Skipped, saying so, where Playwright's Chromium is not installed.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { chromium, type Browser, type Page } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class { static OPEN = 1; readyState = 0; send(): void {} close(): void {} addEventListener(): void {} removeEventListener(): void {} }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), queryChecked: vi.fn(async () => ({ events: [], trouble: null })), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/chains', async (o) => ({ ...(await o<typeof import('../../lib/chains')>()), fetchChainEvents: vi.fn(async () => []), confirmChainEvents: vi.fn(async () => []), watchAuthor: vi.fn(() => () => {}) }))

import { TerrainDock } from '../../terrain/TerrainDock'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const CHAMFER = readFileSync(fileURLToPath(new URL('../ui/chamfer.css', import.meta.url)), 'utf8')
const TOUCH = readFileSync(fileURLToPath(new URL('../TouchControls.tsx', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('thumbButtonColors: Playwright Chromium is not installed here; the colour test is skipped')

const icon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 4h16v16H4z"/></svg>'
/** The right thumb's column as TerrainView draws it, JUMP and DOWN as TouchControls does, MAIN's row as TerrainDock does. */
const markup = (smashBare: boolean): string => `
  <div class="touchpad touchpad--terrain touchpad--mode-walk"></div>
  <div class="terrainview">
    <div class="terrain-tools">
      <button class="terrain-act terrain-act--place">${icon}PLACE</button>
      <span class="terrain-tools__slot terrain-tools__slot--smash"><button class="terrain-act terrain-act--smash${smashBare ? ' is-bare' : ''}">${icon}SMASH</button></span>
      <span class="terrain-tools__slot terrain-tools__slot--survey"><button class="terrain-act terrain-act--survey">${icon}SURVEY</button></span>
    </div>
    ${renderToString(createElement(TerrainDock))}
  </div>
  <div class="walkside">
    <button class="touchpad__key touchpad__key--jump">${icon}<span class="touchpad__sub">JUMP</span></button>
    <button class="touchpad__key touchpad__key--down">${icon}<span class="touchpad__sub">DOWN</span></button>
  </div>
  <div class="walkside walkside--gravity" style="right:200px">
    <button class="touchpad__key touchpad__key--down is-gravity">${icon}<span class="touchpad__sub">GRAVITY</span></button>
  </div>`

const page = (body: string): string => '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
  + `<style>${CHAMFER}\n${CSS}\nbody{margin:0;background:#000}</style></head><body><div class="app">${body}</div></body></html>`

type Look = { ink: string; icon: string; line: string; fill: number[] }
const SEL = { place: '.terrain-act--place', smash: '.terrain-act--smash', survey: '.terrain-act--survey', jump: '.walkside .touchpad__key--jump', down: '.walkside:not(.walkside--gravity) .touchpad__key--down' } as const

/** One composited pixel of the screen, read back through a canvas (no image library needed). */
async function pixel(tab: Page, x: number, y: number): Promise<number[]> {
  const png = (await tab.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64')
  return tab.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
    const c = document.createElement('canvas'); c.width = 1; c.height = 1
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0)
    return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3))
  }, png)
}

/** A button's word and icon colour, its line (a chamfer's --border-c, a round key's border) and its fill, 8px in from its left at mid height. */
async function look(tab: Page, sel: string): Promise<Look> {
  const m = await tab.evaluate((sel) => {
    const e = document.querySelector<HTMLElement>(sel)!
    const c = getComputedStyle(e)
    const r = e.getBoundingClientRect()
    const chamfered = c.getPropertyValue('--border-c').trim() !== '' && !e.classList.contains('touchpad__key')
    return { ink: c.color, icon: getComputedStyle(e.querySelector('svg')!).color, line: chamfered ? c.getPropertyValue('--border-c').trim() : c.borderTopColor, x: Math.round(r.left + 8), y: Math.round(r.top + r.height / 2) }
  }, sel)
  return { ink: m.ink, icon: m.icon, line: m.line, fill: await pixel(tab, m.x, m.y) }
}

const close = (a: number[], b: number[]): boolean => a.every((v, i) => Math.abs(v - b[i]!) <= 3)

let browser: Browser | null = null
beforeAll(async () => { if (HAVE_CHROMIUM) browser = await layoutBrowser() }, 60_000)
afterAll(async () => { await browser?.close() })

async function open(smashBare: boolean, reducedMotion: 'reduce' | 'no-preference' = 'no-preference'): Promise<Page> {
  const ctx = await browser!.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, reducedMotion })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
  await tab.setContent(page(markup(smashBare)))
  return tab
}

/** Force :active on every element `sel` matches (DevTools), as a finger on it does; no press handler runs. */
async function press(tab: Page, sel: string): Promise<void> {
  const cdp = await tab.context().newCDPSession(tab)
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 })
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: sel })
  for (const nodeId of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] })
}

describe.skipIf(!HAVE_CHROMIUM)('the right thumb\'s buttons, one look (owner, 2026-12-11)', () => {
  for (const bare of [true, false]) {
    it(`idle, SMASH (${bare ? 'a fist' : 'the hammer'}), SURVEY and PLACE have JUMP's line, fill, icon and word colours`, async () => {
      const tab = await open(bare)
      const jump = await look(tab, SEL.jump)
      // JUMP as the owner likes it: white word and icon, a soft mint line, a dark teal fill.
      expect(jump.ink).toBe('rgb(255, 255, 255)')
      expect(jump.icon).toBe('rgb(255, 255, 255)')
      expect(jump.line).toBe('rgba(124, 255, 196, 0.42)')
      expect(await look(tab, SEL.down)).toEqual(jump)
      for (const k of ['smash', 'survey', 'place'] as const) {
        const got = await look(tab, SEL[k])
        expect(got.ink, k).toBe(jump.ink)
        expect(got.icon, k).toBe(jump.icon)
        expect(got.line, k).toBe(jump.line)
        expect(close(got.fill, jump.fill), `${k} fill ${got.fill} vs JUMP ${jump.fill}`).toBe(true)
      }
      await tab.context().close()
    })
  }

  it('pressed or held, all five take the one lit look: the mint line, word and icon', async () => {
    const tab = await open(false)
    const mint = 'rgb(124, 255, 196)'
    await press(tab, `${SEL.jump}, ${SEL.down}, .terrain-tools .terrain-act`)
    const lit: Record<string, Look> = {}
    for (const k of Object.keys(SEL) as Array<keyof typeof SEL>) lit[k] = await look(tab, SEL[k])
    for (const [k, l] of Object.entries(lit)) {
      expect(l.ink, k).toBe(mint)
      expect(l.icon, k).toBe(mint)
      expect(l.line, k).toBe(mint)
    }
    expect(close(lit.smash!.fill, lit.place!.fill) && close(lit.survey!.fill, lit.place!.fill)).toBe(true)
    // Held with no finger on it (G held on a keyboard): SURVEY's hold class alone lights it the same way.
    const tab2 = await open(false)
    await tab2.evaluate(() => document.querySelector('.terrain-act--survey')!.classList.add('is-holding'))
    const held = await look(tab2, SEL.survey)
    expect(held).toEqual(lit.survey)
    await tab.context().close(); await tab2.context().close()
  })

  it('MAIN\'s mode button reads GO with lucide\'s person-ellipse, filled as DOWN\'s GRAVITY face is', async () => {
    const tab = await open(false)
    const go = await tab.evaluate(() => {
      const e = document.querySelector<HTMLElement>('.terraindock__btn--go')!
      const g = document.querySelector<HTMLElement>('.walkside--gravity .is-gravity')!
      const c = getComputedStyle(e), gc = getComputedStyle(g)
      return { words: e.textContent, person: !!e.querySelector('svg.lucide-person-ellipse'), feet: !!e.querySelector('svg.lucide-footprints'), eye: !!e.querySelector('svg.lucide-eye'), fill: c.backgroundColor, ink: c.color, gravityFill: gc.backgroundColor, gravityInk: gc.color }
    })
    expect(go.words).toMatch(/^GO/)
    expect(go.person).toBe(true)
    expect(go.feet).toBe(false)
    expect(go.eye).toBe(false)
    expect(go.fill).toBe(go.gravityFill)
    expect(go.ink).toBe(go.gravityInk)
    await tab.context().close()
  })

  it('a tour step still marks SMASH, SURVEY and PLACE in its cyan under reduced motion (review of #1240)', async () => {
    const tab = await open(false, 'reduce')
    await tab.evaluate(() => document.querySelectorAll('.terrain-tools .terrain-act').forEach((e) => e.classList.add('demo-pulse')))
    for (const k of ['smash', 'survey', 'place'] as const) {
      const got = await tab.evaluate((sel) => { const c = getComputedStyle(document.querySelector(sel)!); return { line: c.getPropertyValue('--border-c').trim(), anim: c.animationName } }, SEL[k])
      expect(got.anim, k).toBe('none')
      expect(got.line, k).toBe('rgb(0, 229, 255)')
    }
    await tab.context().close()
  })

  it('SURVEY\'s CARD keeps its own amber face, at rest and pressed (review of #1240)', async () => {
    const amber = 'rgb(255, 181, 71)'
    const card = (tab: Page) => tab.evaluate(() => {
      const e = document.querySelector<HTMLElement>('.terrain-act--survey')!
      const c = getComputedStyle(e)
      return { ink: c.color, line: c.getPropertyValue('--border-c').trim(), bg: c.backgroundImage, blur: c.backdropFilter }
    })
    const tab = await open(false)
    await tab.evaluate(() => document.querySelector('.terrain-act--survey')!.classList.add('is-card'))
    const rest = await card(tab)
    expect(rest.ink).toBe(amber)
    expect(rest.line).toBe(amber)
    // The terrain fill over the amber line, as before: no mint tint, no plate, no blur.
    expect(rest.bg).toBe(`linear-gradient(rgba(4, 10, 14, 0.82), rgba(4, 10, 14, 0.82)), linear-gradient(${amber}, ${amber})`)
    expect(rest.blur).toBe('none')
    await press(tab, '.terrain-act--survey')
    const pressed = await card(tab)
    expect(pressed.ink).toBe(amber)
    expect(pressed.line).toBe(amber)
    expect(pressed.bg).toBe(`linear-gradient(rgba(255, 181, 71, 0.22), rgba(255, 181, 71, 0.22)), linear-gradient(${amber}, ${amber})`)
    await tab.context().close()
  })

  it('VIEW\'s lit VIEW prints its key in GO\'s dark ink, by GO\'s rule (owner, 2026-12-11)', async () => {
    // "the keyboard hint is white on the view button; it should be black like it is on the go button". VIEW's row as
    // TouchControls draws it with a keyboard: the eye, the word and the boxed V on the lit yellow button.
    const ctx = await browser!.newContext({ viewport: { width: 1440, height: 900 } })
    const tab = await ctx.newPage()
    await tab.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()))
    await tab.setContent(page(`<div class="terrainview">${renderToString(createElement(TerrainDock))}</div>
      <div class="touchops touchops--mode-walk touchops--terrain touchops--viewdock">
        <button class="touchops__commit is-view is-on is-back chamfered">${icon}<span class="touchops__word">VIEW</span><kbd class="terrain-key terrain-key--desktop">V</kbd></button>
      </div>`))
    const badges = await tab.evaluate(() => {
      const read = (sel: string) => {
        const b = document.querySelector<HTMLElement>(sel)!
        const k = getComputedStyle(b.querySelector('.terrain-key')!)
        return { button: getComputedStyle(b).color, ink: k.color, line: k.borderTopColor, opacity: k.opacity, shown: k.display !== 'none' }
      }
      return { go: read('.terraindock__btn--go'), view: read('.touchops__commit.is-view.is-on') }
    })
    // Both badges shown, each in its own button's ink, which is the same near-black on both (not white).
    expect(badges.go.shown && badges.view.shown).toBe(true)
    expect(badges.go.ink).toBe('rgb(5, 7, 13)')
    expect(badges.view).toEqual(badges.go)
    await ctx.close()
  })

  it('MAIN\'s GO is the VIEW toggle, not pressed: its name leads with VIEW and holds GO', async () => {
    const tab = await open(false)
    const a = await tab.evaluate(() => { const e = document.querySelector('.terraindock__btn--go')!; return { label: e.getAttribute('aria-label'), pressed: e.getAttribute('aria-pressed') } })
    expect(a.label).toMatch(/^VIEW \(V\)/)
    expect(a.label).toContain('GO')
    expect(a.pressed).toBe('false')
    await tab.context().close()
  })

  it('the bag is green in VIEW\'s row as in MAIN\'s, shut and open', async () => {
    const tab = await open(false)
    const main = await tab.evaluate(() => getComputedStyle(document.querySelector('.terraindock__btn--bag')!).color)
    // VIEW's row: the same DockBag, out of TERRAIN's view (no .terrainview round it).
    await tab.evaluate(() => {
      const row = document.createElement('div'); row.className = 'terraindock terraindock--touch terraindock--view'
      row.appendChild(document.querySelector('.terraindock__btn--bag')!.cloneNode(true))
      document.querySelector('.terrainview')!.remove(); document.querySelector('.app')!.appendChild(row)
    })
    const view = await tab.evaluate(() => getComputedStyle(document.querySelector('.terraindock--view .terraindock__btn--bag')!).color)
    expect(main).toBe('rgb(124, 255, 196)')
    expect(view).toBe(main)
    // Open (lit): still mint there, its line too.
    const lit = await tab.evaluate(() => { const e = document.querySelector('.terraindock--view .terraindock__btn--bag')!; e.classList.add('is-on'); const c = getComputedStyle(e); return { ink: c.color, line: c.getPropertyValue('--border-c').trim() } })
    expect(lit).toEqual({ ink: main, line: main })
    await tab.context().close()
  })
})

describe('VIEW\'s own mode button is left as it was ("already perfect")', () => {
  it('in VIEW it still reads VIEW with the eye, lit in VIEW\'s yellow', () => {
    expect(TOUCH).toContain('className={`touchops__commit is-view is-on is-back')
    expect(TOUCH).toContain('<Eye size={16} strokeWidth={2} aria-hidden /><span className="touchops__word">VIEW</span>')
    expect(CSS).toMatch(/\.touchops__commit\.is-view\.is-on \{\n {2}color: #05070d;\n {2}background: var\(--warn, #ffb020\);/)
  })
})
