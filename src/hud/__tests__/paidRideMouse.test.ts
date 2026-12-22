/**
 * paidRideMouse.test.ts - the paid ride (or hop) question answered with a mouse in GO, in a real browser at 1440x900.
 *
 * GO holds the mouse (hooks/useMouseLock.ts), and over a card the yellow triangle is the pointer
 * (hooks/virtualCursor.ts). The question as the app draws it, over a canvas standing in for the scene, with the app's own
 * capture and triangle: the triangle is moved to the ✕, RESUME and FORFEIT as a hand moves it, and each gives its answer,
 * once. No press reaches the scene, the mouse stays captured, and it looks again once the question is gone. A press
 * outside puts the question aside; Enter does nothing. Nothing is fetched: the page is set from a string.
 *
 * Skipped, saying so, where Playwright's Chromium is not installed (set PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('paidRideMouse: Playwright Chromium is not installed here; the paid ride question is not pressed with a mouse')

const ENTRY = `
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { claimMouseLock, mouseLocked, recapture } from '../../hooks/useMouseLock'
import { armVirtualCursor, virtualCursorAt, virtualCursorOn } from '../../hooks/virtualCursor'
import { PaidRideAsk } from '../PaidRideAsk'
import { usePaidRideAsk } from '../../store/paidRide'
// Headless Chromium's own moves of a captured mouse are wrong (backwards; a jump of minus its place within a press): kept out, first of all.
window.addEventListener('pointermove', (e) => { if (e.isTrusted && document.pointerLockElement) e.stopImmediatePropagation() }, true)
armVirtualCursor()
const scene = document.createElement('canvas')
scene.dataset.scene = 'main'
scene.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh'
document.body.append(scene)
const heard = []
// As GO does: a press on the scene with the mouse free takes it.
for (const t of ['pointerdown', 'mousedown', 'click']) scene.addEventListener(t, () => { heard.push(t); if (t === 'pointerdown') recapture(scene) })
const root = document.createElement('div')
document.body.append(root)
createRoot(root).render(createElement(PaidRideAsk))
claimMouseLock({})
const said = []
let id = 0
window.T = {
  ask: () => { said.length = 0; heard.length = 0; usePaidRideAsk.setState({ ask: { id: ++id, what: 'ride', toHeight: 850000, costMsats: 21000, answer: (a) => { said.push(a); usePaidRideAsk.setState({ ask: null }) } } }) },
  state: () => ({ said: [...said], heard: [...heard], locked: mouseLocked(), triangle: virtualCursorOn() ? virtualCursorAt() : null, up: document.querySelectorAll('[role="dialog"]').length }),
}
`

// Only the question's own store: the real one brings the whole game with it.
const askOnly = {
  name: 'ask-only',
  setup(b: Parameters<NonNullable<Parameters<typeof build>[0]['plugins']>[number]['setup']>[0]) {
    b.onResolve({ filter: /store\/paidRide$/ }, () => ({ path: 'paidRide', namespace: 'ask-only' }))
    b.onLoad({ filter: /.*/, namespace: 'ask-only' }, () => ({ contents: "import { create } from 'zustand'\nexport const usePaidRideAsk = create(() => ({ ask: null }))", resolveDir: HERE, loader: 'ts' }))
  },
}

interface Seen { said: string[]; heard: string[]; locked: boolean; triangle: { x: number; y: number } | null; up: number }

describe.skipIf(!HAVE_CHROMIUM)('the paid ride question, with the mouse GO holds (1440x900)', () => {
  let browser: Browser
  let page: Page
  let js = ''
  beforeAll(async () => {
    js = (await build({ stdin: { contents: ENTRY, resolveDir: HERE, loader: 'ts' }, bundle: true, write: false, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, loader: { '.css': 'empty', '.png': 'empty', '.svg': 'empty' }, plugins: [askOnly] })).outputFiles[0].text
    browser = await chromium.launch()
  }, 60_000)
  afterAll(async () => { await browser?.close() })
  beforeEach(async () => {
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.route('**/*', (r) => r.abort())
    await page.setContent(`<!doctype html><html><head><style>${CSS}</style></head><body></body></html>`)
    await page.addScriptTag({ content: js })
    // Taken by a press on the scene, as in GO.
    await page.mouse.move(700, 300)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForFunction(() => (window as unknown as { T: { state(): Seen } }).T.state().locked)
    await page.evaluate(() => (window as unknown as { T: { ask(): void } }).T.ask())
    await page.waitForFunction(() => (window as unknown as { T: { state(): Seen } }).T.state().triangle !== null)
    // Past the moment in which a press still means the step (hud/twoPress.tsx SETTLE_MS).
    await page.waitForTimeout(500)
  })
  afterEach(async () => { await page?.close() })

  const seen = (): Promise<Seen> => page.evaluate(() => (window as unknown as { T: { state(): Seen } }).T.state())
  /**
   * The triangle moved to a point. Headless Chromium reports a captured mouse's movement wrongly, so its own moves are kept
   * out and the movement is handed to the capturing canvas, as a desktop browser reports it; the presses are the browser's own.
   */
  const aim = async (x: number, y: number): Promise<void> => {
    const t = (await seen()).triangle!
    await page.evaluate(([dx, dy]) => { document.pointerLockElement!.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, movementX: dx, movementY: dy })) }, [x - t.x, y - t.y])
    expect((await seen()).triangle).toEqual({ x, y })
  }
  const pressOn = async (selector: string): Promise<void> => {
    const b = (await page.locator(selector).first().boundingBox())!
    await aim(Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2))
    await page.mouse.down()
    await page.mouse.up()
  }
  /** Answered: the question gone, its answer given once, the scene deaf to it, the mouse still held and looking again. */
  const answered = async (said: string): Promise<void> => {
    await page.waitForFunction(() => { const s = (window as unknown as { T: { state(): Seen } }).T.state(); return s.up === 0 && s.triangle === null })
    await page.waitForTimeout(100)
    expect(await seen()).toEqual({ said: [said], heard: [], locked: true, triangle: null, up: 0 })
  }

  for (const [what, selector, said] of [
    ['the ✕', '[role="dialog"] .modal-close', 'aside'],
    ['RESUME', '[role="dialog"] .modal__confirm', 'resume'],
    ['FORFEIT', '[role="dialog"] .modal__cancel', 'leave'],
  ] as const) {
    it(`${what}: pressed with the triangle, answers once, and the scene hears nothing`, async () => {
      await pressOn(selector)
      await answered(said)
    })
  }

  it('Enter answers nothing', async () => {
    await page.keyboard.press('Enter')
    await page.waitForTimeout(100)
    expect(await seen()).toMatchObject({ said: [], heard: [], up: 1, locked: true })
  })

  it('a press outside puts it aside, and the scene hears no press', async () => {
    await aim(200, 450)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForFunction(() => (window as unknown as { T: { state(): Seen } }).T.state().up === 0)
    await page.waitForTimeout(100)
    const s = await seen()
    expect(s.said).toEqual(['aside'])
    expect(s.heard.filter((t) => t !== 'click')).toEqual([])
  })
})
