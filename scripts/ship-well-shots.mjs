/**
 * ship-well-shots.mjs: a seated ship beside a gravity well. Wells do not pull ships yet, so nothing on screen may say
 * one is pulled. At 390x844 with a finger (ONLY=1440x900 for the desk):
 *   w1-seat     in the Sailfin's seat, moving, inside a well's field: no streaks, no red triangle, no pulsing chip
 *   w2-behind   the same from behind
 *   w3-on-foot  out of the seat: the well takes hold and the display is on at once
 * It checks what it sees. In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/ship-well-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/ship-well-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', only: true, viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : !s.only))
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
  await page.waitForTimeout(12000)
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

  // A 32-core well placed near you (16 cores if that is all there is), then you 70 gibsons back from it: its field
  // (1024) reaches you wherever this flight goes, and its core (32) stands ahead.
  const placed = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const inv = t.useTerrain.getState().inventory
    if (!(inv.counts[196] > 31)) t.useTerrain.setState({ inventory: { ...inv, counts: { ...inv.counts, 196: 40 } } })
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const w = await import('/src/store/useGravityWells.ts')
    const h = t.headNow(); const f = walkLookDirection().forward
    const lx = Math.abs(f.x) > Math.abs(f.z) ? Math.sign(f.x) : 0, lz = lx === 0 ? Math.sign(f.z) || -1 : 0
    const at = { x: h.x + BigInt(lx * 12), y: h.y + 3n, z: h.z + BigInt(lz * 12) }
    let why = w.beginWellPlacing(at, cs.plane, h)
    for (let k = 0; why && k < 20; k++) { await new Promise((r) => setTimeout(r, 500)); why = w.beginWellPlacing(at, cs.plane, h) }
    let cores = 32
    let placed = w.placeWell(cores, '1', h)
    if (placed) { cores = 16; w.beginWellPlacing(at, cs.plane, h); placed = w.placeWell(cores, '1', h) }
    await new Promise((r) => setTimeout(r, 1500))
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const back = { x: h.x - BigInt(lx * 70), y: h.y - 6n, z: h.z - BigInt(lz * 70) }
    C.setState({ position: { ...back }, cursor: { ...back } })
    return { why, placed, cores }
  })
  console.log(`[${name}] well: ${JSON.stringify(placed)}`)
  await page.waitForTimeout(2500)
  const said = () => page.evaluate(async () => {
    const { wellHold, wellField } = await import('/src/store/wellHold.ts'); const p = (await import('/src/store/wellPull.ts')).useWellPull.getState()
    const c = window.__scene?.getObjectByName('well-current')
    return { wells: wellField.n, held: wellHold.active, told: p.wells.size, warned: p.warned.size, streaks: c?.visible ? c.geometry.instanceCount : 0, marks: document.querySelectorAll('.pullmark').length, gravity: (await import('/src/store/useWalk.ts')).useWalk.getState().gravity }
  })
  const quiet = (d) => d.wells > 0 && !d.held && d.told === 0 && d.warned === 0 && d.streaks === 0 && d.marks === 0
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
  // The GRAVITY switch on, as a player may leave it: held off in the seat, and the well holds nothing.
  await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true))
  await ship('setThrottle', 1); await page.waitForTimeout(2500)
  let d = await said(); await shot('w1-seat')
  check(name, 'from the seat, moving in the well\'s field: no streaks, no triangle, no well told to the chip', quiet(d), JSON.stringify(d))
  const viewAt = await page.evaluate(() => {
    const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit')
    const b = e?.getBoundingClientRect()
    return b ? [b.left + b.width / 2, b.top + b.height / 2] : null
  })
  const pressView = async () => { if (opts.hasTouch && viewAt) await page.touchscreen.tap(viewAt[0], viewAt[1]); else await page.keyboard.press('KeyV'); await page.waitForTimeout(3300) }
  await pressView()
  d = await said(); const behind = await shot('w2-behind')
  check(name, 'from behind: the same, nothing says pulled', quiet(d) && behind.outside === true, JSON.stringify(d))
  await pressView()
  await ship('setThrottle', 0); await page.waitForTimeout(800)
  // Ground under where the ship stopped (fixtures/wellGround.ts), or GRAVITY would go off again over the void.
  await page.evaluate(async () => {
    const g = await import('/src/store/fixtures/wellGround.ts'); const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const h = headNow()
    const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems
    const mine = []
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const [n, make] of [['a', g.swellGround], ['b', g.terraceGround]]) mine.push({ key: `t${n}${i}${k}`, type: 'shard', plane: cs.plane, height: 84, mine: false, shard: { ...make(), id: `t${n}`, extent: 32 }, at: { x: h.x + BigInt(i * 64 - 10), y: h.y - 2n, z: h.z + BigInt(k * 64) } })
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
  })
  await page.waitForTimeout(1500)
  await ship('exitShip'); await page.waitForTimeout(1500)
  d = await said(); await shot('w3-on-foot')
  check(name, 'out of the seat and on foot: the well takes hold and the chip is told at once', d.held && d.told > 0, JSON.stringify(d))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
