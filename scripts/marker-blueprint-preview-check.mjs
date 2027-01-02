/**
 * marker-blueprint-preview-check.mjs: on a preview opened with `?marker=1`, the Region Marker's blueprint is there to
 * examine within the first minute, holding none of its blocks (the owner, 2027-01-01, on his own account: "no blueprint
 * here..."). Two browsers, each at 412x915 with a finger and 1440x900 with a mouse:
 *   fresh     a new profile with nothing stored, as the app starts for anyone new (its first-run screens put away by
 *             Escape, and the mouse the tutorial captures freed, as a person would)
 *   returning a profile with a key and the tutorial long done, as the owner's device is
 * Each waits for the blueprint to arrive by itself (nothing is granted by hand), then goes the way a person does: the
 * NEW BLUEPRINT notice's OPEN if it is up, else the bag's BLUEPRINTS, TOOLS, The Region Marker, EXAMINE; and checks the
 * sheet shows the seven sizes. Every socket is answered here and every other host refused, so nothing reaches a relay.
 *
 *   node scripts/marker-blueprint-preview-check.mjs http://localhost:5341/ <out dir>
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/') + '?marker=1'
const OUT = process.argv[3] ?? '/tmp/marker-blueprint-preview-check'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const lines = []
const check = (tag, what, ok, extra = '') => { if (!ok) bad++; const l = `[${tag}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`; console.log(l); lines.push(l) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
]
for (const who of ['fresh', 'returning']) for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const tag = `${who} ${name}`
  if (process.env.ONLY && process.env.ONLY !== `${who}-${name}`) continue
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(180_000)
  if (opts.hasTouch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  page.on('pageerror', (e) => console.log(`[${tag}] page error: ${e.message}`))
  if (who === 'returning') {
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  }
  const t0 = Date.now()
  const step = (what) => console.log(`[${tag}] ${Math.round((Date.now() - t0) / 1000)} s: ${what}`)
  await page.goto(URL)
  // The blueprint arrives by itself: nothing here grants it.
  const arrived = await page.evaluate(async () => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const t = performance.now()
    for (;;) {
      const s = useBlueprints.getState()
      if (s.cards.some((c) => c.rowKey.endsWith('/game:region-marker'))) return Math.round(performance.now() - t)
      if (performance.now() - t > 60_000) return -1
      await new Promise((r) => setTimeout(r, 250))
    }
  })
  const secs = Math.round((Date.now() - t0) / 1000)
  check(tag, 'the Region Marker blueprint arrives by itself', arrived >= 0, `${secs} s after opening the page`)
  // Whatever first-run screens are up, put away as a person would; the newcomer's card too.
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  await page.waitForTimeout(800)
  step('first-run screens put away')
  await page.screenshot({ path: `${OUT}/${who}-${name}-1-arrived.png` })
  step('shot')
  // The way in: the notice's OPEN when it is up, else the bag's list.
  let way = 'notice'
  const notice = page.locator('.bp-unlock__open').first()
  if (await notice.isVisible().catch(() => false)) await notice.click()
  else {
    way = 'bag'
    await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints') })
    await page.waitForTimeout(1200)
    await page.evaluate(async () => {
      for (const word of [/^\s*BLUEPRINTS\s*$/, /^\s*TOOLS/]) { [...document.querySelectorAll('button, [role=tab]')].find((b) => word.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 700)) }
    })
    step('the list open')
    await page.screenshot({ path: `${OUT}/${who}-${name}-2-list.png` })
    step('shot')
    const row = page.locator('li[data-blueprint$="/game:region-marker"]').first()
    await row.waitFor({ timeout: 15_000 }).catch((e) => console.log(`[${tag}] no row: ${e.message.split('\n')[0]}`))
    await row.scrollIntoViewIfNeeded().catch(() => {})
    const ex = page.getByRole('button', { name: 'Examine The Region Marker' }).first()
    // A real click, as a person's: what stands over the button (a tutorial's card) would stop it, and is said.
    const box = await ex.boundingBox().catch(() => null)
    const over = box ? await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${String(e.className).slice(0, 60)} ${e.getAttribute('aria-label') ?? ''}` : 'nothing' }, [box.x + box.width / 2, box.y + box.height / 2]) : 'no box'
    step(`EXAMINE at ${JSON.stringify(box)}, on top there: ${over}; pointer lock ${await page.evaluate(() => !!document.pointerLockElement)}`)
    // A new desktop player walks the tutorial with the mouse captured, and the card's clicks go to the yellow triangle
    // drawn in its place (hooks/virtualCursor.ts), which a page click cannot move: free it as the browser's Esc does.
    await page.evaluate(() => { try { document.exitPointerLock() } catch {} })
    await page.waitForTimeout(300)
    await ex.click({ timeout: 15_000 }).catch((e) => console.log(`[${tag}] EXAMINE not clicked: ${e.message.split('\n').slice(0, 6).join(' | ')}`))
  }
  step(`EXAMINE pressed (${way})`)
  await page.waitForTimeout(3500)
  const sizes = await page.locator('.bp-ex__size').count()
  const title = await page.locator('.bp-ex__headname').first().textContent().catch(() => null)
  const total = Math.round((Date.now() - t0) / 1000)
  check(tag, `EXAMINE on The Region Marker by the ${way}, with its seven sizes`, sizes === 7 && title === 'The Region Marker', `${JSON.stringify(title)} ${sizes} sizes, ${total} s from opening the page`)
  check(tag, 'within the first minute', total <= 60, `${total} s`)
  await page.screenshot({ path: `${OUT}/${who}-${name}-3-examine.png` })
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(bad ? `${bad} checks FAILED` : 'all checks ok')
process.exit(bad ? 1 : 0)
