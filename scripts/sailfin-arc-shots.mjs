/**
 * sailfin-arc-shots.mjs: the Sailfin's speed arc on every phone, in the app with its controls round it, at 320x693,
 * 360x800, 390x844, 412x915, 430x932 and 768x1024 with a finger and 1440x900 with a mouse (ONLY=360x800 for one), with `?ship=1`:
 *   a1-still  a2-cruise  a3-burn  a4-target-ahead
 * It checks that the arc is drawn and that its tips stand clear of the throttle and of JUMP's circle, from where those
 * controls really are on the page. In LOCAL with a throwaway key; every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/sailfin-arc-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/sailfin-arc-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '320x693', viewport: { width: 320, height: 693 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '360x800', viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '430x932', viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '768x1024', viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, only: _only, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(9000)
  // A cold dev server may still be preparing the app's modules (and reload the page once): wait until one loads.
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
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })

  const sit = (id) => page.evaluate(async (id) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(shipKind(id).itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  }, id)
  const ship = (fn, arg) => page.evaluate(async ([fn, arg]) => { (await import('/src/store/useShip.ts'))[fn](arg) }, [fn, arg])
  const drawn = () => page.evaluate(async () => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const fv = (await import('/src/store/followView.ts')).useFollowView.getState()
    let outside = 0, cockpit = 0
    window.__scene?.traverse((o) => { if (o.name === 'ship-outside' && o.visible) outside++ })
    return { kind: f.kind, step: f.step, speed: Math.round(f.speed * 10) / 10, top: f.top, burn: Math.round(f.burn * 100) / 100, fuel: f.fuel, low: f.fuelLow, empty: f.fuelEmpty, outside: fv.outside, drawnOutside: outside, cockpit }
  })
  const shot = async (id) => { const d = await drawn(); await page.screenshot({ path: `${OUT}/${id}-${name}.png`, timeout: 90000 }); console.log(`[${name}] ${id}: ${JSON.stringify(d)}`); return d }


  check(name, 'seated in the Sailfin', (await sit('sailfin')) === 'sailfin')
  // Where the display says its arc is, against where the throttle and JUMP really are on this screen.
  const room = await page.evaluate(async () => {
    const hud = await import('/src/lib/ships/sailfin/hud.ts')
    const w = window.innerWidth, h = window.innerHeight
    const lay = hud.sailfinHudLayout(w / h, 'low', w)
    const box = (sel) => { const e = document.querySelector(sel); const b = e?.getBoundingClientRect(); return b ? { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) } : null }
    const jump = document.querySelector('button[title^="Jump"]')?.getBoundingClientRect()
    const panel = lay.wake.h * h / 2, apex = (h / 2) * (1 - lay.wake.y) - 0.22 * panel, reach = Math.sin(lay.half) * 4 * panel
    return { bare: 'bare' in lay ? !!lay.bare : false, thin: !!lay.thin, lift: Math.round((lay.lift ?? 0) * 10) / 10, apex: Math.round(apex), reach: Math.round(reach * 10) / 10, tips: [Math.round(w / 2 - reach), Math.round(w / 2 + reach)], throttle: box('.ship-throttle') ?? box('[class*="throttle"]'), jump: jump ? { left: Math.round(jump.left), top: Math.round(jump.top), right: Math.round(jump.right), bottom: Math.round(jump.bottom) } : null }
  })
  console.log(`[${name}] layout ${JSON.stringify(room)}`)
  if (opts.hasTouch) {
    check(name, 'the arc is drawn', room.bare === false && room.reach >= 10, JSON.stringify(room))
    // The lever's box is 12 px wider than the plate drawn in it (hud/ShipThrottle.tsx: the plate is inset).
    if (room.throttle) check(name, 'its left tip stands clear of the throttle', room.tips[0] >= room.throttle.right - 12 + 5, `${room.tips[0]} against the plate's edge at ${room.throttle.right - 12}`)
    if (room.jump) { const r = (room.jump.right - room.jump.left) / 2, cx = room.jump.left + r, cy = room.jump.top + r, d = Math.hypot(cx - room.tips[1], Math.max(0, cy - (room.apex + 4))); check(name, 'its right tip stands clear of JUMP\'s circle', d >= r + 5, `${Math.round(d)} from its middle, radius ${r}`) }
  }
  await page.waitForTimeout(1500)
  await shot('a1-still')
  await ship('setThrottle', 2); await page.waitForTimeout(3500)
  const cruise = await shot('a2-cruise')
  check(name, 'cruising', cruise.step === 2 && cruise.speed > 15, JSON.stringify(cruise))
  await ship('holdBurn', true); await page.waitForTimeout(2600)
  const burn = await shot('a3-burn')
  check(name, 'the afterburner is on', burn.burn > 0.5, JSON.stringify(burn))
  await ship('holdBurn', false); await page.waitForTimeout(1500)
  // A target dead ahead: the kite stands on the arc's middle and fills (read in the picture; the seat's own state is not exported).
  await page.evaluate(async () => {
    const { targetScreens } = await import('/src/lib/targets.ts')
    const put = () => { targetScreens.shot = { x: 0, y: 0, onScreen: true, behind: false, vx: 0, vy: 0, vz: -1, distance: 100n, px: 0, chosen: 'chunk' }; window.__target = requestAnimationFrame(put) }
    put()
  })
  await page.waitForTimeout(1800)
  await shot('a4-target-ahead')
  await page.evaluate(() => cancelAnimationFrame(window.__target))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
