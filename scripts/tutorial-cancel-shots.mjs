/**
 * tutorial-cancel-shots.mjs: the first-arrival welcome closed with its ✕ (owner, 2026-12-11: "if i cancel the first
 * arrival tutorial modal, I still get hit with an annoying overlay about mining").
 *
 * A phone, 390x844 with a finger, arrives as a brand-new identity (a throwaway key the app makes itself), and:
 *   - cancel: closes the welcome with its ✕, waits, shoots; reloads, waits, shoots; then RESTART TUTORIAL from the
 *     menu's Tutorial panel, shoots;
 *   - accept: presses FIND IT, shoots.
 * After each step it prints what is on screen as a JSON line: the first visit's step box ("1 of 3"), the line over
 * the hotbar (the VIEW hint), the WHAT CHANGED card, the tutorial toast, the tutorial's coach, and any pulse.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here (EOSE only), and
 * LOCAL is set before load.
 *
 * Usage: start the dev server (npx vite --port 5461), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/tutorial-cancel-shots.mjs [url] [out dir] [prefix]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://127.0.0.1:5461/'
const OUT = process.argv[3] ?? '/tmp/tutorial-cancel-shots'
const PREFIX = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

async function phone() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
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
  const text = (sel) => [...document.querySelectorAll(sel)].map((n) => n.textContent?.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const t = (await import('/src/store/useTutorial.ts')).useTutorial.getState()
  const terrain = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
  const pubkey = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
  const gate = await import('/src/tutorial/gate.ts')
  return {
    tutorialActive: t.active,
    step: t.active ? t.script.steps[t.index]?.id : null,
    progress: gate.readProgress(pubkey),
    welcome: !!document.querySelector('.tutorial-modal'),
    coach: text('.demo.tutorial .demo__title'),
    stepBox: text('.terrain-hint__box'),
    terrainHint: terrain.hint,
    line: terrain.message,
    whatChanged: !!document.querySelector('[aria-label="What changed"]'),
    toast: text('.tutorialtoast .hyperbar__meta'),
    pulses: [...document.querySelectorAll('.demo-pulse')].map((n) => String(n.className).split(' ')[0]),
  }
})

const log = (step, data) => console.log(JSON.stringify({ step, ...data }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))

async function arrive(page) {
  await page.goto(URL)
  await page.waitForSelector('.tutorial-modal', { timeout: 60000 })
  await page.waitForTimeout(1500)
}

async function runCancel() {
  const { ctx, page } = await phone()
  await arrive(page)
  log('welcome', await read(page))
  await page.screenshot({ path: `${OUT}/${PREFIX}-1-welcome.png` })
  await page.click('.tutorial-modal [aria-label="Close the tutorial"]')
  // Past WHAT CHANGED's wait (4 s) and the terrain's load; then a moment on the scene, as a player looks around.
  await page.waitForTimeout(9000)
  log('cancelled', await read(page))
  await page.screenshot({ path: `${OUT}/${PREFIX}-2-cancelled.png` })
  // Whatever card came up, answered as a player would (GOT IT), and what follows it.
  const gotIt = page.locator('button', { hasText: 'GOT IT' })
  if (await gotIt.count()) { await gotIt.first().click(); await page.waitForTimeout(1200); log('card-answered', await read(page)); await page.screenshot({ path: `${OUT}/${PREFIX}-2b-card-answered.png` }) }
  await page.reload()
  // Past the tutorial toast's idle (5 s) and WHAT CHANGED's wait.
  await page.waitForTimeout(14000)
  log('reloaded', await read(page))
  await page.screenshot({ path: `${OUT}/${PREFIX}-3-reloaded.png` })
  // Opened again on purpose: the menu's Tutorial panel, RESTART TUTORIAL.
  await page.evaluate(async () => {
    const wc = (await import('/src/store/whatChanged.ts')).useWhatChanged
    if (wc.getState().open) wc.getState().dismiss()
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(true)
  })
  await page.waitForTimeout(1200)
  const restart = page.locator('button', { hasText: 'RESTART TUTORIAL' })
  await restart.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${OUT}/${PREFIX}-4-menu-tutorial-panel.png` })
  await restart.click()
  await page.waitForSelector('.tutorial-modal', { timeout: 20000 })
  await page.waitForTimeout(1000)
  log('restarted', await read(page))
  await page.screenshot({ path: `${OUT}/${PREFIX}-5-restarted.png` })
  await page.click('.tutorial-modal .tutorial-card__go')
  await page.waitForTimeout(4000)
  log('restarted-find-it', await read(page))
  await page.screenshot({ path: `${OUT}/${PREFIX}-6-restarted-find-it.png` })
  await ctx.close()
}

async function runAccept() {
  const { ctx, page } = await phone()
  await arrive(page)
  await page.click('.tutorial-modal .tutorial-card__go')
  await page.waitForTimeout(6000)
  log('accepted', await read(page))
  await page.screenshot({ path: `${OUT}/${PREFIX}-7-accepted.png` })
  await ctx.close()
}

try {
  await runCancel()
  await runAccept()
} finally {
  await browser.close()
}
