/**
 * walkstick-check.mjs: the walk stick (src/hud/WalkStick.tsx) under real fingers, at a phone's own speed and slowed:
 * a thumb landing, dragged past the ring, let go, a second finger, the phone turned while it is held; and with the
 * Voidsiren raised and lowered under a held stick. Each line is printed as ok or FAIL.
 *
 * The page is scripts/walkstick-check.entry.tsx: the stick alone with the game's styles, where nobody walks: "walks" is the
 * direction the stick shows (that it walks you is scripts/voidsiren-shots.mjs's). Nothing is sent anywhere.
 * Usage: start the dev server, then node scripts/walkstick-check.mjs [http://localhost:5391/] [out dir]
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = (process.argv[2] ?? 'http://localhost:5391/').replace(/\/$/, ''), OUT = process.argv[3] ?? '/tmp/walkstick-check'
mkdirSync(OUT, { recursive: true })
const PREAMBLE = '<script type="module">import R from "/@react-refresh"; R.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script>'
const browser = await chromium.launch()
let failed = 0
for (const [w, h] of [[390, 844], [320, 568]]) for (const slow of [1, 6]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page)
  page.on('pageerror', (e) => { failed++; console.log(`FAIL page error: ${e.message}`) })
  await page.route(`${BASE}/__walkstick`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${PREAMBLE}<script type="module" src="/scripts/walkstick-check.entry.tsx"></script></body></html>` }))
  await page.goto(`${BASE}/__walkstick`, { waitUntil: 'commit', timeout: 120_000 })
  await page.waitForSelector('.walkstick', { state: 'attached', timeout: 120_000 }); await page.waitForTimeout(1500)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
  const at = `${w}x${h}${slow > 1 ? `, ${slow} times slowed` : ''}`
  const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${at}: ${what}${more ? ` (${more})` : ''}`) }
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) })
  const see = () => page.evaluate(() => {
    const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, x: b.left + b.width / 2, y: b.top + b.height / 2 } }
    return { home: r('.walkstick-home'), zone: r('.walkstick'), ring: r('.walkstick__base'), on: document.querySelector('.walkstick__base').classList.contains('is-on'), walks: document.querySelector('.walkstick__base').classList.contains('is-on') && parseFloat(document.querySelector('.walkstick__base').style.getPropertyValue('--stick-m') || '0') > 0, style: document.querySelector('.walkstick').getAttribute('style') ?? '' }
  })
  const near = (r, x, y, by = 3) => Math.hypot(r.x - x, r.y - y) <= by
  /** Lets go and waits until the zone is under the resting ring again; how long that took, ms, or -1. */
  const homeAgain = async () => page.evaluate(() => new Promise((done) => { const t0 = performance.now(), f = () => { const z = document.querySelector('.walkstick').getBoundingClientRect(), o = document.querySelector('.walkstick-home').getBoundingClientRect(), t = performance.now() - t0; if (Math.abs(z.bottom - o.bottom) < 1 && document.querySelector('.walkstick').getAnimations().length === 0) done(Math.round(t)); else if (t > 4000) done(-1); else requestAnimationFrame(f) }; f() }))
  const pause = (ms) => page.waitForTimeout(ms)
  /** A thumb put on the resting ring and pushed up: does the stick answer? */
  const answers = async () => { const { home: o } = await see(); await touch('touchStart', [[1, o.x, o.y]]); await touch('touchMove', [[1, o.x, o.y - 40]]); await pause(60 * slow); const s = await see(); await touch('touchEnd', []); await pause(60 * slow); return s.on && s.walks && near(s.ring, o.x, o.y) }

  // Plain walking.
  const { home: o } = await see()
  await touch('touchStart', [[1, o.x + 10, o.y - 14]]); await pause(60 * slow)
  let s = await see(); check('a thumb lands: the ring is under it, and nothing walks yet', s.on && !s.walks && near(s.ring, o.x + 10, o.y - 14))
  await touch('touchMove', [[1, o.x + 10, o.y - 54]]); await pause(60 * slow)
  s = await see(); check('pushed: it walks', s.walks)
  await touch('touchMove', [[1, w - 40, o.y - 14]]); await pause(60 * slow)
  s = await see(); check('dragged far past the ring: the ring follows, whole on the screen, and it walks on', s.on && s.walks && Math.abs(s.ring.x - (w - 40 - 48)) < 3 && s.ring.right <= w, `ring at ${Math.round(s.ring.x)}`)
  await touch('touchMove', [[1, w - 90, o.y - 14]]); await pause(60 * slow)
  await touch('touchStart', [[1, w - 90, o.y - 14], [2, o.x, o.y]]); await pause(60 * slow)
  const two = await see(); check('a second finger on the zone takes nothing', two.on && near(two.ring, s.ring.x, s.ring.y))
  await touch('touchEnd', [[2, o.x, o.y]]); await touch('touchMove', [[1, w - 40, o.y - 14]]); await pause(60 * slow)
  s = await see(); check('it lifts: the first walks on', s.on && s.walks)
  await touch('touchEnd', []); await pause(60 * slow)
  s = await see(); check('let go: it stops', !s.on && !s.walks); check('and leaves nothing behind on the zone', s.style === '' && Math.abs(s.zone.bottom - o.bottom) < 1, s.style)
  check('it answers again', await answers())
  await touch('touchStart', [[1, o.x, o.y]]); await touch('touchMove', [[1, o.x, o.y - 40]]); await pause(60 * slow)
  await touch('touchCancel', []); await pause(60 * slow)
  s = await see(); check('taken away by the phone: it stops, and answers again', !s.on && !s.walks && await answers())

  // The phone turned while it is held.
  await touch('touchStart', [[1, o.x, o.y]]); await touch('touchMove', [[1, o.x, o.y - 40]]); await pause(60 * slow)
  await page.setViewportSize({ width: h, height: w }); await pause(300 * slow)
  await touch('touchMove', [[1, o.x + 30, Math.min(o.y, w) - 60]]).catch(() => {}); await pause(60 * slow)
  s = await see(); check('turned while held: the ring is whole on the screen and it walks on', s.on && s.walks && s.ring.top >= 0 && s.ring.bottom <= w && s.ring.left >= 0 && s.ring.right <= h, `ring at ${Math.round(s.ring.x)},${Math.round(s.ring.y)}`)
  await touch('touchEnd', []).catch(() => {}); await pause(60 * slow)
  s = await see(); check('turned while held, then let go: it stops, the zone under the ring', !s.on && !s.walks && await homeAgain() >= 0); check('and answers there', await answers())
  await page.setViewportSize({ width: w, height: h }); await pause(300 * slow); check('turned back, it answers', await answers())

  // With the Voidsiren in the hand.
  await page.evaluate(() => window.__hold(true)); await pause(60 * slow)
  const low = (await see()).home
  await page.evaluate(() => window.__raise(true)); let took = await homeAgain(); await pause(400 * slow); took = await homeAgain()
  s = await see(); check('raised: ring and zone go up together', took >= 0 && s.home.y < low.y - 80, `up ${Math.round(low.y - s.home.y)}`); check('and it answers there', await answers())
  const high = (await see()).home
  await touch('touchStart', [[1, high.x, high.y]]); await touch('touchMove', [[1, high.x, high.y - 40]]); await pause(60 * slow)
  await page.evaluate(() => window.__raise(false)); await pause(500 * slow)
  s = await see(); check('lowered while held: the ring stays under the thumb and it walks on', s.on && s.walks && near(s.ring, high.x, high.y))
  await touch('touchEnd', []); took = await homeAgain()
  check('let go: the zone is back at the foot', took >= 0 && Math.abs((await see()).zone.bottom - low.bottom) < 1, `after ${took} ms`); check('and answers there', await answers())
  await touch('touchStart', [[1, low.x, low.y]]); await touch('touchMove', [[1, low.x, low.y - 40]]); await pause(60 * slow)
  await page.evaluate(() => window.__raise(true)); await pause(500 * slow)
  s = await see(); check('raised while held: the ring stays under the thumb and it walks on', s.on && s.walks && near(s.ring, low.x, low.y))
  await touch('touchEnd', []); took = await homeAgain(); check('let go: the zone is up over the instrument', took >= 0 && Math.abs((await see()).zone.bottom - high.bottom) < 1, `after ${took} ms`); check('and answers there', await answers())
  // The very moment after letting go: a thumb straight back on the ring at the foot.
  await touch('touchStart', [[1, high.x, high.y]]); await pause(60 * slow); await page.evaluate(() => window.__raise(false)); await pause(500 * slow); await touch('touchEnd', [])
  await touch('touchStart', [[1, low.x, low.y]]); await touch('touchMove', [[1, low.x, low.y - 40]]); await pause(60 * slow)
  s = await see(); check('lowered while held, let go, and at once a thumb at the foot: it answers', s.on && s.walks, `on ${s.on}, zone to ${Math.round(s.zone.bottom)}`); await touch('touchEnd', [])
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all ok')
process.exitCode = failed ? 1 : 0
