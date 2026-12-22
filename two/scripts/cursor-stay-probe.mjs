/**
 * cursor-stay-probe.mjs: VIEW's cursor no longer follows the camera, in a real browser (owner item 58, 2026-12-10:
 * "the cursor doesn't automatically follow where the VIEW camera goes ... It should only go to where the VIEW camera is
 * when you hit enter or the HOP HERE button, for however long you touch it").
 *
 * At each size: VIEW from MAIN, a fly forward (the fly button, held), a rest well past the old landing. Checked
 * (MODE=after, the default):
 *   - the cursor stayed where it was (on the avatar) and HOP HERE stands ready;
 *   - HOP HERE pressed brings the cursor to where the view is, the camera not moving;
 *   - let go early, nothing hops and the cursor stays where it was brought;
 *   - on a keyboard, Enter does the same.
 * Shots: 1 VIEW at the start, 2 flown with the cursor left behind, 3 HOP HERE held (brought), 4 let go.
 * MODE=before turns the old way back on in the page (lib/viewFly.ts viewFollow) and only records and photographs.
 *
 * Never publishes: LOCAL mode, and every EVENT the page sends over any socket is answered here with OK false.
 *
 * Usage: start the dev server (npx vite --port 53xx), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/cursor-stay-probe.mjs http://localhost:53xx/ <out dir>
 * Env: MODE=before|after, TAG=<word> for the shot names (default MODE), SIZES=390x844t,1024x768t,1440x900.
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5378/', OUT = 'cursor-stay'] = process.argv.slice(2)
const MODE = process.env.MODE ?? 'after'
const TAG = process.env.TAG ?? MODE
const SIZES = [
  { name: '390x844t', viewport: { width: 390, height: 844 }, touch: true },
  { name: '1024x768t', viewport: { width: 1024, height: 768 }, touch: true },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, touch: false },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').includes(s.name))

mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (MODE === 'before') { console.log(`info ${what}`); return } if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
const settle = (page, ms = 600) => page.waitForTimeout(ms)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

/** The cursor, the avatar and where the camera is, as strings and numbers. */
const state = (page) => page.evaluate(() => {
  const s = window.__store.getState()
  const k = (p) => `${p.x},${p.y},${p.z}`
  const cam = window.__camera.position
  return { cursor: k(s.cursor), position: k(s.position), viewing: s.viewing(), cam: [cam.x, cam.y, cam.z] }
})

/** A visible button's centre, by a test on its element. */
const centreOf = (page, sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel)
  if (!el) return null
  const b = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  if (b.width === 0 || cs.visibility !== 'visible' || el.classList.contains('touchops__away')) return null
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
}, sel)

async function press(page, size, at, ms) {
  if (size.touch) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] })
    return async () => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach() }
  }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  if (ms) await settle(page, ms)
  return async () => { await page.mouse.up() }
}

const camMoved = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

async function run(size) {
  console.log(`--- ${size.name}`)
  const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: size.touch ? 2 : 1, isMobile: size.touch && size.viewport.width < 600, hasTouch: size.touch, serviceWorkers: 'block' })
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
  // MODE=before: the old way, the one switch back (lib/viewFly.ts viewFollow: a fly lands the cursor once it rests).
  if (MODE === 'before') await page.evaluate(async () => { (await import('/src/lib/viewFly.ts')).viewFollow.cursor = true })
  // VIEW from MAIN, as its button does.
  await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
  await settle(page, 2500)
  const start = await state(page)
  check(start.viewing, `${size.name}: VIEW is up`)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-1-view.png` })

  // A fly back, away from the avatar and the cursor on it: the fly button held (a finger or the mouse), else S.
  const fly = async (ms) => {
    const back = await centreOf(page, '.flyorb--back')
    if (back) { const up = await press(page, size, back, 0); await settle(page, ms); await up() }
    else { await page.keyboard.down('KeyS'); await settle(page, ms); await page.keyboard.up('KeyS') }
    // Well past the old landing (150 ms of rest and a 300 ms glide).
    await settle(page, 2500)
    return !!back
  }
  const byButton = await fly(2000)
  const flown = await state(page)
  console.log(`${size.name}: fly ${byButton ? 'button' : 'S'}: camera moved ${camMoved(start.cam, flown.cam).toFixed(2)}; cursor ${start.cursor} -> ${flown.cursor}`)
  check(camMoved(start.cam, flown.cam) > 1, `${size.name}: the fly moved the camera`)
  check(flown.cursor === start.cursor, `${size.name}: the cursor stayed where it was (${flown.cursor})`)
  const hop = await centreOf(page, '.viewhop')
  check(!!hop, `${size.name}: HOP HERE stands ready with the view flown off the cursor`)
  check(!!(await centreOf(page, '.recentre')), `${size.name}: the recenter button shows with the view off the cursor`)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-2-flown-cursor-left.png` })
  if (MODE === 'before' || !hop) { await ctx.close(); return }

  // HOP HERE pressed: the cursor comes, the camera stays; let go early, nothing hops.
  const up = await press(page, size, hop, 0)
  await settle(page, 400)
  const held = await state(page)
  await up()
  check(held.cursor !== flown.cursor, `${size.name}: HOP HERE's press brought the cursor (${held.cursor})`)
  check(camMoved(flown.cam, held.cam) < 0.05, `${size.name}: the camera did not move for it (${camMoved(flown.cam, held.cam).toFixed(3)})`)
  await settle(page, 2500)
  const after = await state(page)
  check(after.cursor === held.cursor, `${size.name}: let go, the cursor stays where it was brought`)
  check(after.position === start.position, `${size.name}: let go early, no hop`)
  check(!(await centreOf(page, '.recentre')), `${size.name}: the recenter button goes once the cursor is brought`)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-4-after-hop-here.png` })

  if (!size.touch) {
    // Enter on a keyboard (nothing focused, so the key is the game's): another fly, then Enter tapped.
    await page.evaluate(() => document.activeElement?.blur?.())
    await fly(1500)
    const again = await state(page)
    check(again.cursor === after.cursor, `${size.name}: a second fly leaves the cursor where it was left`)
    await page.keyboard.down('Enter'); await settle(page, 300)
    const entered = await state(page)
    await page.keyboard.up('Enter'); await settle(page, 1500)
    check(entered.cursor !== again.cursor, `${size.name}: Enter brought the cursor (${entered.cursor})`)
    check((await state(page)).position === start.position, `${size.name}: Enter let go early, no hop`)
  }

  // The recenter button sends the camera back to the cursor, the cursor staying where it is.
  await fly(1500)
  const left = await state(page)
  const rc = await centreOf(page, '.recentre')
  check(!!rc, `${size.name}: the recenter button shows again after another fly`)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-5-recenter-shown.png` })
  if (rc) {
    const up3 = await press(page, size, rc, 0); await settle(page, 100); await up3()
    await settle(page, 1500)
    check((await state(page)).cursor === left.cursor, `${size.name}: recenter leaves the cursor where it was`)
    check(!(await centreOf(page, '.recentre')), `${size.name}: and the button goes with the camera back on the cursor`)
  }

  // The held shot last (the screenshot can outlast the bar, so a hop may follow it): another fly, HOP HERE held.
  await fly(1500)
  const hop2 = await centreOf(page, '.viewhop')
  if (hop2) {
    const up2 = await press(page, size, hop2, 0)
    await settle(page, 250)
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-3-hop-here-held.png` })
    await up2()
  }
  await ctx.close()
}

for (const size of SIZES) await run(size)
await browser.close()
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1) }
console.log('\nall ok')
