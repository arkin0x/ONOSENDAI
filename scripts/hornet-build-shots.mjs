/**
 * hornet-build-shots.mjs: the Cyber Hornet, slice 1, at 390x844 with a finger and 1440x900 with a mouse, on a device
 * with nothing set up but `?ship=1&swarm=1` (every ship and the preview's test wall, preview grants only):
 *   hotbar     the bar on foot, the four ships' pictures on it
 *   parked     sat in it at rest, seen from behind (VIEW)
 *   chevron    from the saddle at 64 g/s: the Chevron, the tank and bars, the fans opening
 *   speed      from behind at the top speed, ACCEL held: the fans open, the trail behind
 *   lean       from behind at speed, steering hard: leaned into the turn
 *   wall       from behind, stopped part way up the preview's test wall it rode up
 * With HORNET=<block name> (voidpearl, genesis, ...) only `parked` and `speed`, in that rare colour.
 * It checks what it sees (which ship, gravity held on in the seat, ACCEL climbing, the fans opening, the wall's face
 * taken as the ground). In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/hornet-build-shots.mjs [http://localhost:5311/] [out dir]
 *   SHOT_SCREEN=390x844 (or 1440x900): one screen only.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-shots'
const COLOUR = process.env.HORNET ?? ''
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const tag = COLOUR ? `${COLOUR}-` : ''
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|hornet/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1${COLOUR ? `&hornet=${COLOUR}` : ''}`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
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
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${tag}${what}-${name}.png`, timeout: 90000 }) }
  // The model is fetched first, as it is for a player who owns one.
  await page.evaluate(async () => { await (await import('/src/lib/ships/hornet/data.ts')).loadHornet() })
  // Open air all round, and a road of Gridstone under you that is laid on ahead wherever you ride, ten times a second,
  // in the slots the terrain has open (a ride at 128 gibsons a second leaves the slots open at the start in a second).
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), wl = await import('/src/lib/walkLook.ts')
    const s = t.terrainSession, w = s.world
    const clearSlot = (slot) => { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
    const cleared = new Set()
    for (const slot of w.slots) { clearSlot(slot); cleared.add(slot.key) }
    const at = t.offsetOf(s, t.headNow()).map(Number)
    const y = at[1] - 1
    wl.faceWalkToward({ x: 0, y: 0, z: -1 })
    window.__road = { y, wall: null }
    const lay = () => {
      for (const slot of w.slots) if (!cleared.has(slot.key) && slot.generated) { clearSlot(slot); cleared.add(slot.key) }
      const h = t.offsetOf(s, t.headNow()).map(Number)
      let n = 0
      for (let dx = -20; dx <= 20; dx++) for (let dz = -64; dz <= 20; dz++) {
        const x = h[0] + dx, z = h[2] + dz
        if (w.blockCs(x, y, z) !== 1 && w.setCs(x, y, z, 1)) n++
      }
      const wall = window.__road.wall
      if (wall) for (let dx = -10; dx <= 10; dx++) for (let dy = 1; dy <= 14; dy++) for (const z of wall.z) { const x = wall.x + dx; if (w.blockCs(x, y + dy, z) !== 2 && w.setCs(x, y + dy, z, 2)) n++ }
      if (n) { s.version++; t.useTerrain.setState({}) }
    }
    lay()
    window.__roadTimer = setInterval(lay, 100)
  })
  await page.waitForTimeout(3000)
  // Standing on it, as a player who rides one is.
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
  await page.waitForTimeout(2500)

  if (!COLOUR) {
    const bar = await page.evaluate(async () => {
      const t = (await import('/src/store/useTerrain.ts')).useTerrain
      const { SHIP_KINDS } = await import('/src/lib/ships/shipDef.ts')
      const hot = t.getState().inventory.hotbar
      const img = [...document.querySelectorAll('.terrain-slot--ship img')].map((x) => x.getAttribute('src')?.split('/').pop()?.split('?')[0])
      return { onBar: SHIP_KINDS.map((k) => `${k.id}:${hot.indexOf(k.itemId)}`), img }
    })
    await shot('hotbar')
    check(name, 'all four ships on the bar, the Hornet among them', bar.onBar.every((s) => !s.endsWith(':-1')), JSON.stringify(bar))
  }

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(HORNET.itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 6000))
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const toast = (await import('/src/store/useToast.ts')).useToast.getState().toast
    const sh = await import('/src/store/useShip.ts')
    return `${sh.useShip.getState().seated?.id ?? 'not seated'} gravity:${w.gravity} canSit:${sh.canSit()} slot:${t.getState().inventory.slot}/${i} toast:${toast ? `${toast.label} ${toast.meta ?? ''}` : '-'}`
  })
  check(name, 'seated in the Hornet, gravity held on', sat.startsWith('hornet') && sat.includes('gravity:true'), sat)
  await dismiss()

  const accel = (on) => page.evaluate(async (on) => { (await import('/src/store/useShip.ts')).holdAccel(on) }, on)
  const until = (test, ms = 15000) => page.evaluate(async ([test, ms]) => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight, t0 = performance.now()
    const ok = new Function('f', `return ${test}`)
    while (performance.now() - t0 < ms) { if (ok(f)) return true; await new Promise((r) => setTimeout(r, 30)) }
    return false
  }, [test, ms])
  const flight = () => page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight; return { kind: f.kind, speed: Math.round(f.speed), top: f.top, fans: Math.round((f.fans ?? 0) * 100) / 100, lean: Math.round((f.lean ?? 0) * 100) / 100, accel: f.accel } })
  const view = async (out) => {
    const now = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
    if (now === out) return
    await page.keyboard.press('KeyV')
    await page.evaluate(async (out) => {
      const fv = (await import('/src/store/followView.ts')).useFollowView, t0 = performance.now()
      while (performance.now() - t0 < 6000) { if (fv.getState().outside === out) return; await new Promise((r) => setTimeout(r, 100)) }
    }, out)
    await page.waitForTimeout(1500)
  }
  const stop = () => page.evaluate(async () => { (await import('/src/store/useShip.ts')).allStop?.() })

  // Parked, from behind.
  await view(true)
  await shot('parked')

  if (!COLOUR) {
    // From the saddle at 64: the Chevron.
    await view(false)
    await accel(true)
    await until('f.speed >= 66')
    await accel(false)
    await until('Math.abs(f.speed - 64) < 2', 6000)
    const at64 = await flight()
    await shot('chevron')
    const hud = await page.evaluate(() => (document.querySelector('.ship-screen-hud')?.textContent ?? '').replace(/\s+/g, ' ').trim())
    check(name, 'ACCEL let go part way settles on a stage; the Chevron shows it', at64.speed >= 62 && at64.speed <= 66 && /G\/S/.test(hud), `${JSON.stringify(at64)} hud:"${hud}"`)
    await stop()
    await page.waitForTimeout(1500)
  }

  // At the top speed from behind, ACCEL held: the fans open, the trail behind.
  await view(true)
  await accel(true)
  const top = await until('f.speed >= 120', 20000)
  const fast = await flight()
  await shot('speed')
  check(name, 'ACCEL held climbs to the top, the fans open', top && fast.fans > 0.85, JSON.stringify(fast))

  if (!COLOUR) {
    // Steering hard at speed: leaned into the turn.
    if (opts.hasTouch) await page.evaluate(async () => { (await import('/src/store/walkHold.ts')).holdStart('pad:shots', { fwd: 0, strafe: 1, vert: 0 }) })
    else await page.keyboard.down('KeyD')
    await page.waitForTimeout(500)
    const leaning = await flight()
    await shot('lean')
    if (opts.hasTouch) await page.evaluate(async () => { (await import('/src/store/walkHold.ts')).holdEnd('pad:shots') })
    else await page.keyboard.up('KeyD')
    check(name, 'steering at speed leans the bike', Math.abs(leaning.lean) > 0.15, JSON.stringify(leaning))
    await accel(false)
    await stop()
    await page.waitForTimeout(2500)

    // Up a wall: two thick and fourteen high across the road 24 ahead; ridden into, its face taken as the ground.
    const wall = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts'), wl = await import('/src/lib/walkLook.ts')
      wl.faceWalkToward({ x: 0, y: 0, z: -1 })
      const h = t.offsetOf(t.terrainSession, t.headNow()).map(Number)
      window.__road.wall = { x: h[0], z: [h[2] - 24, h[2] - 25] }
      return 21 * 14 * 2
    })
    await page.waitForTimeout(1500)
    const down0 = await page.evaluate(async () => JSON.stringify((await import('/src/store/useWalk.ts')).walkDown() ?? null))
    await accel(true)
    await until('f.speed >= 24', 8000)
    await accel(false)
    const climbed = await page.evaluate(async (was) => {
      const wf = await import('/src/store/useWalk.ts'), t0 = performance.now()
      while (performance.now() - t0 < 8000) {
        const d = JSON.stringify(wf.walkDown?.() ?? null)
        if (d !== was) { await new Promise((r) => setTimeout(r, 120)); (await import('/src/store/useShip.ts')).allStop?.(); return d }
        await new Promise((r) => setTimeout(r, 10))
      }
      return null
    }, down0)
    await page.waitForTimeout(2000)
    await shot('wall')
    const after = await page.evaluate(async () => ({ seated: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null }))
    check(name, 'rode up the test wall: its face is the ground', wall > 0 && climbed !== null && after.seated === 'hornet', JSON.stringify({ wall, down0, climbed, after }))
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
