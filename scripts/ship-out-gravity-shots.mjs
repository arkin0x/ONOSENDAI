/**
 * ship-out-gravity-shots.mjs: getting out of a ship inside a gravity well's field (owner, 2026-12-25): gravity that was
 * off when you sat down comes back by itself, so the well has you. At 412x915 with a finger and 1440x900:
 *   g1-seat      in the Sailfin's seat inside the field, GRAVITY off since before you sat down
 *   g2-out       just out of the seat: GRAVITY ON is said, once, and on screen
 *   g3-held      a moment later: the well has you, and its display is on
 *   g4-own-off   seated again, GRAVITY switched off in the seat, and out: it stays off, your own choice
 * It checks what it sees. In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/ship-out-gravity-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/ship-out-gravity-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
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

  const toast = () => page.evaluate(async () => { const t = (await import('/src/store/useToast.ts')).useToast.getState().toast; return t ? `${t.label} ${t.meta ?? ''}`.trim() : null })
  const saved = () => page.evaluate(async () => (await import('/src/store/walkGravity.ts')).loadGravity())
  const ground = () => page.evaluate(async () => {
    // Ground under where the ship stopped (fixtures/wellGround.ts), so a walker with gravity has something to stand on.
    const g = await import('/src/store/fixtures/wellGround.ts'); const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const h = headNow()
    const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems
    const mine = []
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const [n, make] of [['a', g.swellGround], ['b', g.terraceGround]]) mine.push({ key: `t${n}${i}${k}`, type: 'shard', plane: cs.plane, height: 84, mine: false, shard: { ...make(), id: `t${n}`, extent: 32 }, at: { x: h.x + BigInt(i * 64 - 10), y: h.y - 2n, z: h.z + BigInt(k * 64) } })
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
  })

  // GRAVITY is off, and was before sitting down: the switch is not touched in the seat.
  check(name, 'seated in the Sailfin', (await sit('sailfin')) === 'sailfin')
  await ship('setThrottle', 1); await page.waitForTimeout(2500)
  await ship('setThrottle', 0); await page.waitForTimeout(800)
  let d = await said(); await shot('g1-seat')
  check(name, 'in the seat inside the field: gravity off, nothing holds the ship', d.wells > 0 && !d.gravity && !d.held, JSON.stringify(d))
  await ground()
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/store/useToast.ts')).useToast.setState({ toast: null }))
  // Looked at straight away: there is one line for such words, and the next thing that happens (a wall met as the
  // well pulls you in) takes it over.
  await ship('exitShip'); await page.waitForTimeout(60)
  const word = await toast(); const chip = await page.evaluate(() => { const e = document.querySelector('.hyperbar--toast'); const b = e?.getBoundingClientRect(); return e && b.width > 0 && b.height > 0 && b.left >= 0 && b.right <= innerWidth ? e.textContent : null })
  await shot('g2-out'); d = await said()
  check(name, 'out of the seat: gravity is on by itself, kept, and GRAVITY ON is on screen', d.gravity && (await saved()) === true && word === 'GRAVITY ON' && /GRAVITY\s*ON/.test(chip ?? ''), JSON.stringify({ ...d, word, chip }))
  await page.waitForTimeout(1500)
  d = await said(); await shot('g3-held')
  check(name, 'a moment later: the well has you and its display is on', d.held && d.told > 0, JSON.stringify(d))

  // Seated again, and GRAVITY switched off in the seat: your own choice stands when you get out.
  check(name, 'seated again', (await sit('sailfin')) === 'sailfin')
  await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
  await page.waitForTimeout(600)
  await ship('exitShip'); await page.waitForTimeout(1500)
  d = await said(); await shot('g4-own-off')
  check(name, 'switched off in the seat, and out: gravity stays off, the well holds nothing', !d.gravity && !d.held, JSON.stringify(d))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
