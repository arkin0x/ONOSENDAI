/**
 * ship-link-shots.mjs: both ships in the whole app, for what only shows when everything is together (the terrain dots,
 * the far chunks fading, the hull drawn once, the display's glow): each ship from the seat and from behind (VIEW), at
 * 390x844 with a finger and 1440x900 with a mouse, on a device with nothing set up but `?ship=1`:
 *   <ship>-1-still, -2-still-behind     standing still
 *   <ship>-3-cruise, -4-cruise-behind   the second throttle step
 *   <ship>-5-burn, -6-burn-behind       the afterburner
 *   sailfin-7-low, -8-low-behind        the Sailfin low on fuel
 * It checks which ship, which step, the afterburner and inside or outside; the pictures are for looking at.
 * TERRAIN=1: over real rock instead (the ground below is marked surveyed in this page only and the generator makes it,
 * as scripts/ship-graphics-cost.mjs does), with far chunks being built ahead as the ship flies:
 *   <ship>-t1-cruise, -t2-cruise-on (a few seconds further), -t3-burn, -t4-behind
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/ship-link-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/ship-link-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  // Narrower phones, asked for by name (ONLY=360x800,320x693): the Wake must stand between the throttle and JUMP there too.
  { name: '360x800', only: true, viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '320x693', only: true, viewport: { width: 320, height: 693 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : !s.only))
let bad = 0, sent = 0
const TERRAIN = process.env.TERRAIN === '1'
/** Surveyed ground, every chunk out to 10 each way, `down` chunks below you: this page's own session, nothing sent or kept. */
const lay = (page, down = 2) => page.evaluate(async (down) => {
  const t = await import('/src/store/useTerrain.ts')
  const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane), R = 10
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n * BigInt(down), z: c.z + 32n * BigInt(dz), plane: cs.plane })
    s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 })
  }
  s.version++
  await t.syncTerrain()
}, down)
const farStats = (page) => page.evaluate(async () => {
  const [f, b, t] = await Promise.all([import('/src/terrain/farTerrain.ts'), import('/src/store/farBuild.ts'), import('/src/store/useTerrain.ts')])
  return { reach: f.farReach(), copies: f.farStats.chunks, missing: f.farStats.missing, waiting: b.farBuildStats.waiting, building: t.terrainSession?.building.size ?? 0 }
})
/** Until the near chunks are built and the far ones are in; false if it gave up. */
async function settle(page) {
  let s
  for (let i = 0; i < 100; i++) { await page.waitForTimeout(2000); s = await farStats(page); if (i > 3 && s.building === 0 && (s.reach === 0 || (s.waiting === 0 && s.missing === 0))) return true }
  console.log(`NOT settled ${JSON.stringify(s)}`); return false
}
const face = (page, to) => page.evaluate(async (to) => (await import('/src/lib/walkLook.ts')).faceWalkToward(to), to)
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

  const bar = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { SHIP_KINDS } = await import('/src/lib/ships/shipDef.ts')
    const hot = t.getState().inventory.hotbar
    return { kinds: SHIP_KINDS.map((k) => ({ id: k.id, slot: hot.indexOf(k.itemId) })), slots: document.querySelectorAll('.terrain-slot--ship').length, pictures: [...document.querySelectorAll('.terrain-slot--ship img')].map((i) => i.naturalWidth) }
  })
  check(name, 'both ships are on the hotbar, each with its picture', bar.kinds.length === 2 && bar.kinds.every((k) => k.slot >= 0) && bar.slots === 2 && bar.pictures.length === 2 && bar.pictures.every((w) => w > 0), JSON.stringify(bar))
  const hb = await page.locator('.terrain-hotbar').first().boundingBox().catch(() => null)
  if (hb) await page.screenshot({ path: `${OUT}/s1-bar-${name}.png`, clip: { x: Math.max(0, hb.x - 8), y: Math.max(0, hb.y - 8), width: Math.min(opts.viewport.width, hb.width + 16), height: hb.height + 16 }, scale: 'device' })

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

  const view = async (want) => { await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView()); await page.waitForTimeout(3300); const d = await drawn(); check(name, want ? 'VIEW: behind the ship' : 'VIEW again: back in the seat', d.outside === want, JSON.stringify(d)) }
  const pair = async (kind, id, what, ok) => {
    const inside = await shot(`${kind}-${id}`)
    check(name, `${kind}: ${what}`, inside.kind === kind && inside.outside !== true && ok(inside), JSON.stringify(inside))
    await view(true)
    const behind = await shot(`${kind}-${id.replace(/^(\d)/, (n) => String(Number(n) + 1))}-behind`)
    check(name, `${kind}: ${what}, from behind`, behind.kind === kind && behind.drawnOutside > 0, JSON.stringify(behind))
    await view(false)
  }
  if (TERRAIN) {
    for (const kind of ['skiff', 'sailfin']) {
      // Up into open air first (the ship before may have ended against rock), then ground laid under where that is.
      check(name, `seated in the ${kind}`, (await sit(kind)) === kind)
      await face(page, { x: 0.1, y: 1, z: 0.1 })
      await ship('setThrottle', 2); await page.waitForTimeout(4000)
      await ship('setThrottle', 0); await page.waitForTimeout(2000)
      await lay(page); check(name, `${kind}: the ground is built, near and far`, await settle(page))
      await face(page, { x: 0.56, y: -0.06, z: 0.83 })
      await ship('setThrottle', 2); await page.waitForTimeout(3000)
      const a = await shot(`${kind}-t1-cruise`); console.log(`[${name}] far ${JSON.stringify(await farStats(page))}`)
      check(name, `${kind}: cruising over the ground`, a.kind === kind && a.step === 2 && a.speed > 10, JSON.stringify(a))
      await page.waitForTimeout(4000)
      await shot(`${kind}-t2-cruise-on`); console.log(`[${name}] far ${JSON.stringify(await farStats(page))}`)
      await ship('holdBurn', true); await page.waitForTimeout(2500)
      const b = await shot(`${kind}-t3-burn`); console.log(`[${name}] far ${JSON.stringify(await farStats(page))}`)
      check(name, `${kind}: the afterburner over the ground`, b.burn > 0.5, JSON.stringify(b))
      await ship('holdBurn', false); await page.waitForTimeout(800)
      await view(true)
      const applied = await page.evaluate(async () => (await import('/src/scene/followCam.ts')).followCam.applied)
      const c = await shot(`${kind}-t4-behind`)
      console.log(`[${name}] ${kind} from behind: camera outside ${applied}, far ${JSON.stringify(await farStats(page))}`)
      check(name, `${kind}: seen from behind over the ground`, c.kind === kind && c.drawnOutside > 0, JSON.stringify(c))
      await view(false)
      if (kind === 'sailfin') {
        // Nose down into the ground and wait there: do the real blocks come while you sit still against rock? (The far
        // copy stands in for a near chunk until its real blocks are drawn; a first run showed it still standing after ten seconds.)
        await face(page, { x: 0.4, y: -0.7, z: 0.6 })
        for (let i = 0; i < 20; i++) { await page.waitForTimeout(1000); if ((await drawn()).speed < 0.5) break }
        for (const s of [0, 8, 20, 40]) {
          if (s) await page.waitForTimeout((s - (s === 8 ? 0 : s === 20 ? 8 : 20)) * 1000)
          const d = await shot(`${kind}-w${String(s).padStart(2, '0')}-at-rock`)
          console.log(`[${name}] at rock after ${s} s: speed ${d.speed}, far ${JSON.stringify(await farStats(page))}`)
        }
      }
      await ship('setThrottle', 0); await page.waitForTimeout(2500)
    }
  } else for (const kind of ['skiff', 'sailfin']) {
    check(name, `seated in the ${kind}`, (await sit(kind)) === kind)
    await page.waitForTimeout(1500)
    await pair(kind, '1-still', 'standing still', (d) => d.step === 0 && d.speed < 1)
    await ship('setThrottle', 2); await page.waitForTimeout(3500)
    await pair(kind, '3-cruise', 'cruising on the second step', (d) => d.step === 2 && d.speed > 10)
    await ship('holdBurn', true); await page.waitForTimeout(2800)
    const burn = await shot(`${kind}-5-burn`)
    check(name, `${kind}: the afterburner`, burn.kind === kind && burn.burn > 0.5, JSON.stringify(burn))
    await view(true)
    await shot(`${kind}-6-burn-behind`)
    await ship('holdBurn', false); await page.waitForTimeout(1200)
    await view(false)
    if (kind === 'sailfin') {
      await page.evaluate(([k, v]) => { localStorage.setItem(k, v) }, [`onosendai:ship-fuel-test:${pk}:sailfin`, JSON.stringify({ left: 140000, cores: 3 })])
      await ship('setThrottle', 0); await page.waitForTimeout(800)
      check(name, 'out and back into the sailfin with a low tank', (await sit('skiff')) === 'skiff' && (await sit('sailfin')) === 'sailfin')
      await ship('setThrottle', 2); await page.waitForTimeout(3500)
      await pair(kind, '7-low', 'low on fuel', (d) => d.low === true)
    }
    await ship('setThrottle', 0); await page.waitForTimeout(1500)
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)

