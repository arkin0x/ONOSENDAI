/**
 * throttle-held-key-probe.mjs: an Android tablet on its side (1280x800, a touch screen with a keyboard) seated in the
 * Sailfin, then on foot: W held with the keyboard's repeat on (a keydown with repeat:true every 33 ms), alone and with a
 * thumb looking on the scene meanwhile. Every frame it notes whether the throttle (seated) or the stick's home (on
 * foot) is on the page, and counts each time it goes or comes back: it must never go. Pictures before, while held and
 * after. In LOCAL with a throwaway key; every non-localhost request is refused and every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/throttle-held-key-probe.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/throttle-held-key-probe'
const TAG = process.env.TAG ?? 'run'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
})
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
const page = await ctx.newPage()
page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
await page.goto(`${URL}?ship=1`)
await page.waitForTimeout(9000)
for (let i = 0; i < 12; i++) { const ok = await page.evaluate(() => import('/src/store/useTutorial.ts').then(() => true, () => false)).catch(() => false); if (ok) break; await page.waitForTimeout(5000) }
await page.waitForTimeout(2000)
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
})
await page.waitForTimeout(800)
await page.evaluate(async () => {
  ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
  ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  const t = await import('/src/store/useTerrain.ts')
  if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  await t.syncTerrain()
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
})
await page.waitForTimeout(5000)
await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
console.log('pointer: coarse', await page.evaluate(() => matchMedia('(pointer: coarse)').matches))
// A real first touch, as a player's thumb would give: the page knows fingers drive it.
const cdp = await ctx.newCDPSession(page)
const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 7 }] })
await touch('touchStart', 900, 300); await touch('touchEnd', 900, 300)
await page.waitForTimeout(600)

/** Every frame: whether `sel` is on the page and seen, and how often that changed. */
const watch = (sel) => page.evaluate((sel) => {
  const w = { sel, frames: 0, gone: 0, changes: 0, last: null, on: true }
  window.__heldWatch = w
  const seen = () => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && Number(getComputedStyle(e).opacity) > 0.05 }
  const tick = () => { if (!w.on) return; const s = seen(); w.frames++; if (!s) w.gone++; if (w.last !== null && s !== w.last) w.changes++; w.last = s; requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
}, sel)
const stop = () => page.evaluate(() => { const w = window.__heldWatch; w.on = false; return { sel: w.sel, frames: w.frames, gone: w.gone, changes: w.changes, endsSeen: w.last } })

/** W held for `ms` with the repeat on (or one keydown only); a thumb dragging on the scene meanwhile when `look`. */
const holdW = async (ms, { repeat = true, look = false, shotAt = null } = {}) => {
  const t0 = Date.now(); let i = 0, shot = false
  await page.keyboard.down('KeyW')
  if (look) await touch('touchStart', 900, 300)
  while (Date.now() - t0 < ms) {
    if (repeat) await page.keyboard.down('KeyW') // already down: a keydown with repeat:true, as the keyboard sends
    if (look) await touch('touchMove', 900 + ((i * 7) % 120), 300 + ((i * 3) % 40))
    if (shotAt && !shot && Date.now() - t0 > ms / 2) { shot = true; await page.screenshot({ path: shotAt }) }
    i++
    await page.waitForTimeout(33)
  }
  if (look) await touch('touchEnd', 900, 300)
  await page.keyboard.up('KeyW')
}

const scenario = async (label, sel, opts) => {
  await touch('touchStart', 900, 300); await touch('touchEnd', 900, 300)
  await page.waitForTimeout(400)
  await watch(sel)
  await holdW(2500, { ...opts, shotAt: `${OUT}/${TAG}-${label}-held.png` })
  await page.waitForTimeout(500)
  const r = await stop()
  await page.screenshot({ path: `${OUT}/${TAG}-${label}-after.png` })
  console.log(`[${label}] ${JSON.stringify(r)}`)
  check(`${label}: ${sel} stays on the page the whole time`, r.gone === 0 && r.changes === 0 && r.endsSeen, `gone ${r.gone}/${r.frames} frames, ${r.changes} changes`)
}

const seated = await page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain, { shipKind } = await import('/src/lib/ships/shipDef.ts')
  const i = t.getState().inventory.hotbar.indexOf(shipKind('sailfin').itemId)
  if (i < 0) return false
  ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
  await new Promise((r) => setTimeout(r, 2500))
  return !!(await import('/src/store/useShip.ts')).useShip.getState().seated
})
check('seated in the Sailfin', seated)
await page.screenshot({ path: `${OUT}/${TAG}-fly-before.png` })
check('the throttle is on the page before W', await page.evaluate(() => !!document.querySelector('.ship-throttle')))
await scenario('fly-repeat', '.ship-throttle', { repeat: true })
await scenario('fly-once', '.ship-throttle', { repeat: false })
await scenario('fly-repeat-look', '.ship-throttle', { repeat: true, look: true })
await page.evaluate(async () => { (await import('/src/store/useShip.ts')).allStop() })
await page.waitForTimeout(1500)

// Out of the ship, on foot: the stick's home stands where the throttle did.
const out = await page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain, { shipKind } = await import('/src/lib/ships/shipDef.ts')
  const i = t.getState().inventory.hotbar.indexOf(shipKind('sailfin').itemId)
  ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
  await new Promise((r) => setTimeout(r, 2500))
  return !(await import('/src/store/useShip.ts')).useShip.getState().seated
})
check('out of the ship', out)
const stickSel = await page.evaluate(() => { const s = document.querySelector('.walkstick-slot'); return s ? [...s.querySelectorAll('*')].map((e) => e.className?.baseVal ?? e.className).filter(Boolean).slice(0, 6) : null })
console.log('on foot, the slot holds:', JSON.stringify(stickSel))
await page.screenshot({ path: `${OUT}/${TAG}-walk-before.png` })
const STICK = process.env.STICK ?? '.walkstick-home:not(.walkstick-home--keys)'
check(`the stick's home (${STICK}) is on the page before W`, await page.evaluate((s) => !!document.querySelector(s), STICK))
await scenario('walk-repeat', STICK, { repeat: true })
await scenario('walk-repeat-look', STICK, { repeat: true, look: true })

await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
