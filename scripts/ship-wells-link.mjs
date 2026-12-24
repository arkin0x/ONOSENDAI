/**
 * ship-wells-link.mjs - `?ship=1&shipwells=1` opened as a player opens it, on a device with nothing set up, and played
 * through the screen alone (keys and taps, no hand inside the page), so it can be run against a built preview too:
 * TERRAIN, a tap on the Sailfin's slot, two wells ahead, full throttle past them, a tap to get out.
 *
 * LOCAL with a throwaway key: every socket is answered here and every other host refused, so nothing is sent.
 *
 *   node scripts/ship-wells-link.mjs http://localhost:5392/ <out dir>        SIZE=phone|desktop
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const BASE = (process.argv[2] ?? 'http://localhost:5392/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? 'ship-wells-link'
const HOST = new URL(BASE).host
mkdirSync(OUT, { recursive: true })
let bad = 0, sent = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const size of (process.env.SIZE ?? 'desktop,phone').split(',')) {
    const phone = size === 'phone'
    const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`[${size}] ${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`) }
    const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    await ctx.route((u) => u.host !== HOST && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => {
      if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
      ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id, false, 'blocked: shots'])) } })
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(120_000)
    page.on('pageerror', (e) => { bad++; console.log(`[${size}] page error: ${e.message}`) })
    page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|WebGL/i.test(m.text())) { bad++; console.log(`[${size}] console: ${m.text().slice(0, 300)}`) } })
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* no storage */ } }, [pk, ns])
    await page.goto(`${BASE}?ship=1&shipwells=1`)
    const shot = (n) => page.screenshot({ path: `${OUT}/${size}-${n}.png`, timeout: 120000 })
    const quiet = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK|SKIP|NOT NOW)\s*$/i.test(b.textContent ?? '')) b.click() })
    const slot = page.locator('.terrain-slot--ship[aria-label*="Sailfin" i]').first()
    // TERRAIN is where the app opens; from anywhere else T goes there (in TERRAIN it opens SAVED, so never twice).
    await page.waitForFunction(() => document.querySelector('.terrain-hotbar, .buildbar'), null, { timeout: 180_000 })
    await page.waitForTimeout(8000)
    await shot('0-open'); await quiet()
    if (!(await slot.isVisible().catch(() => false))) { await page.keyboard.press('t'); await slot.waitFor({ state: 'visible' }) }
    if (await page.locator('[aria-modal="true"]').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(1000) }
    await shot('1-terrain')
    const wells = () => page.evaluate(() => ({ chip: document.querySelector('.statchip--aurora')?.getAttribute('aria-label') ?? '', pulled: document.querySelectorAll('.pullmark').length > 0 }))
    check('no well before you sit down', (await wells()).chip === '', JSON.stringify(await wells()))
    const tap = () => (phone ? slot.tap() : slot.click())
    await tap(); await page.waitForTimeout(6000)
    await shot('2-seated')
    check('two wells once you sit in the Sailfin', /2 gravity wells/.test((await wells()).chip), JSON.stringify(await wells()))
    check('and neither pulls you there', !(await wells()).pulled)
    // The room chip opened, as anyone does to see what pulls: nothing there that signs or opens a profile.
    const chip = page.locator('.statchip--aurora')
    await (phone ? chip.tap() : chip.click()); await page.waitForTimeout(1500)
    await shot('2b-chip-open')
    const row = await page.evaluate(() => { const r = [...document.querySelectorAll('.welllist__row')]; return { n: r.length, text: r.map((e) => e.textContent).join(' '), labels: r.flatMap((e) => [...e.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)) } })
    check('listed as test wells, with their switch and nothing else to press', row.n === 1 && /TEST WELLS/.test(row.text) && row.labels.length === 1 && /aside/.test(row.labels[0]), JSON.stringify(row))
    await (phone ? chip.tap() : chip.click()); await page.waitForTimeout(500)
    for (let i = 0; i < 3; i++) { await page.keyboard.press('w'); await page.waitForTimeout(120) }
    let pulls = 0, spells = 0, was = false
    for (let i = 0; i < 400 && !(spells >= 2 && !was); i++) {
      await page.waitForTimeout(500)
      const { pulled } = await wells()
      if (pulled) { pulls++; if (!was) { spells++; await shot(`3-pulled-${spells}`) } }
      was = pulled
    }
    check('both pull it on its way straight ahead, and let go', spells >= 2 && !was, `${spells} times, ${pulls} half seconds`)
    await page.keyboard.press('x'); await page.waitForTimeout(500)
    // GRAVITY came on for getting out: over open space with nothing to land on, the app switches it off and says so.
    const gravity = () => page.evaluate(() => localStorage.getItem('onosendai:walkGravity'))
    check('GRAVITY is on for getting out', (await gravity()) === 'on', await gravity())
    await tap(); await page.waitForTimeout(4000)
    await shot('4-out')
    console.log(`[${size}] out: GRAVITY ${await gravity()}`)
    await ctx.close()
  }
} finally { await browser.close() }
if (sent) { bad++; console.log(`FAIL ${sent} events were on their way out (answered here)`) }
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
