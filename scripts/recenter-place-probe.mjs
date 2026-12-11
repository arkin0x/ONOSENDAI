/**
 * recenter-place-probe.mjs: where RECENTER lands on a phone, and whether it covers any control (owner phone test of
 * #1230, 2026-12-11: "the recall button blocks the view toggle button so i cant fully test this").
 *
 * At each size: VIEW from MAIN, a fly back (so RECENTER shows), then every visible control on the page is measured and
 * any that RECENTER's box touches is listed. A shot of each.
 *
 * Never publishes: LOCAL mode, a fresh key, and every EVENT the page sends over any socket is answered with OK false.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/recenter-place-probe.mjs http://localhost:53xx/ <out dir>
 * Env: TAG=<word> for the shot names, SIZES=390x844t,... to pick sizes, MENU=1 to also open the view menu.
 * Then VIEW's slot: VIEW, not RECALL, with the cursor still on you, and VIEW pressed goes back to MAIN; and the next
 * VIEW has the camera as far from the cursor as the first did (the fly's orbit restored, as RECALL restores it).
 * Exits 1 when RECENTER covers anything or does not show, or VIEW is not in its slot or does not go back.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5347/', OUT = 'recenter-place'] = process.argv.slice(2)
const TAG = process.env.TAG ?? 'probe'
const SIZES = [
  { name: '390x844t', viewport: { width: 390, height: 844 } },
  { name: '412x915t', viewport: { width: 412, height: 915 } },
  { name: '844x390t', viewport: { width: 844, height: 390 } },
  { name: '915x412t', viewport: { width: 915, height: 412 } },
  { name: '768x1024t', viewport: { width: 768, height: 1024 } },
  { name: '1024x768t', viewport: { width: 1024, height: 768 } },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').includes(s.name))

mkdirSync(OUT, { recursive: true })
const fails = []
const settle = (page, ms = 600) => page.waitForTimeout(ms)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

/** RECENTER's box and every other visible control it touches. */
const overlaps = (page) => page.evaluate(() => {
  const vis = (el) => {
    const b = el.getBoundingClientRect()
    if (b.width < 2 || b.height < 2) return null
    const cs = getComputedStyle(el)
    if (cs.visibility !== 'visible' || cs.display === 'none' || Number(cs.opacity) < 0.05 || cs.pointerEvents === 'none') return null
    if (el.closest('.touchops__away, [aria-hidden="true"]')) return null
    return b
  }
  const rc = document.querySelector('.recentre')
  const r = rc && vis(rc)
  if (!r) return { recentre: null, hits: [], all: [] }
  const hits = []
  const all = []
  for (const el of document.querySelectorAll('button, [role="button"], a[href], input, .compassdock, .compass-3d, .flyorb')) {
    if (el === rc || rc.contains(el) || el.contains(rc)) continue
    const b = vis(el)
    if (!b) continue
    const name = `${el.tagName.toLowerCase()}.${String(el.className).split(' ').filter(Boolean).slice(0, 3).join('.')} "${(el.textContent ?? '').trim().slice(0, 20)}"`
    const box = [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]
    if (b.right > window.innerWidth * 0.5) all.push(`${name} ${box}`)
    if (b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) hits.push(`${name} ${box}`)
  }
  return { recentre: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], hits, all }
})

/** The camera's distance from the cursor, in render cells (the orbit's length while the view is on the cursor). */
const camDist = (page) => page.evaluate(() => {
  const [x, y, z] = window.__store.getState().cursorOffset()
  const c = window.__camera.position
  return Math.hypot(c.x - x, c.y - y, c.z - z)
})

async function run(size) {
  console.log(`--- ${size.name}`)
  const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: 2, isMobile: Math.min(size.viewport.width, size.viewport.height) < 600, hasTouch: true, serviceWorkers: 'block' })
  await ctx.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((msg) => {
      try { const m = JSON.parse(String(msg)); if (Array.isArray(m) && m[0] === 'EVENT') { ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])); return } } catch { /* pass */ }
      server.send(msg)
    })
    server.onMessage((msg) => ws.send(msg))
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__scene && !!window.__camera, null, { timeout: 120_000 })
  if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
  await settle(page, 8000)
  for (let i = 0; i < 3; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast')); if (b) b.click(); return !!b })
    if (!got) break
    await settle(page, 500)
  }
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await settle(page, 2500)
  const dist0 = await camDist(page)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-1-view.png` })
  // A fly back, by the S key (the same fly as the button's), so RECENTER shows.
  await page.keyboard.down('KeyS'); await settle(page, 1500); await page.keyboard.up('KeyS')
  await settle(page, 2500)
  const o = await overlaps(page)
  console.log(`recentre ${o.recentre}`)
  for (const a of o.all) console.log(`  right half: ${a}`)
  if (!o.recentre) fails.push(`${size.name}: RECENTER did not show`)
  for (const h of o.hits) { console.log(`  OVERLAP ${h}`); fails.push(`${size.name}: RECENTER covers ${h}`) }
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-2-recenter.png` })
  // The cursor stayed on you, so VIEW keeps its slot (no RECALL there), and a press goes back to MAIN.
  const slot = await page.evaluate(() => {
    const seen = (sel) => { const el = document.querySelector(sel); return !!el && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility === 'visible' && !el.closest('.touchops__away') }
    return { view: seen('.touchops__commit.is-view'), recall: seen('.touchops__recall') }
  })
  console.log(`VIEW's slot: ${JSON.stringify(slot)}`)
  if (!slot.view || slot.recall) fails.push(`${size.name}: VIEW's slot holds ${slot.recall ? 'RECALL' : 'nothing'} after a fly with the cursor on you`)
  if (slot.view) {
    const b = await page.evaluate(() => { const r = document.querySelector('.touchops__commit.is-view').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    await page.touchscreen.tap(b.x, b.y)
    await settle(page, 1500)
    const viewing = await page.evaluate(() => window.__store.getState().viewing())
    console.log(`VIEW pressed: ${viewing ? 'still in VIEW' : 'back in MAIN'}`)
    if (viewing) fails.push(`${size.name}: VIEW pressed after a fly did not go back to MAIN`)
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-3-view-pressed.png` })
    // The next VIEW: the camera at the distance from the cursor it had before the fly (the orbit the fly brought in
    // restored, as RECALL restores it), not left where the fly's stop brought it in.
    await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
    await settle(page, 2500)
    const dist1 = await camDist(page)
    console.log(`camera from the cursor: first VIEW ${dist0.toFixed(2)}, next VIEW ${dist1.toFixed(2)}`)
    if (Math.abs(dist1 - dist0) > 0.05 * dist0) fails.push(`${size.name}: the next VIEW's camera is ${dist1.toFixed(2)} from the cursor, not ${dist0.toFixed(2)}`)
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-4-next-view.png` })
  }
  await ctx.close()
}

for (const size of SIZES) await run(size)
await browser.close()
if (fails.length) { console.log(`\n${fails.length} FAILED`); for (const f of fails) console.log(f); process.exit(1) }
console.log('\nall ok')
