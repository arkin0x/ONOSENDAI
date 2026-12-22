/** layoutBrowser.test.ts: a kept page measures what a fresh one does (src/test/layoutBrowser.ts). */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { layoutBrowser } from '../layoutBrowser'

const HAVE_CHROMIUM = (() => { try { return existsSync(chromium.executablePath()) } catch { return false } })()
const CSS = ['../../hud/ui/chamfer.css', '../../styles.css'].map((f) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')).join('\n')
const page = (body: string, attrs = '', css = CSS): string => `<!doctype html><html${attrs}><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${body}</body></html>`

const SLOTS = Array.from({ length: 9 }, (_, i) => `<button class="terrain-slot">${i + 1}<span class="terrain-key">${i + 1}</span></button>`).join('')
const BODIES = [
  page(`<div class="app"><div class="terrain-hotbar">${SLOTS}</div><button class="hamburger-menu">MENU</button></div>`, ' style="--hud-cover-l: 336px"'),
  // Wider than the screen: a phone zooms out for it, and must not stay so for the next page.
  page('<div class="app"><div style="width: 2400px">WIDE</div><div class="panel" style="overflow: auto; height: 80px"><div style="height: 900px">TALL</div></div></div>'),
  page('<div class="app"><div class="chip">A CHIP WITH A LONG NAME</div><div class="hud"><div class="hud__col hud__col--left">LEFT</div></div></div>'),
]
const read = (p: Page) => p.evaluate(() => ({
  view: [innerWidth, innerHeight, visualViewport?.scale, scrollX, scrollY],
  root: document.documentElement.getAttribute('style'),
  boxes: [...document.querySelectorAll('body, body *')].map((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return [e.className, r.left, r.top, r.width, r.height, s.fontSize, s.display, s.color] }),
}))

let shared: Browser
let fresh: Browser
beforeAll(async () => { if (HAVE_CHROMIUM) [shared, fresh] = await Promise.all([layoutBrowser(), chromium.launch()]) }, 60_000)
afterAll(async () => { await shared?.close(); await fresh?.close() })

async function measure(b: Browser, html: string, w: number, h: number, touch: boolean, mess = false): Promise<unknown> {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  const tab = await ctx.newPage()
  await tab.route('**/*', (r) => r.abort())
  await tab.setContent(html)
  const out = await read(tab)
  // What a test may leave behind it.
  if (mess) {
    await tab.addScriptTag({ content: 'window.__left = 1' })
    await tab.evaluate(() => { document.body.className = 'left'; document.documentElement.style.fontSize = '40px'; document.querySelector('.panel')?.scrollTo(0, 300) })
  }
  await ctx.close()
  return out
}

describe.skipIf(!HAVE_CHROMIUM)('a kept page', () => {
  it('measures every page as a fresh one does, whatever came before it', async () => {
    for (const touch of [true, false]) for (const [w, h] of [[390, 844], [844, 390], [1440, 900]]) for (const html of BODIES) {
      expect(await measure(shared, html, w, h, touch, true), `${w}x${h} touch ${touch}`).toEqual(await measure(fresh, html, w, h, touch))
    }
  }, 60_000)

  it('another stylesheet, a script of its own or a click gets its own page', async () => {
    const ctx = await shared.newContext({ viewport: { width: 390, height: 844 } })
    const tab = await ctx.newPage()
    await tab.setContent(page('<p>x</p>', '', 'p { font-size: 31px }'))
    expect(await tab.evaluate(() => getComputedStyle(document.querySelector('p')!).fontSize)).toBe('31px')
    await tab.setContent(page('<p id="p" onclick="this.textContent = \'pressed\'">x</p><script>window.mine = 5</script>'))
    expect(await tab.evaluate(() => (window as unknown as { mine: number }).mine)).toBe(5)
    await tab.click('#p')
    expect(await tab.evaluate(() => document.querySelector('#p')!.textContent)).toBe('pressed')
    await ctx.close()
  }, 60_000)

  it('leaves no global, script or attribute for the next page', async () => {
    for (let i = 0; i < 2; i++) {
      const ctx = await shared.newContext({ viewport: { width: 390, height: 844 } })
      const tab = await ctx.newPage()
      await tab.setContent(BODIES[2])
      expect(await tab.evaluate(() => [(window as unknown as { __left?: number }).__left, document.body.className, document.querySelectorAll('script').length])).toEqual([undefined, '', 0])
      await tab.addScriptTag({ content: 'window.__left = 1' })
      await tab.evaluate(() => { document.body.className = 'left' })
      await ctx.close()
    }
  }, 60_000)
})
