// Throwaway, never to be merged: a look at the live site as a new player. Every socket is answered in the page, only GETs go out.
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const OUT = process.argv[3] ?? 'live-look'
mkdirSync(OUT, { recursive: true })
for (const W of [390, 1440]) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
const s = `${size.w}x${size.h}`
const ctx = await (await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })).newContext({ serviceWorkers: 'block', viewport: { width: size.w, height: size.h }, ...(size.touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })
const browser = ctx
let events = 0, socks = 0
// Nothing leaves: every socket is answered here, and only GETs go out.
await ctx.routeWebSocket(/.*/, (ws) => { socks++; ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { events++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: a look'])) } }) })
await ctx.route(/.*/, (r) => { const q = r.request(); if (q.method() === 'GET') return r.continue(); console.log(s, 'refused', q.method(), new URL(q.url()).host); return r.abort() })
const page = await ctx.newPage()
page.setDefaultTimeout(30_000)
page.on('pageerror', (e) => console.log(s, 'PAGE ERROR', e.message))
page.on('console', (m) => { if (m.type() === 'error') console.log(s, 'CONSOLE ERROR', m.text().slice(0, 300), m.location().url.slice(0, 120)) })
page.on('response', (r) => { if (r.status() >= 400) console.log(s, r.status(), r.url().slice(0, 140)) })
const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
const shot = async (n) => { await page.screenshot({ path: `${OUT}/${n}-${s}.png`, timeout: 90_000 }); console.log(s, 'picture', n) }
const words = () => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => (b.getAttribute('aria-label') ?? b.textContent).trim().slice(0, 40)).join(' | ').slice(0, 1500))
const t0 = Date.now(), left = () => 420_000 - (Date.now() - t0)
await page.goto('https://www.onosendai.tech/')
console.log(s, 'version', await page.evaluate(() => fetch('/version.json').then((r) => r.text())).catch(() => 'none'))
await page.waitForTimeout(14000)
await page.locator('button', { hasText: 'LATER' }).first().click({ force: true, timeout: 8000 }).catch(() => console.log(s, 'no LATER'))
const notice = page.locator('.bp-unlock')
{
  const surveyed = () => page.evaluate(() => !!document.querySelector('.terrain-act--survey.is-card') || [...document.querySelectorAll('h2')].some((e) => e.textContent === 'FIELD SURVEY'))
  for (let i = 0; i < 6 && !(await surveyed()); i++) {
    await page.keyboard.down('g')
    for (let k = 0; k < 14 && !(await surveyed()); k++) await page.waitForTimeout(500)
    await page.keyboard.up('g'); await page.waitForTimeout(2500)
  }
  console.log(s, 'surveyed', await surveyed(), Math.round((Date.now() - t0) / 1000), 's')
  const look = async (dx, dy) => { await page.mouse.move(size.w / 2, size.h / 2 - 60); await page.mouse.down(); for (let k = 1; k <= 4; k++) await page.mouse.move(size.w / 2 + dx * k / 4, size.h / 2 - 60 + dy * k / 4); await page.mouse.up() }
  const cardUp = () => page.evaluate(() => [...document.querySelectorAll('h2')].some((e) => e.textContent === 'FIELD SURVEY'))
  for (let i = 0; i < 40 && left() > 120_000; i++) {
    if (await cardUp()) { console.log(s, 'survey card closed'); await page.keyboard.press('Escape'); await page.waitForTimeout(700) }
    if (await notice.count()) break
    await page.keyboard.press('q', { delay: 60 }); await page.waitForTimeout(500)
    if (i % 4 === 3) { await look(0, 110); await page.waitForTimeout(300) }
    if (i % 8 === 7) { await page.keyboard.down('w'); await page.waitForTimeout(700); await page.keyboard.up('w') }
  }
  console.log(s, 'notices', await notice.count(), Math.round((Date.now() - t0) / 1000), 's')
  if (await notice.count()) console.log(s, 'notice says', JSON.stringify(await notice.first().innerText()))
  await page.waitForTimeout(1500)
  await shot('notice')
  await page.locator('.bp-unlock__close').first().click({ force: true, timeout: 5000 }).catch(() => {})
}
await page.keyboard.press('i'); await page.waitForTimeout(2000)
console.log(s, 'tabs', JSON.stringify(await page.locator('.terrain-sheet__tab').allInnerTexts().catch(() => [])))
await page.locator('.terrain-sheet__tab', { hasText: 'BLUEPRINTS' }).first().click({ force: true })
await page.waitForTimeout(1200)
await page.locator('button', { hasText: 'OBTAINED' }).first().click({ force: true })
await page.waitForTimeout(1500)
await shot('blueprints')
console.log(s, 'blueprints', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('[data-blueprint]')].map((r) => r.textContent.slice(0, 50)))))
await page.locator('button:has(svg.lucide-book-open)').first().click({ force: true, timeout: 8000 }).catch((e) => console.log(s, 'no codex button', e.message.split('\n')[0]))
await page.waitForTimeout(1500)
await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('MATERIALS'))?.scrollIntoView({ block: 'start' }))
await page.waitForTimeout(600)
await shot('codex')
console.log(s, 'codex', JSON.stringify(await page.evaluate(() => { const hd = [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('MATERIALS')); const t = [...(hd?.parentElement ?? document).querySelectorAll('.codex__tile')]; return { head: hd?.textContent, tiles: t.length, dark: t.filter((x) => x.classList.contains('is-dark')).length, names: t.filter((x) => /hullplate|chromeblade|darkglass|strut|coil|thruster|lens/i.test(x.outerHTML)).length } })))
console.log(s, 'sockets answered here', socks, 'events stopped', events, Math.round((Date.now() - t0) / 1000), 's')
await browser.close()
}
