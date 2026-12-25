/**
 * live-practice-shots.mjs: the live state practice page (?live=practice) at
 * 390x844 and 1440x900, both ways of drawing at the same moments, and a check
 * that it opens no socket and asks nothing of any other machine. Everything
 * off this machine is refused here.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/live-practice-shots.mjs http://localhost:5397 <out dir>
 */
import { chromium } from 'playwright'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5397'
const OUT = process.argv[3] ?? 'live-practice-shots'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const problems = []
/** The share of a picture's middle that is anything but the empty background: a scene that is not drawn is nearly none. */
const lit = (page, png) => page.evaluate(async (b64) => {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
  const c = new OffscreenCanvas(image.width, image.height), x = c.getContext('2d')
  x.drawImage(image, 0, 0)
  const top = Math.round(image.height * 0.2), d = x.getImageData(0, top, image.width, Math.round(image.height * 0.55)).data
  let n = 0
  for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++
  return n / (d.length / 4)
}, png.toString('base64'))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of [{ name: 'phone', w: 390, h: 844, touch: true }, { name: 'desktop', w: 1440, h: 900, touch: false }]) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  const away = []
  await ctx.route((u) => !LOCAL.test(u.toString()) && !u.toString().startsWith('blob:') && !u.toString().startsWith('data:'), (r) => { away.push(r.request().url()); return r.abort() })
  await ctx.routeWebSocket(/.*/, (ws) => { if (LOCAL.test(ws.url())) ws.connectToServer(); else away.push(ws.url()) })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => problems.push(`${size.name}: page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${size.name}: console: ${m.text().slice(0, 300)}`) })
  await page.goto(`${BASE}/?live=practice`, { waitUntil: 'domcontentloaded', timeout: 180_000 })
  await page.waitForSelector('.practice__doing', { timeout: 180_000 })
  const t0 = Date.now()
  const times = (process.env.AT ?? (size.touch ? '2,9,15,19,24,29,36,46' : '3,16,29')).split(',').map(Number)
  let fps = 0
  for (const at of times) {
    await page.waitForFunction((ms) => window.__practice === undefined || window.__practice.time >= ms, 14_000 + at * 1_000, { polling: 100 })
    // Held still, so both are the same moment.
    await page.evaluate(() => { if (window.__practice) window.__practice.step = () => {} })
    for (const how of ['NEW', 'TODAY']) {
      await page.getByRole('radio', { name: how }).click()
      await page.waitForTimeout(120)
      const share = await lit(page, await page.screenshot({ path: `${OUT}/${size.name}-${String(at).padStart(2, '0')}-${how.toLowerCase()}.png` }))
      if (share < 0.01) problems.push(`${size.name} at ${at} s, ${how}: the scene is empty (${(share * 100).toFixed(2)}% drawn)`)
    }
    await page.getByRole('radio', { name: 'NEW' }).click()
    await page.evaluate(() => { if (window.__practice) delete window.__practice.step })
  }
  fps = await page.evaluate(() => new Promise((done) => { let n = 0; const s = performance.now(); const f = () => { n++; if (performance.now() - s > 2_000) done(n / 2); else requestAnimationFrame(f) }; requestAnimationFrame(f) }))
  await page.getByRole('radio', { name: 'BAD' }).click()
  await page.waitForTimeout(1_500)
  await page.screenshot({ path: `${OUT}/${size.name}-bad.png` })
  if (away.length) problems.push(`${size.name}: reached out: ${[...new Set(away)].join(' ')}`)
  console.log(`${size.name}: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${fps} frames a second here, ${away.length} connections off this machine`)
  await ctx.close()
}
await browser.close()
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'no problems')
process.exit(problems.length ? 1 : 0)
