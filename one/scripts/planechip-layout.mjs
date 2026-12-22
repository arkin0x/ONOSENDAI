/**
 * planechip-layout.mjs: the plane button under the compass (hud/PlaneChip.tsx; owner, 2026-11-29).
 *
 * Superseded (owner, 2026-12-05): the plate under the compass is gone in every mode, the plane is a letter on the
 * compass and the view menu's first button flips it; scripts/plane-letter-layout.mjs checks that. Kept for the record.
 *
 * At 375x667, 390x844, 430x932 and 844x390 (and a desktop), in HOP and in TERRAIN (whose compass is larger), with the view
 * menu shut and open: the button sits directly under the compass, exactly its width (same left and right edges, a gap of
 * 2 to 12px), as tall as GRAVITY (24px), meets neither the compass, the view menu, the menu button nor the top-left stack,
 * stays on screen, its word fits, and a press flips the plane it names. The view menu has no plane button of its own and
 * fits on screen under the button. Nothing reaches a relay: every socket is answered here. With SHOTS=<dir>, a screenshot of each size is saved there.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/planechip-layout.mjs [http://localhost:5391/]
 * Exit 1 on any failure.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5391/'
const SHOTS = process.env.SHOTS
const SIZES = [
  { name: '375x667', w: 375, h: 667, touch: true },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '430x932', w: 430, h: 932, touch: true },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '1440x900 mouse', w: 1440, h: 900, touch: false },
]
const BOXES = { compass: '.compass-3d', chip: '.planechip', menu: '.hamburger-menu', stack: '.instruments', view: '.viewmenu' }
const meet = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
function measure(sels) {
  return Object.fromEntries(Object.entries(sels).map(([k, sel]) => {
    const e = document.querySelector(sel)
    if (!e || getComputedStyle(e).visibility === 'hidden') return [k, null]
    const r = e.getBoundingClientRect()
    return [k, r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null]
  }))
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const fail = (m) => { bad++; console.log(`FAIL ${m}`) }
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForSelector('.planechip', { timeout: 90000 }).catch(() => {})
  await page.waitForTimeout(4000)
  for (const mode of ['hop', 'terrain']) {
  if (mode === 'terrain') {
    if (await page.$('.viewmenu')) { await page.evaluate(() => document.querySelector('.compass-3d')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))); await page.waitForTimeout(400) }
    await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
    await page.waitForTimeout(3000)
  }
  for (const open of [false, true]) {
    const label = `${size.name} ${mode.toUpperCase()} menu ${open ? 'open' : 'shut'}`
    if (open !== (await page.$('.viewmenu') !== null)) { await page.evaluate(() => document.querySelector('.compass-3d')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))); await page.waitForTimeout(600) }
    const r = await page.evaluate(`(${measure.toString()})(${JSON.stringify(BOXES)})`)
    if (!r.chip) { fail(`${label}: no chip`); continue }
    if (!r.compass) fail(`${label}: no compass`)
    const keys = Object.keys(r).filter((k) => r[k])
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) if (meet(r[keys[i]], r[keys[j]]) && [keys[i], keys[j]].includes('chip')) fail(`${label}: chip x ${keys[i] === 'chip' ? keys[j] : keys[i]}`)
    const gap = r.chip.t - r.compass.b
    if (gap < 2 || gap > 12) fail(`${label}: gap under compass ${gap}px`)
    if (Math.abs(r.chip.r - r.compass.r) > 1) fail(`${label}: right edge ${r.chip.r} vs compass ${r.compass.r}`)
    if (Math.abs(r.chip.l - r.compass.l) > 1) fail(`${label}: left edge ${r.chip.l} vs compass ${r.compass.l}: not the compass's width`)
    if (Math.abs(r.chip.b - r.chip.t - 24) > 1) fail(`${label}: ${r.chip.b - r.chip.t}px tall, not GRAVITY's 24px`)
    if (r.chip.r > size.w || r.chip.b > size.h) fail(`${label}: off screen`)
    if (r.view && r.view.b > size.h) fail(`${label}: view menu bottom ${r.view.b} is off screen (${size.h})`)
    if (r.view && r.view.t - r.chip.b < 2) fail(`${label}: view menu ${r.view.t - r.chip.b}px under chip`)
    if (open) {
      // No plane button in the view menu (the one under the compass replaces it), and the menu fits under --viewmenu-top.
      const words = await page.evaluate(() => [...document.querySelectorAll('.viewmenu button')].map((b) => b.textContent.trim()))
      if (words.some((w) => /[DI]-SPACE/.test(w))) fail(`${label}: a plane button in the view menu (${words.join(', ')})`)
      if (r.view) console.log(`${label}: view menu ${(r.view.b - r.view.t).toFixed(0)}px tall, ${r.view.t.toFixed(0)} to ${r.view.b.toFixed(0)} of ${size.h}`)
    }
    if (open) {
      // No menu row is covered by the HUD (the walk pad etc.): the topmost thing at each visible button's centre is the menu's own.
      const covered = await page.evaluate(() => {
        const menu = document.querySelector('.viewmenu')
        const m = menu.getBoundingClientRect()
        return [...menu.querySelectorAll('button')].flatMap((b) => {
          const r = b.getBoundingClientRect()
          const x = r.left + r.width / 2, y = r.top + r.height / 2
          if (y < m.top || y > m.bottom || y > innerHeight) return []
          const top = document.elementFromPoint(x, y)
          return menu.contains(top) ? [] : [`${(b.textContent || b.getAttribute('aria-label') || b.className).trim().slice(0, 12)} under ${top?.className?.toString().slice(0, 30)}`]
        })
      })
      if (covered.length) fail(`${label}: menu rows covered: ${covered.join('; ')}`)
    }
    const fit = await page.evaluate(() => { const c = document.querySelector('.planechip'); return c.scrollWidth <= c.clientWidth })
    if (!fit) fail(`${label}: its word does not fit`)
    console.log(`${label}: ok chip ${JSON.stringify(r.chip)} compass.b ${r.compass.b}`)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${size.name.replace(/ /g, '-')}-${mode}-menu-${open ? 'open' : 'shut'}.png` })
  }
  }
  const wordOf = () => page.evaluate(() => document.querySelector('.planechip')?.textContent)
  const before = await wordOf()
  await page.evaluate(() => document.querySelector('.planechip').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await page.waitForTimeout(600)
  const after = await wordOf()
  if (after === before) fail(`${size.name}: a press did not flip the plane (${before})`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'all ok')
process.exit(bad ? 1 : 0)
