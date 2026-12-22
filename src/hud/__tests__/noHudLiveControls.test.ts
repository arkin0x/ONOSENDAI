/**
 * noHudLiveControls.test.ts - No HUD's unseen but live controls (hud/noHud.ts; owner, 2026-12-10, item #50, ruling B:
 * "B, but you can still move and jump/down/gravity"), measured in a real browser.
 *
 * With .app--nohud on, everything on the HUD is out of sight, the movement controls too. But WALK's stick zone
 * (.walkstick) and JUMP and DOWN (.walkside; DOWN's GRAVITY face while gravity is on), and in VIEW the fly forward and
 * back (.flyorbs, how VIEW moves), still take a finger where they always sit; every other control in their box takes none, so a tap there is the scene's; every other part of the screen
 * is gone. With No HUD off (or the whole HUD back, which takes .app--nohud off) all of it shows and works as always.
 *
 * The app's own stylesheet and the classes App and TouchControls render, in headless Chromium (playwright). Nothing is
 * fetched: the page is set from a string. Skipped, saying so, where Playwright's Chromium is not installed (set
 * PLAYWRIGHT_BROWSERS_PATH to where it is).
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { layoutBrowser } from '../../test/layoutBrowser'

const CSS = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
if (!HAVE_CHROMIUM) console.warn('noHudLiveControls: Playwright Chromium is not installed here; the browser test is skipped')

/** App's screen in WALK at your head: the 3D view, the chips, TouchControls in App's .hudpad box, the menu button. */
function html(noHud: boolean): string {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style>`
    // The view stands in as a full-screen box behind everything, as the canvas does.
    + '<style>.scene-view { position: fixed; inset: 0; z-index: 0; }</style></head><body>'
    + `<div class="app${noHud ? ' app--nohud' : ''}">`
    + '<div class="scene-view" id="scene"></div>'
    + '<div class="instruments instruments--shown" id="chips" style="position: fixed; top: 60px; left: 8px; z-index: 5;"><button class="chip" id="chip">RETURN</button></div>'
    + '<div class="hudpad">'
    + '<div class="touchpad touchpad--mode-walk" role="group"><span class="walkstick-slot"><span class="walkstick-home" id="home"></span></span></div>'
    + '<div class="walkstick" id="stick" role="group"><div class="walkstick__base"></div></div>'
    + '<div class="walkside" role="group">'
    + '<button class="touchpad__key touchpad__key--jump" id="jump"><span class="touchpad__sub">JUMP</span></button>'
    + '<button class="touchpad__key touchpad__key--down is-gravity" id="down"><span class="touchpad__sub">GRAVITY</span></button>'
    + '</div>'
    + '<button class="nudgebtn chamfered" id="other" style="position: fixed; right: 8px; top: 120px; width: 80px; height: 40px;">NUDGE</button>'
    + '</div>'
    + '<button class="hamburger-menu chamfered" id="menu"><div class="hamburger-icon"></div></button>'
    + '</div></body></html>'
}

/** App's screen in VIEW: the fly forward and back over the menu button (hud/ViewFlyButtons.tsx), NUDGE, in .hudpad. */
function viewHtml(noHud: boolean): string {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CSS}</style>`
    + '<style>.scene-view { position: fixed; inset: 0; z-index: 0; }</style></head><body>'
    + `<div class="app${noHud ? ' app--nohud' : ''}">`
    + '<div class="scene-view" id="scene"></div>'
    + '<div class="hudpad">'
    + '<div class="flyorbs" role="group">'
    + '<div class="flyorb__row"><button class="flyorb flyorb--fwd chamfered" id="fwd"><span class="flyorb__key">W</span></button></div>'
    + '<div class="flyorb__row"><button class="flyorb flyorb--back chamfered" id="back"><span class="flyorb__key">S</span></button></div>'
    + '</div>'
    + '<button class="nudgebtn chamfered" id="other" style="position: fixed; right: 8px; top: 120px; width: 80px; height: 40px;">NUDGE</button>'
    + '</div>'
    + '<button class="hamburger-menu chamfered" id="menu"><div class="hamburger-icon"></div></button>'
    + '</div></body></html>'
}

interface Seen { opacity: number; display: string; hit: string | null }

/** Each control's effective opacity (its box's, multiplied up), display, and what a finger at its centre lands on. */
async function look(page: Page, ids: string[]): Promise<Record<string, Seen>> {
  return page.evaluate((list) => {
    const out: Record<string, { opacity: number; display: string; hit: string | null }> = {}
    for (const id of list) {
      const el = document.getElementById(id)!
      let opacity = 1
      for (let e: Element | null = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity)
      const b = el.getBoundingClientRect()
      const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
      out[id] = { opacity, display: getComputedStyle(el).display, hit: (at?.closest('[id]') as HTMLElement | null)?.id ?? null }
    }
    return out
  }, ids)
}

describe.skipIf(!HAVE_CHROMIUM)('No HUD on a phone: the stick, JUMP, DOWN and VIEW\'s fly unseen but live (ruling B)', () => {
  let browser: Browser
  let page: Page
  beforeAll(async () => {
    browser = await layoutBrowser()
    page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  }, 60_000)
  afterAll(async () => { await browser?.close() })

  it('hidden: the stick zone, JUMP and DOWN (GRAVITY) take a touch where they sit, unseen', async () => {
    await page.setContent(html(true))
    const seen = await look(page, ['stick', 'jump', 'down'])
    for (const id of ['stick', 'jump', 'down']) {
      expect(seen[id].opacity, id).toBe(0)
      expect(seen[id].display, id).not.toBe('none')
      expect(seen[id].hit, id).toBe(id)
    }
  })

  it('hidden: every other control in their box lets the touch through to the scene, and the rest of the HUD is gone', async () => {
    await page.setContent(html(true))
    const seen = await look(page, ['other', 'chips'])
    expect(seen.other.opacity).toBe(0)
    expect(seen.other.hit).toBe('scene')
    expect(seen.chips.display).toBe('none')
    // Nor reachable by Tab: the hidden controls that are not live cannot take the focus (review of #1220); the live ones can.
    const focusable = await page.evaluate(() => Object.fromEntries(['other', 'jump'].map((id) => {
      const el = document.getElementById(id) as HTMLElement
      el.focus()
      return [id, document.activeElement === el]
    })))
    expect(focusable).toEqual({ other: false, jump: true })
  })

  it('a tap on JUMP and a drag on the stick zone arrive while hidden; a tap on another control goes to the scene', async () => {
    await page.setContent(html(true))
    await page.evaluate(() => {
      const w = window as unknown as { heard: string[] }
      w.heard = []
      for (const id of ['stick', 'jump', 'other', 'scene']) {
        for (const type of ['pointerdown', 'pointermove']) document.getElementById(id)!.addEventListener(type, () => w.heard.push(`${id} ${type}`))
      }
    })
    const centre = async (id: string): Promise<{ x: number; y: number }> => {
      const b = (await page.locator(`#${id}`).boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    const jump = await centre('jump')
    await page.touchscreen.tap(jump.x, jump.y)
    // A finger drawn across the stick zone: down, moves, up (CDP's touch events, as a phone sends them).
    const stick = await centre('stick')
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number): Promise<unknown> => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
    await touch('touchStart', stick.x, stick.y)
    await touch('touchMove', stick.x, stick.y - 30)
    await touch('touchEnd', 0, 0)
    const other = await centre('other')
    await page.touchscreen.tap(other.x, other.y)
    const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard)
    expect(heard[0]).toBe('jump pointerdown')
    expect(heard).toContain('stick pointerdown')
    expect(heard).toContain('stick pointermove')
    expect(heard.at(-1)).toBe('scene pointerdown')
    expect(heard.filter((h) => h.startsWith('other'))).toEqual([])
  })

  it('VIEW hidden: the fly forward and back take a touch where they sit, unseen (owner: "you can still move"); NUDGE does not', async () => {
    await page.setContent(viewHtml(true))
    const seen = await look(page, ['fwd', 'back', 'other'])
    for (const id of ['fwd', 'back']) {
      expect(seen[id].opacity, id).toBe(0)
      expect(seen[id].display, id).not.toBe('none')
      expect(seen[id].hit, id).toBe(id)
    }
    expect(seen.other.hit).toBe('scene')
    await page.evaluate(() => {
      const w = window as unknown as { heard: string[] }
      w.heard = []
      for (const id of ['fwd', 'back', 'scene']) document.getElementById(id)!.addEventListener('pointerdown', () => w.heard.push(id))
    })
    for (const id of ['fwd', 'back', 'other']) {
      const b = (await page.locator(`#${id}`).boundingBox())!
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    }
    expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual(['fwd', 'back', 'scene'])
    // With No HUD off they show.
    await page.setContent(viewHtml(false))
    const shown = await look(page, ['fwd', 'back'])
    for (const id of ['fwd', 'back']) { expect(shown[id].opacity, id).toBe(1); expect(shown[id].hit, id).toBe(id) }
  })

  it('without No HUD (or with the whole HUD back) every control shows and takes its own touches', async () => {
    await page.setContent(html(false))
    const seen = await look(page, ['stick', 'jump', 'down', 'other', 'chips', 'menu'])
    for (const id of ['jump', 'down', 'other', 'menu']) {
      expect(seen[id].opacity, id).toBe(1)
      expect(seen[id].hit, id).toBe(id)
    }
    expect(seen.stick.hit).toBe('stick')
    expect(seen.chips.display).not.toBe('none')
  })
})
