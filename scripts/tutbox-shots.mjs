/**
 * tutbox-shots.mjs: the first-visit guide box ("1 of 3 Mine a block") gone, and the tutorial toast ("Haven't finished
 * the tutorial yet?") reading across its chip (owner, 2026-12-11). At 390x844 (a phone, a finger) and 1440x900 (a mouse
 * and keys), as a brand-new identity (a throwaway key the app makes itself), every step; at 320x640, 440x900 and
 * 480x900 (where START and LATER once parted across two rows, review of #1264) the first two:
 *   - cancelled: the first arrival's welcome closed with its ✕;
 *   - toast: the same key as a returning player who skipped the tutorial, reloaded, past the toast's wait;
 *   - later: LATER pressed;
 *   - start: reloaded again, the toast's START pressed (the tutorial's own run).
 * Each step prints what is on screen as a JSON line (the guide's box or words, the toast, how many lines its sentence
 * takes, whether START and LATER share a row and the gift sits beside the sentence) and fails the run if the guide
 * shows anywhere or the toast's parts come apart. With the toast up, the chip alone is saved too (<size>-toast.png).
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here (EOSE only), and
 * LOCAL is set before load.
 *
 * Usage: start the dev server (npx vite --port 5462), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/tutbox-shots.mjs [url] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://127.0.0.1:5462/'
const OUT = process.argv[3] ?? '/tmp/tutbox-shots'
mkdirSync(OUT, { recursive: true })

const SIZES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: 'desktop', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: 'phone-320', viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, toastOnly: true },
  { name: 'phone-440', viewport: { width: 440, height: 900 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, toastOnly: true },
  { name: 'phone-480', viewport: { width: 480, height: 900 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, toastOnly: true },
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
  const t = (await import('/src/store/useTutorial.ts')).useTutorial.getState()
  const body = document.body.innerText
  const meta = document.querySelector('.tutorialtoast .hyperbar__meta')
  const lines = meta ? Math.round(meta.getBoundingClientRect().height / parseFloat(getComputedStyle(meta).lineHeight)) : null
  const toast = document.querySelector('.tutorialtoast')
  const tb = toast?.getBoundingClientRect()
  const box = (sel) => toast?.querySelector(sel)?.getBoundingClientRect()
  const st = box('.tutorialtoast__start'), la = box('.tutorialtoast__later'), gi = box('.toast__build'), tx = box('.hyperbar__text')
  const mid = (b) => b.top + b.height / 2
  return {
    tutorial: t.active ? t.script.steps[t.index]?.id : null,
    guide: !!document.querySelector('[class*="terrain-hint__"]') || /\b[1-3] of 3\b|Mine a block: tap|Place it back: PLACE|Open your bag: the last/.test(body),
    toast: !!toast,
    toastLines: lines,
    toastBox: tb ? `${Math.round(tb.left)},${Math.round(tb.top)} ${Math.round(tb.width)}x${Math.round(tb.height)}` : null,
    buttonsOneRow: st && la ? Math.abs(mid(st) - mid(la)) < 1 : null,
    giftBesideText: gi && tx ? gi.top < tx.bottom && gi.right <= tx.left : null,
  }
})

async function check(page, size, step) {
  let r
  for (let i = 0; ; i++) {
    try { r = await read(page); break } catch (e) { if (i >= 5) throw e; await page.waitForTimeout(2000) }
  }
  const ok = !r.guide && r.buttonsOneRow !== false && r.giftBesideText !== false
  if (!ok) failed++
  console.log(JSON.stringify({ size: size.name, step, ok, ...r }))
  await page.screenshot({ path: `${OUT}/${size.name}-${step}.png` })
  if (r.toast) await page.locator('.tutorialtoast').screenshot({ path: `${OUT}/${size.name}-toast.png` })
  return r
}

/**
 * A returning player who skipped the tutorial: the progress kept (flushed before the reload), the page reloaded. The
 * toast's own record (one show a day) is cleared first, so the next step's toast shows on this reload too.
 */
async function asReturning(page) {
  await page.evaluate(async () => {
    const pubkey = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    const gate = await import('/src/tutorial/gate.ts')
    const { kvFlush } = await import('/src/lib/kvStore.ts')
    gate.writeProgress(pubkey, { step: 'box', ended: 'skipped' })
    localStorage.removeItem('onosendai:tutorial:toast:' + pubkey)
    await kvFlush()
  })
  await page.reload()
  await page.waitForSelector('.tutorialtoast', { timeout: 40000 }).catch(() => undefined)
  await page.waitForTimeout(1500)
}

async function run(size) {
  const { ctx, page } = await open(size)
  await page.goto(URL)
  await page.waitForSelector('.tutorial-modal', { timeout: 90000 })
  await page.waitForTimeout(1000)
  await page.click('.tutorial-modal [aria-label="Close the tutorial"]')
  await page.waitForTimeout(8000)
  await check(page, size, '1-welcome-cancelled')
  await asReturning(page)
  await check(page, size, '2-returning-toast')
  if (size.toastOnly) { await ctx.close(); return }
  const later = page.locator('.tutorialtoast__later')
  if (await later.count()) { await later.click(); await page.waitForTimeout(1500) }
  await check(page, size, '3-later')
  await asReturning(page)
  const start = page.locator('.tutorialtoast__start')
  // START may move the page (the run laid out where it was kept): wait for it to settle.
  if (await start.count()) { await start.click(); await page.waitForTimeout(2000); await page.waitForLoadState('load'); await page.waitForTimeout(6000) }
  await check(page, size, '4-start')
  await ctx.close()
}

try {
  for (const size of SIZES) await run(size)
} finally {
  await browser.close()
}
console.log(failed ? `FAILED: ${failed} step(s) showed the first-visit guide` : 'OK: the first-visit guide never showed')
process.exit(failed ? 1 : 0)
