/**
 * nudge-keys-shots.mjs: VIEW with NUDGE shut and open, and R and F against Space and C, in a real browser (owner,
 * 2026-12-11: "when nudge is open, the two arrow buttons for W and S should disappear at the bottom of the screen
 * because they are inactive. R and F should do screen-UP and screen-DOWN just like Space and C (respectively) in both
 * modes, Go and View", and "A little swap" of the pad's R and F arrows with its up and down). Then, 2026-12-12: "F is
 * already DOWN. We should make a rapid F-double-tap turn on gravity. While gravity is on, a double tap turns it off
 * again. While gravity is on, pressing F does nothing. C can be remapped to open the Chat. Remap R to smash. Remap Q to
 * take block again", and Y and H unmapped.
 *
 * At 1440x900 with a mouse: VIEW from MAIN, then checked and photographed:
 *   1 NUDGE shut: the fly buttons (W, S) on the bottom row;
 *   2 NUDGE open: the fly buttons gone, the pad swapped (up R, FAR W, down F over left, NEAR S, right);
 *   R and F held fly the camera up and down (NUDGE shut), and step the cursor up and down as Space and the down arrow
 *   do (NUDGE open); W and S step FAR and NEAR with it open; C opens the CHAT and flies nothing;
 *   3 MAIN (GO): Space steps up and F down; R held is SMASH; Q mines; C opens the CHAT; H and Y do nothing; a quick
 *   double F turns gravity on, and off again.
 *
 * Start a fresh dev server for it: a module changed while the server runs is served at a new address, and the
 * store imports here would read another copy.
 *
 * Never publishes: LOCAL mode, and every EVENT the page sends over any socket is answered here with OK false.
 *
 * Usage: start the dev server (npx vite --port 53xx), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/nudge-keys-shots.mjs http://localhost:53xx/ <out dir>
 * Exits 1 when a check fails.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5378/', OUT = 'nudge-keys'] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const fails = []
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`) }
const settle = (page, ms = 600) => page.waitForTimeout(ms)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' })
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
await page.evaluate(() => document.activeElement?.blur?.())

const state = () => page.evaluate(() => {
  const s = window.__store.getState()
  const cam = window.__camera.position
  return { cursor: `${s.cursor.x},${s.cursor.y},${s.cursor.z}`, position: `${s.position.x},${s.position.y},${s.position.z}`, viewing: s.viewing(), walking: s.walking, cam: [cam.x, cam.y, cam.z] }
})
const visible = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; const b = e.getBoundingClientRect(); return b.width > 0 && getComputedStyle(e).visibility === 'visible' && getComputedStyle(e).display !== 'none' }, sel)
const camUp = (a, b) => b[1] - a[1]
const hold = async (code, ms) => { await page.keyboard.down(code); await settle(page, ms); await page.keyboard.up(code); await settle(page, 400) }

// VIEW from MAIN, as its button does.
await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
await settle(page, 2500)
check((await state()).viewing, 'VIEW is up')
check(await visible('.flyorb--fwd') && await visible('.flyorb--back'), 'NUDGE shut: the fly buttons (W, S) on the row')
await page.screenshot({ path: `${OUT}/1-view-nudge-shut.png` })

// R and F against Space, NUDGE shut: the camera flies up and down, the cursor stays. C opens the CHAT.
const flyBy = async (code) => { const a = await state(); await hold(code, 700); const b = await state(); return { up: camUp(a.cam, b.cam), cursorStayed: a.cursor === b.cursor } }
// Up then down, twice, so the view never goes far below where it started (it stops at the floor under it).
const r = await flyBy('KeyR'); const f = await flyBy('KeyF'); const sp = await flyBy('Space'); const f2 = await flyBy('KeyF')
console.log(`camera up: R ${r.up.toFixed(2)}, F ${f.up.toFixed(2)}, Space ${sp.up.toFixed(2)}, F ${f2.up.toFixed(2)}`)
check(r.up > 0.05 && sp.up > 0.05, 'NUDGE shut: R flies up, as Space')
check(f.up < -0.05 && f2.up < -0.05, 'NUDGE shut: F flies down')
check(r.cursorStayed && f.cursorStayed, 'NUDGE shut: R and F leave the cursor where it is')
const chatOpen = () => page.evaluate(() => !!document.querySelector('section.chatdock'))
const closeChat = async () => { await page.evaluate(async () => { (await import('/src/store/useChat.ts')).useChat.setState({ open: false }); document.activeElement?.blur?.() }); await settle(page, 400) }
const cFly = await flyBy('KeyC')
check(await chatOpen(), 'VIEW: C opens the CHAT')
check(Math.abs(cFly.up) < 0.05 && cFly.cursorStayed, 'VIEW: C flies nothing and steps nothing')
await closeChat()

// NUDGE open (Z): the fly buttons go, the pad stands 3x2 (FAR, up, NEAR over left, down, right).
await page.keyboard.press('KeyZ')
await settle(page, 800)
check(await visible('.touchpad.is-open'), 'NUDGE open: the pad is up')
check(!(await visible('.flyorb--fwd')) && !(await visible('.flyorb--back')), 'NUDGE open: the fly buttons are gone')
const pad = await page.evaluate(() => Object.fromEntries(['up', 'away', 'down', 'left', 'toward', 'right'].map((c) => {
  const e = document.querySelector(`.touchpad.is-open .touchpad__key--${c}`)
  const r = e.getBoundingClientRect()
  return [c, { x: Math.round(r.left), y: Math.round(r.top), key: e.querySelector('.touchpad__keyhint')?.textContent ?? '' }]
})))
console.log(JSON.stringify(pad))
check(pad.away.y === pad.up.y && pad.up.y === pad.toward.y && pad.away.x < pad.up.x && pad.up.x < pad.toward.x, 'the pad\'s top row: FAR, up, NEAR')
check(pad.left.y === pad.down.y && pad.down.y === pad.right.y && pad.down.x === pad.up.x, 'under it: left, down, right')
check(pad.up.key === 'R' && pad.down.key === 'F' && pad.away.key === 'W' && pad.toward.key === 'S', 'keys: R on up, F on down, W on FAR, S on NEAR')
await page.screenshot({ path: `${OUT}/2-view-nudge-open.png` })
await page.screenshot({ path: `${OUT}/2b-view-nudge-open-pad.png`, clip: { x: Math.max(0, pad.up.x - 80), y: Math.max(0, pad.up.y - 120), width: 760, height: 460 } })

// NUDGE open: R steps where Space does, F where the down arrow does; W and S FAR and NEAR.
const stepBy = async (code) => { const a = await state(); await page.keyboard.press(code); await settle(page, 300); const b = await state(); return [a.cursor, b.cursor] }
const back = async (to) => page.evaluate((to) => { const [x, y, z] = to.split(',').map(BigInt); window.__store.setState({ cursor: { ...window.__store.getState().cursor, x, y, z } }) }, to)
for (const [code, twin] of [['KeyR', 'Space'], ['KeyF', 'ArrowDown']]) {
  const [from, byKey] = await stepBy(code)
  await back(from); await settle(page, 300)
  const [, byTwin] = await stepBy(twin)
  await back(from); await settle(page, 300)
  check(byKey !== from && byKey === byTwin, `NUDGE open: ${code} steps the cursor where ${twin} does (${from} -> ${byKey})`)
}
const [wFrom, wTo] = await stepBy('KeyW'); await back(wFrom)
const [sFrom, sTo] = await stepBy('KeyS'); await back(sFrom)
check(wTo !== wFrom && sTo !== sFrom && wTo !== sTo, 'NUDGE open: W and S step FAR and NEAR')

// Shut again: the fly buttons come back where they were.
await page.keyboard.press('KeyZ')
await settle(page, 800)
check(await visible('.flyorb--fwd') && await visible('.flyorb--back'), 'NUDGE shut again: the fly buttons are back')

// MAIN (GO): R steps up as Space, F down as C (gravity off, so both pairs step rather than jump).
await page.keyboard.press('Tab')
await settle(page, 2500)
// MAIN's first visit says WHAT CHANGED (a moment after MAIN comes up): GOT IT, so no dialog holds the keys.
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((el) => /GOT IT/i.test(el.textContent ?? '')), null, { timeout: 8000 }).catch(() => {})
for (let i = 0; i < 3; i++) {
  const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/i.test(el.textContent ?? '')); if (b) b.click(); return !!b })
  if (!got) break
  await settle(page, 600)
}
check(!(await page.evaluate(() => !!document.querySelector('[aria-modal="true"]'))), 'MAIN: no dialog over the scene')
await page.evaluate(() => document.activeElement?.blur?.())
const main = await state()
check(main.walking && !main.viewing, 'MAIN is up (walking)')
// MAIN's walls built around you first: a press before them waits and is made again once they are (useWalk waitedForWalls).
await settle(page, 6000)
// The step WALK (fluid off), so a tap is exactly one cell and the four can be compared.
await page.evaluate(async () => {
  const { useWalk } = await import('/src/store/useWalk.ts')
  const { useFluidWalk } = await import('/src/store/fluidSwitch.ts')
  useFluidWalk.setState({ on: false })
  useWalk.getState().setGravity(false)
})
await settle(page, 600)
/** What one tap of `code` steps the cursor by, read at once (the step WALK shows a step on the press, before its proof). */
const walkDelta = async (code) => {
  await settle(page, 1500)
  const a = await page.evaluate(() => { const c = window.__store.getState().cursor; return [String(c.x), String(c.y), String(c.z)] })
  await page.keyboard.down(code); await settle(page, 40); await page.keyboard.up(code)
  await settle(page, 150)
  const b = await page.evaluate(() => { const c = window.__store.getState().cursor; return [String(c.x), String(c.y), String(c.z)] })
  return b.map((v, k) => (BigInt(v) - BigInt(a[k])).toString()).join(',')
}
// Two taps, early: in this probe the walk stalls after a few steps (its proofs land against a relay that answers every
// EVENT with OK false).
const dSp = await walkDelta('Space')
const dF = await walkDelta('KeyF')
console.log(`MAIN one tap: Space ${dSp}, F ${dF}`)
check(dSp !== '0,0,0' && dSp.split(',').map((v) => -BigInt(v)).join(',') === dF, 'MAIN: Space steps up and F the other way, down')
// R held: SMASH (with nothing under the cross, its swing at nothing); Q: a mine; C: the CHAT; H and Y: nothing.
const probe = async (code) => {
  await page.evaluate(async () => {
    (await import('/src/terrain/smashHold.ts')).useSmashHold.setState({ swingAt: null })
    const { terrainInput } = await import('/src/terrain/terrainInput.ts')
    window.__acts = []
    let v = terrainInput.action
    Object.defineProperty(terrainInput, 'action', { configurable: true, get: () => v, set: (x) => { if (x) window.__acts.push(x.kind); v = x } })
  })
  const before = await state()
  await page.keyboard.down(code); await settle(page, 250)
  const got = await page.evaluate(async () => { const h = (await import('/src/terrain/smashHold.ts')).useSmashHold.getState(); return { smash: h.since !== null || h.swingAt !== null, acts: [...window.__acts], chat: !!document.querySelector('section.chatdock') } })
  await page.keyboard.up(code); await settle(page, 300)
  const after = await state()
  return { ...got, moved: before.cursor !== after.cursor, viewing: after.viewing }
}
const pr = await probe('KeyR'); check(pr.smash && !pr.moved && !pr.chat, `MAIN: R held is SMASH, and steps nothing (${JSON.stringify(pr)})`)
const pq = await probe('KeyQ'); check(pq.acts.includes('mine') && !pq.smash, `MAIN: Q mines (${JSON.stringify(pq)})`)
const pc = await probe('KeyC'); check(pc.chat && !pc.moved, `MAIN: C opens the CHAT (${JSON.stringify(pc)})`)
await closeChat()
for (const code of ['KeyH', 'KeyY']) {
  await page.evaluate(async () => (await import('/src/store/useToast.ts')).useToast.setState({ toast: null }))
  const p = await probe(code)
  const toast = await page.evaluate(async () => (await import('/src/store/useToast.ts')).useToast.getState().toast)
  check(!p.viewing && !p.chat && !p.smash && p.acts.length === 0 && toast === null, `MAIN: ${code[3]} does nothing`)
}
// F twice quickly: gravity on; once: nothing; twice: off. Hard Mode Gravity keeps it on over nothing for the check.
const gravity = () => page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().gravity)
await page.evaluate(async () => { const { useWalk } = await import('/src/store/useWalk.ts'); useWalk.getState().setHardGravity(true); useWalk.getState().setGravity(false) })
await settle(page, 1200)
// Both presses in one tick: a headless renderer here can hold a key event back a second behind a slow frame, far past a
// double press's 350 ms, where a real keyboard's two taps come at once.
const twiceF = async () => {
  await page.evaluate(() => { for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyF', key: 'f', bubbles: true })) })
  await settle(page, 700)
}
await twiceF()
check(await gravity(), 'MAIN: a quick double F turns gravity on')
await settle(page, 600)
await page.keyboard.press('KeyF'); await settle(page, 700)
check(await gravity(), 'MAIN: one F under gravity does nothing to it')
await settle(page, 600)
await twiceF()
check(!(await gravity()), 'MAIN: a quick double F turns gravity off again')
await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setHardGravity(false))
await page.screenshot({ path: `${OUT}/3-main.png` })

await ctx.close()
await browser.close()
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1) }
console.log('\nall ok')
