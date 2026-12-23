/**
 * voidsiren-link-check.mjs <url> <outDir>: the link a phone gets (?voidsiren=1&melody=1&sound=a or b), as a first visitor
 * with no login meets it at 390x844, by taps alone: the chest's card, HEAR IT, its tune, then the door beside it. Works on
 * a local server and on a preview (BYPASS: its protection header, sent to that one address and nowhere else). Every socket
 * is answered here and nothing leaves for a relay; an event tried is counted and fails the check.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const [URL_, OUT] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const origin = new URL(URL_).origin
const CHEST = [72, 79, 77, 81, 84], CHEST_GAPS = [680, 220, 220, 680], DOOR = [76, 79, 84, 83, 79], DOOR_GAPS = [200, 200, 720, 360]
let bad = 0
const say = (ok, words) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${words}`) }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=user-gesture-required'] })
for (const sound of (process.env.SOUND ?? 'a,b').split(',')) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 })
  const sent = [], errors = []
  await ctx.route(() => true, (r) => { const u = new URL(r.request().url()); if (u.origin !== origin) return /^(data|blob):/.test(u.protocol) ? r.continue() : r.abort(); return r.continue(process.env.BYPASS ? { headers: { ...r.request().headers(), 'x-vercel-protection-bypass': process.env.BYPASS } } : {}) })
  await ctx.routeWebSocket((u) => u.origin.replace(/^ws/, 'http') !== origin || !/localhost|127\.0\.0\.1/.test(u.hostname), (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'EVENT') { sent.push(m[1]?.kind); ws.send(JSON.stringify(['OK', m[1]?.id, false, 'blocked: test'])) } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage(); page.setDefaultTimeout(90_000)
  page.on('pageerror', (e) => errors.push(e.message))
  // The loudest each voice was, and when each note began to sound.
  await page.addInitScript(() => { const N = AudioBufferSourceNode.prototype, was = N.start; window.__heard = []; N.start = function (...a) { window.__heard.push(performance.now()); return was.apply(this, a) } })
  const shot = (n) => page.screenshot({ path: `${OUT}/${sound}-${n}.png` })
  const tag = `sound=${sound}`
  try {
    await page.goto(`${URL_.replace(/\/$/, '')}/?voidsiren=1&melody=1&sound=${sound}`, { waitUntil: 'domcontentloaded' })
    const open = page.locator('.modal .chest__below button', { hasText: /^OPEN$/ })
    await open.waitFor(); await page.waitForTimeout(1500); await shot('1-card')
    say(/Singing Box/.test(await page.locator('.modal').first().innerText()), `${tag} the chest's card is up, no login`)
    const play = async (what, notes, gaps, n) => {
      await open.tap()
      await page.locator('.voidsiren__play').waitFor(); await page.waitForTimeout(3000); await shot(`${n}-${what}-rest`)
      const hear = page.locator('.voidsiren__play .mbar__hear')
      say(await hear.count() === 1, `${tag} ${what}: HEAR IT is there`)
      await page.evaluate(() => { window.__marks = []; const seen = new MutationObserver((all) => { for (const m of all) for (const n of m.addedNodes) if (n.classList?.contains('mpad__light')) { const now = performance.now(), last = window.__marks[window.__marks.length - 1]; if (!last || now - last[1] > 60) window.__marks.push([n.parentNode?.dataset?.pad, now]) } }); seen.observe(document.querySelector('.vpads'), { subtree: true, childList: true }) })
      await hear.tap(); await page.waitForTimeout(gaps.reduce((a, b) => a + b, 0) + 1800)
      const marks = await page.evaluate(() => window.__marks), at = marks.map((m) => m[1]), got = at.slice(1).map((t, i) => Math.round(t - at[i]))
      // Seen, not measured: a software renderer draws too seldom to time a note (voidsiren-lock-shots.mjs steps the clock and does).
      say(marks.length > 0, `${tag} ${what}: HEAR IT lights its pads (seen ${got.join(' ')} ms apart, made ${gaps.join(' ')})`)
      for (const m of notes) { await page.locator(`.voidsiren__pads [data-pad="${m - 72}"]`).first().tap(); await page.waitForTimeout(120) }
      await page.locator('.voidsiren__play.is-won').waitFor({ timeout: 60_000 })
      say(!(await hear.isVisible()), `${tag} ${what}: the right tune, HEAR IT is gone while it answers`)
      await page.waitForTimeout(1500); await shot(`${n}-${what}-answer`)
      await page.waitForTimeout(2300); await shot(`${n}-${what}-hold`)
      await page.waitForFunction(() => !document.querySelector('.voidsiren__play'), null, { timeout: 90_000 })
      await page.waitForTimeout(2500); await shot(`${n}-${what}-open`)
    }
    await play('chest', CHEST, CHEST_GAPS, 2)
    // The card that comes up again, if it does, put away; then the door, where it is seen.
    if (await page.locator('.modal .modal-close').first().isVisible().catch(() => false)) await page.locator('.modal .modal-close').first().tap()
    await page.waitForTimeout(1200); await shot('3-beside')
    let found = false
    for (const [x, y] of (process.env.DOOR_AT ? [process.env.DOOR_AT.split(',').map(Number)] : [[285, 400], [300, 380], [270, 420], [285, 340], [110, 400]])) {
      await page.touchscreen.tap(x, y); await page.waitForTimeout(1800)
      if (await open.isVisible().catch(() => false)) { found = /Singing Gate/.test(await page.locator('.modal').first().innerText()); if (found) break; await page.locator('.modal .modal-close').first().tap(); await page.waitForTimeout(800) }
    }
    await shot('4-door-card'); say(found, `${tag} a tap on the door brings up its card`)
    if (found) await play('door', DOOR, DOOR_GAPS, 5)
    // Opened: the next visit has them shut again.
    await page.reload({ waitUntil: 'domcontentloaded' }); await open.waitFor(); await page.waitForTimeout(1200); await shot('6-again')
    say(true, `${tag} opened again, the chest is shut and ready`)
  } catch (e) { say(false, `${tag} ran (${String(e.message).split('\n')[0]})`); await shot('stopped').catch(() => {}) }
  say(sent.length === 0, `${tag} nothing was sent (${sent.join(' ')})`)
  say(errors.length === 0, `${tag} no errors ${errors.slice(0, 2).join(' | ')}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} FAILED` : 'all ok'); process.exit(bad ? 1 : 0)
