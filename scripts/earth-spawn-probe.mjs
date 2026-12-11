/**
 * earth-spawn-probe.mjs: the 3D compass's EARTH from VIEW, and back, for a fresh identity with nothing published (owner
 * phone test of #1230, 2026-12-11: "3D compass > Earth brings me to Earth but leaves the zoom at 2^0; it must bring me
 * to 2^52" and "I had not taken any actions, and my chain chip showed nothing. pressing Earth and then returning made
 * my spawn point marker disappear").
 *
 * 390x844, a finger. VIEW from MAIN, the compass tapped, EARTH pressed: the zoom read at once and after the camera has
 * settled. Then back (BACK=recall: RECALL in VIEW's slot; BACK=view: VIEW back to MAIN, then VIEW again; BACK=return:
 * the view menu's BACK), and whether the spawn marker is in the scene. Shots of each step.
 *
 * Never publishes: LOCAL mode, a fresh key, and every EVENT the page sends over any socket is answered with OK false.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/earth-spawn-probe.mjs http://localhost:53xx/ <out dir>
 * Env: TAG=<word> for the shot names; PLANE=0|1 the plane the fresh key spawns in (default either); BACK as above
 * (default recall); FLY=1 to fly before EARTH; FROM=main for EARTH from MAIN, not VIEW; TUTORIAL=1 to leave the tour on.
 * Exits 1 when the zoom is not 2^52 at Earth or the marker is gone after coming back.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { coordToXyz, hexToCoord } from 'cyberspace-core'

const [BASE = 'http://localhost:5347/', OUT = 'earth-spawn'] = process.argv.slice(2)
const TAG = process.env.TAG ?? 'probe'
const BACK = process.env.BACK ?? 'recall'
const WANT_PLANE = process.env.PLANE
mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
const settle = (page, ms = 600) => page.waitForTimeout(ms)

let sk, pk
for (;;) {
  sk = generateSecretKey(); pk = getPublicKey(sk)
  if (WANT_PLANE === undefined || String(coordToXyz(hexToCoord(pk)).plane) === WANT_PLANE) break
}
const ns = nip19.nsecEncode(sk)
console.log(`key spawns in plane ${coordToXyz(hexToCoord(pk)).plane}`)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
await ctx.routeWebSocket(/.*/, (ws) => {
  const server = ws.connectToServer()
  ws.onMessage((msg) => {
    try { const m = JSON.parse(String(msg)); if (Array.isArray(m) && m[0] === 'EVENT') { console.log('blocked an EVENT'); ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])); return } } catch { /* pass */ }
    server.send(msg)
  })
  server.onMessage((msg) => ws.send(msg))
})
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
await page.addInitScript(([pk, ns, TUT]) => { try { localStorage.setItem('onosendai:live', '0'); if (!TUT) localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns, !!process.env.TUTORIAL])
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
await page.waitForFunction(() => !!window.__store && !!window.__scene && !!window.__camera, null, { timeout: 120_000 })
if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
await settle(page, 8000)
for (let i = 0; i < 3; i++) {
  const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast')); if (b) b.click(); return !!b })
  if (!got) break
  await settle(page, 500)
}

/** The store's zoom and planes, the chain's length, and whether the spawn marker is in the scene (drawn). */
const state = () => page.evaluate(() => {
  const s = window.__store.getState()
  let marker = false
  window.__scene.traverse((o) => { if (o.name === 'spawn-marker' && o.visible) marker = true })
  return { scaleExp: s.scaleExp, plane: s.plane, anchorPlane: s.anchorPlane, chain: s.chain?.length ?? s.actions?.length ?? null, viewing: s.viewing(), focus: s.focus?.label ?? null, marker }
})
const centre = (sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel)
  if (!el) return null
  const b = el.getBoundingClientRect()
  if (b.width === 0 || getComputedStyle(el).visibility !== 'visible' || el.closest('.touchops__away')) return null
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
}, sel)
const tap = async (sel) => { const at = await centre(sel); if (!at) return false; await page.touchscreen.tap(at.x, at.y); return true }

const main = await state()
console.log('MAIN', JSON.stringify(main))
if (process.env.FROM !== 'main') await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
await settle(page, 2500)
const view = await state()
console.log('VIEW', JSON.stringify(view))
check(view.marker, 'the spawn marker shows before EARTH')
await page.screenshot({ path: `${OUT}/${TAG}-1-view.png` })
if (process.env.FLY) { await page.keyboard.down('KeyS'); await settle(page, 1500); await page.keyboard.up('KeyS'); await settle(page, 2000) }

check(await tap('.compassdock canvas, .compassdock .compass-3d, .compassdock'), 'the compass took the tap')
await settle(page, 800)
check(!!(await centre('.hyper__btn--earth')), 'the view menu is open with EARTH')
await page.screenshot({ path: `${OUT}/${TAG}-2-menu.png` })
await tap('.hyper__btn--earth')
const at0 = await state()
await settle(page, 3000)
const at1 = await state()
console.log('EARTH', JSON.stringify(at0), JSON.stringify(at1))
check(at1.scaleExp === 52, `EARTH's zoom is 2^52 (2^${at1.scaleExp}; 2^${at0.scaleExp} at once)`)
const ladder = await page.evaluate(() => [...document.querySelectorAll('[class*="scale"], [class*="zoom"]')].map((e) => (e.textContent ?? '').trim()).filter((t) => /2\^?|\d/.test(t)).slice(0, 4))
console.log('zoom words on screen', JSON.stringify(ladder))
await page.screenshot({ path: `${OUT}/${TAG}-3-earth.png` })

if (BACK === 'recall') check(await tap('.touchops__recall'), 'RECALL took the tap')
else if (BACK === 'view') {
  // RECALL (in VIEW's slot while the cursor is on EARTH), then VIEW, back to MAIN.
  check(await tap('.touchops__recall'), 'RECALL took the tap')
  await settle(page, 1500)
  console.log('after RECALL', JSON.stringify(await state()))
  check(await tap('.touchops__commit.is-view'), 'VIEW took the tap')
  await settle(page, 1500)
  check(!(await state()).viewing, 'back in MAIN')
} else if (BACK === 'return') {
  await tap('.compassdock'); await settle(page, 800)
  check(await tap('.viewmenu__op'), 'BACK took the tap')
}
await settle(page, 3000)
const back = await state()
console.log('BACK', JSON.stringify(back))
check(back.marker, `the spawn marker is back after EARTH and ${BACK}`)
await page.screenshot({ path: `${OUT}/${TAG}-4-back.png` })
// Back in MAIN, VIEW again: the spawn's mark as VIEW's camera sees it.
if (BACK === 'view') {
  check(await tap('.terraindock__btn--view, .touchops__commit.is-view'), 'VIEW again took the tap')
  await settle(page, 2500)
  const again = await state()
  console.log('VIEW AGAIN', JSON.stringify(again))
  if (again.scaleExp === 0) check(again.marker, 'the spawn marker shows in VIEW again')
  await page.screenshot({ path: `${OUT}/${TAG}-5-view-again.png` })
  // VIEW keeps the zoom it was left at (2^52 after RECALL from EARTH): at 2^0, as the scale button's reset puts it.
  if (again.scaleExp !== 0) {
    await page.evaluate(() => { const s = window.__store.getState(); s.adjustScale(-s.scaleExp) })
    await settle(page, 2500)
    const z0 = await state()
    console.log('VIEW AT 2^0', JSON.stringify(z0))
    check(z0.marker, 'the spawn marker shows in VIEW at 2^0')
    await page.screenshot({ path: `${OUT}/${TAG}-6-view-zoom0.png` })
  }
}

await browser.close()
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1) }
console.log('\nall ok')
