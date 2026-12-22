/**
 * blueprint-lookup-shots.mjs: the BLUEPRINT tool's SEAL step with its LOOKUP row (hud/blueprint/BlueprintTool.tsx), at
 * 390x844 and 1440x900: without the row (as it was), before the lookup is made, with it, and just copied. It also
 * measures that nothing moves between the three. LOCAL, nothing sealed or signed; every other host is blocked.
 *
 *   node scripts/blueprint-lookup-shots.mjs http://localhost:5341 <out dir>
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'blueprint-lookup'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
let failed = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const [w, h] of [[390, 844], [1440, 900]]) {
  const touch = w < 700, s = `${w}x${h}`
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 2 : 1, permissions: ['clipboard-read', 'clipboard-write'] })
  await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (LOCAL.test(ws.url())) ws.connectToServer(); else ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { failed++; console.log(`${s} SENT an event`) } }) })
  await ctx.addInitScript(() => { try { localStorage.setItem('onosendai:live', '0') } catch { /* none */ } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  // Twice: a dev server meeting its imports for the first time loads the page again by itself.
  await page.goto(BASE); await page.waitForTimeout(12000)
  await page.goto(BASE); await page.waitForTimeout(9000)
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    tu.getState().end('skipped')
    const T = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool
    // A plus of Gridstone round a Ferrovein: any build.
    T.setState({ open: true, view: 'make', step: 3, title: 'Ferro Plus', lock: 'standard', reveal: 'hidden', arrangement: { size: [3, 1, 3], cells: Uint16Array.from([0, 1, 0, 1, 40, 1, 0, 1, 0]) } })
  })
  await page.waitForSelector('.bpt-lookup')
  const at = () => page.evaluate(() => Object.fromEntries(['.bpt-card', '.bpt-lookup', '.bpt-lookup button', '.bpt-go--seal'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [q, [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 2) / 2)] })))
  const early = await at()
  await page.waitForFunction(() => document.querySelector('.bpt-lookup code').textContent.length === 64, null, { timeout: 60000 })
  const made = await at()
  await page.screenshot({ path: `${OUT}/after-${s}.png` })
  await page.locator('.bpt-lookup button').click()
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${OUT}/copied-${s}.png` })
  const done = await at()
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => null)), shown = await page.evaluate(() => document.querySelector('.bpt-lookup code').textContent)
  const steady = JSON.stringify(early) === JSON.stringify(made) && JSON.stringify(made) === JSON.stringify(done)
  if (!steady || clip !== shown) failed++
  console.log(`${s} steady ${steady}, copied whole ${clip === shown}, ${JSON.stringify(made)}`)
  await page.addStyleTag({ content: '.bpt-lookup { display: none !important }' })
  await page.screenshot({ path: `${OUT}/before-${s}.png` })
  await ctx.close()
}
await browser.close()
console.log(failed ? `FAILED ${failed}` : 'ok')
process.exit(failed ? 1 : 0)
