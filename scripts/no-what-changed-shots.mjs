/**
 * no-what-changed-shots.mjs: the WHAT CHANGED card and the VIEW hint after it gone for good (owner, 2026-12-11: no
 * player should ever see the card again; no instruction text in the HUD). At 390x844 (a phone, a finger) and 1440x900 (a mouse and keys), as a brand-new identity (a throwaway key the
 * app makes itself):
 *   - fresh: the first arrival's welcome; then past the old card's 4 s wait, still only the welcome;
 *   - cancelled: the welcome closed with its ✕, past that wait;
 *   - returning: the same key with a skipped tutorial (a returning player, who used to get the card and then the VIEW
 *     hint), reloaded, past that wait.
 * Each step prints what is on screen as a JSON line and fails the run if the card, its words, its GOT IT or the VIEW
 * hint (TAB · VIEW, TAP VIEW TO LOOK AROUND) show.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here (EOSE only), and
 * LOCAL is set before load.
 *
 * Usage: start the dev server (npx vite --port 5461), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/no-what-changed-shots.mjs [url] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://127.0.0.1:5461/'
const OUT = process.argv[3] ?? '/tmp/no-what-changed-shots'
mkdirSync(OUT, { recursive: true })

const SIZES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: 'desktop', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let failed = 0

async function open(size) {
  const { name: _n, ...opts } = size
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) })
  })
  // LOCAL before the first load only; the menu shut.
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('shots:init')) { sessionStorage.setItem('shots:init', '1'); localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:menu-open', 'closed') } } catch {} })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
  return { ctx, page }
}

const read = (page) => page.evaluate(async () => {
  const terrain = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
  const body = document.body.innerText
  return {
    welcome: !!document.querySelector('.tutorial-modal'),
    line: terrain.message,
    card: !!document.querySelector('[aria-label="What changed"], .modal__card.changed'),
    words: /WHAT CHANGED|You walk and build here|Let go early and nothing happens/i.test(body),
    hint: /TAB · VIEW|TAP VIEW TO LOOK AROUND/i.test(body),
    gotIt: [...document.querySelectorAll('button')].some((b) => /^\s*GOT IT\s*$/.test(b.textContent ?? '') && b.getBoundingClientRect().width > 0),
  }
})

async function check(page, size, step) {
  const r = await read(page)
  const ok = !r.card && !r.words && !r.gotIt && !r.hint
  if (!ok) failed++
  console.log(JSON.stringify({ size: size.name, step, ok, ...r }))
  await page.screenshot({ path: `${OUT}/${size.name}-${step}.png` })
  return r
}

async function run(size) {
  const { ctx, page } = await open(size)
  await page.goto(URL)
  await page.waitForSelector('.tutorial-modal', { timeout: 60000 })
  await page.waitForTimeout(1500)
  await check(page, size, '1-fresh-welcome')
  // Past the old card's wait (4 s) with the welcome up: nothing comes over or after it.
  await page.waitForTimeout(6000)
  await check(page, size, '2-fresh-welcome-waited')
  await page.click('.tutorial-modal [aria-label="Close the tutorial"]')
  await page.waitForTimeout(9000)
  await check(page, size, '3-welcome-cancelled')
  // A returning player: the tutorial skipped (not a no), the key kept, reloaded.
  await page.evaluate(async () => {
    const pubkey = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    const gate = await import('/src/tutorial/gate.ts')
    const { kvFlush } = await import('/src/lib/kvStore.ts')
    gate.writeProgress(pubkey, { step: 'box', ended: 'skipped' })
    // Kept before the reload: kvStore writes reach IndexedDB in batches.
    await kvFlush()
  })
  await page.reload()
  await page.waitForTimeout(14000)
  await check(page, size, '4-returning')
  await ctx.close()
}

try {
  for (const size of SIZES) await run(size)
} finally {
  await browser.close()
}
console.log(failed ? `FAILED: ${failed} step(s) showed WHAT CHANGED or the VIEW hint` : 'OK: neither WHAT CHANGED nor the VIEW hint showed')
process.exit(failed ? 1 : 0)
