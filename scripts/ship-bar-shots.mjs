/**
 * ship-bar-shots.mjs: the ship's throttle chip with a mouse (THROTTLE, BURN, STOP beside the hotbar) at 1440x900 and
 * 1280x800, in the app with `?ship=1`, seated in the Sailfin: where the chip stands and what else on the page its box
 * touches (nothing may), and two pictures from the seat, at the first step and at cruise, which also show the
 * terrain's dots at a low speed and gone at a high one.
 * In LOCAL with a throwaway key; every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/ship-bar-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { PNG } from 'pngjs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/ship-bar-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '1280x800', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '1366x768', viewport: { width: 1366, height: 768 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '1280x720', viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '1366x650', viewport: { width: 1366, height: 650 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '1366x600', viewport: { width: 1366, height: 600 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '1280x580', viewport: { width: 1280, height: 580 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '1024x768', viewport: { width: 1024, height: 768 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  // A phone on its side: no chip there, the pictures are for where the display stands (never lifted).
  { name: '844x390', viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '667x375', viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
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



  await page.waitForTimeout(1500)
  // Where the throttle's chip stands, and everything else on the page that its box touches.
  const where = async () => page.evaluate(() => {
    const box = (e) => { const b = e.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) } }
    const chip = document.querySelector('.terrain-shipkeys'), bar = document.querySelector('.terrain-hotbar')
    if (!chip) return null
    const c = chip.getBoundingClientRect(), hit = new Set()
    for (let x = c.left + 2; x <= c.right - 2; x += 6) for (const y of [c.top + 2, (c.top + c.bottom) / 2, c.bottom - 2]) for (const e of document.elementsFromPoint(x, y)) {
      if (e === chip || chip.contains(e) || e.contains(chip) || e.tagName === 'CANVAS' || e === document.body || e === document.documentElement) continue
      const r = e.getBoundingClientRect(); if (r.width > innerWidth * 0.9 && r.height > innerHeight * 0.9) continue
      hit.add(`${e.tagName.toLowerCase()}.${String(e.className).split(' ').slice(0, 2).join('.')}`)
    }
    const slots = [...document.querySelectorAll('.terrain-slot')].map((e) => e.getBoundingClientRect())
    return { chip: box(chip), bar: bar ? box(bar) : null, slots: slots.length ? { left: Math.round(slots[0].left), right: Math.round(slots[slots.length - 1].right) } : null, touches: [...hit] }
  })
  // The display's light on the page with the chip put out of sight: the green of the fuel line in the middle band over
  // the hotbar, and every lit, coloured pixel of the display (grey hull does not count) where the chip's box stands.
  const light = async (c, bar) => {
    await page.evaluate(() => { document.querySelector('.terrain-shipkeys').style.visibility = 'hidden' }); await page.waitForTimeout(250)
    const png = PNG.sync.read(await page.screenshot({ timeout: 90000 }))
    await page.evaluate(() => { document.querySelector('.terrain-shipkeys').style.visibility = '' }); await page.waitForTimeout(250)
    const at = (x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]] }
    const mid = png.width / 2; let fuel = null, speed = null, under = 0, lit = 0
    const grow = (o, x, y) => (o ? { left: Math.min(o.left, x), top: Math.min(o.top, y), right: Math.max(o.right, x), bottom: Math.max(o.bottom, y) } : { left: x, top: y, right: x, bottom: y })
    for (let y = Math.max(0, bar.top - 170); y < bar.top - 1; y++) for (let x = Math.round(mid - 300); x < mid + 300; x++) {
      const [r, g, b] = at(x, y)
      // The speed's cyan figures and the heading over them, in the middle 120 px.
      if (Math.abs(x - mid) < 60 && g > 170 && b > 170 && r < 150) speed = grow(speed, x, y)
      // The fuel line's green (or its red when low): far greener than blue, which the speed's cyan is not.
      if ((g > 150 && g - r > 70 && g - b > 40) || (r > 170 && r - g > 90 && r - b > 90)) fuel = fuel ? { left: Math.min(fuel.left, x), top: Math.min(fuel.top, y), right: Math.max(fuel.right, x), bottom: Math.max(fuel.bottom, y) } : { left: x, top: y, right: x, bottom: y }
    }
    for (let y = c.top; y < c.bottom; y++) for (let x = c.left; x < c.right; x++) { const [r, g, b] = at(x, y); if (Math.max(r, g, b) > 150 && Math.max(r, g, b) - Math.min(r, g, b) > 90) under++; if ((g > 170 && b > 170 && r < 150) || (g > 150 && g - r > 70 && g - b > 40) || (r > 170 && r - g > 90 && r - b > 90)) lit++ }
    return { fuel, speed, under, lit }
  }
  const apart = (a, b) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom)
  for (const id of ['sailfin', 'skiff']) {
    check(name, `seated in the ${id}`, (await sit(id)) === id)
    await ship('setThrottle', 1); await page.waitForTimeout(3500)
    for (const panels of ['open', 'closed']) {
      const cols = await page.evaluate(() => !!document.querySelector('.hud__col'))
      if (cols !== (panels === 'open')) { await page.keyboard.press('KeyM'); await page.waitForTimeout(1200) }
      const w = await where()
      // A menu that covers the whole screen (a narrow window with the panels open) covers the chip too: nothing to measure.
      const covered = w ? await page.evaluate(() => { const c = document.querySelector('.terrain-shipkeys'), b = c.getBoundingClientRect(), e = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2); return !(e && (e === c || c.contains(e))) }) : false
      if (covered) { console.log(`[${name}] ${id}, panels ${panels}: the menu covers the screen and the chip with it`); await shot(`c-${id}-${panels}`); continue }
      if (!w || !w.bar) { console.log(`[${name}] ${id}, panels ${panels}: no throttle chip on this screen`); await shot(`c-${id}-${panels}`); continue }
      const l = await light(w.chip, w.bar)
      await shot(`c-${id}-${panels}`)
      const keys = await page.evaluate(() => { const k = document.querySelector('.terrain-shipkeys__keys'); return !!k && getComputedStyle(k).display !== 'none' })
      const gap = l.fuel ? apart(w.chip, l.fuel) : null
      const gapSpeed = l.speed ? apart(w.chip, l.speed) : null
      console.log(`[${name}] ${id}, panels ${panels}: chip ${JSON.stringify(w.chip)} ${keys ? 'full' : 'short'}, hotbar ${JSON.stringify(w.bar)}, fuel line ${JSON.stringify(l.fuel)}, apart ${gap} px, speed ${JSON.stringify(l.speed)}, apart ${gapSpeed} px, the display's cyan, green or red behind the chip ${l.lit} px (any lit colour of the scene, the hull's amber edge too: ${l.under} px)`)
      check(name, `${id}, panels ${panels}: the chip touches nothing on the page`, w.touches.length === 0, w.touches.join(' '))
      check(name, `${id}, panels ${panels}: the chip is on the screen`, w.chip.left >= 0 && w.chip.right <= screen.viewport.width)
      if (id === 'sailfin') check(name, `${id}, panels ${panels}: the fuel line is found and at least 8 px from the chip`, gap !== null && gap >= 8, `${gap}`)
      if (l.speed) check(name, `${id}, panels ${panels}: the speed is at least 8 px from the chip`, gapSpeed >= 8, `${gapSpeed}`)
      check(name, `${id}, panels ${panels}: none of the display's cyan, green or red behind the chip`, l.lit === 0, `${l.lit} px`)
      // The hotbar under them: the fuel line and the speed end over its top edge.
      if (id === 'sailfin') check(name, `${id}, panels ${panels}: the fuel line and the speed end at least 6 px over the hotbar`, !!l.fuel && !!l.speed && w.bar.top - l.fuel.bottom >= 6 && w.bar.top - l.speed.bottom >= 6, `${l.fuel ? w.bar.top - l.fuel.bottom : null} ${l.speed ? w.bar.top - l.speed.bottom : null}`)
    }
    await ship('setThrottle', 0); await page.waitForTimeout(1500)
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
