/**
 * sailfin-dive-shots.mjs: the Sailfin diving straight down (and climbing straight up), on a phone held upright with a
 * finger (412 by 915) and a desktop with a mouse (1440 by 900), from the seat and from behind (VIEW):
 *   d1-<view>-level        cruising level, for comparison
 *   d2-<view>-down         looked straight down by a drag, held still
 *   d3-<view>-down-turn-N  straight down, a slow drag sideways: frames a quarter of a second apart
 *   d4-<view>-down-after   the drag let go
 *   d5-<view>-up-turn      straight up, the same drag sideways
 *   d6-<view>-level-turn   level, the same drag sideways: the lean into a turn, as ever
 * Each frame prints the look's pitch, the turn rate the ship reads, and how far the ship is rolled on screen (from
 * behind: its up against the screen's up; from the seat: the cockpit's own lean into a turn).
 * The check: diving or climbing straight, a turn of the look rolls the ship on screen a tenth as far as the same turn
 * leans it level, or less, and it is level again once the drag stops.
 *
 * Nothing reaches a relay, and nothing is signed: LOCAL.
 * Usage: start the dev server, then node scripts/sailfin-dive-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/sailfin-dive-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : true))
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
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

  const seated = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(shipKind('sailfin').itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  })
  check(name, 'seated in the Sailfin', seated === 'sailfin', seated)
  if (seated !== 'sailfin') { await ctx.close(); continue }
  const ship = (fn, arg) => page.evaluate(async ([fn, arg]) => { (await import('/src/store/useShip.ts'))[fn](arg) }, [fn, arg])
  // The look turned by a drag of dx, dy CSS pixels, as a finger or the captured mouse turns it.
  const look = (dx, dy) => page.evaluate(async ([dx, dy]) => { (await import('/src/lib/walkLook.ts')).walkLookBy(dx, dy) }, [dx, dy])
  // In the page, every frame: a drag of `px` CSS pixels sideways while asked, and how the ship sits on screen:
  // the look's pitch (its own, not the camera's behind you), the turn rate the ship reads, how far the ship drawn from
  // behind is rolled against the screen's up, and from the seat the cockpit's lean (lib/ships/sailfin/sailfinCockpit.ts:
  // 0.07 radians for each radian a second of turn, at most 0.16).
  await page.evaluate(async () => {
    const wl = await import('/src/lib/walkLook.ts'), fl = await import('/src/lib/ships/flight.ts'), we = await import('/src/lib/walkEye.ts')
    const fv = (await import('/src/store/followView.ts')).useFollowView
    const probe = window.__dive = { px: 0, samples: [], on: true }
    const read = () => {
      const f = fl.shipFlight, cam = window.__camera, e = cam.matrixWorld.elements
      const cr = [e[0], e[1], e[2]], cu = [e[4], e[5], e[6]]
      const pitch = Math.asin(Math.max(-1, Math.min(1, we.walkFacing.forward.y))) * 180 / Math.PI
      let roll = null
      window.__scene?.traverse((o) => {
        if (o.name !== 'ship-outside' || !o.visible) return
        o.updateWorldMatrix(true, false)
        const m = o.matrixWorld.elements, u = [m[4], m[5], m[6]]
        roll = Math.atan2(u[0] * cr[0] + u[1] * cr[1] + u[2] * cr[2], u[0] * cu[0] + u[1] * cu[1] + u[2] * cu[2]) * 180 / Math.PI
      })
      const seatRoll = Math.max(-0.16, Math.min(0.16, -f.yawRate * 0.07)) * 180 / Math.PI
      return { outside: fv.getState().outside, pitch, yawRate: f.yawRate, roll, seatRoll }
    }
    window.__diveRead = read
    const tick = () => { if (!probe.on) return; probe.samples.push(read()); if (probe.px) wl.walkLookBy(probe.px, 0); requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  })
  const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10)
  const read = async () => { const d = await page.evaluate(() => window.__diveRead()); return { outside: d.outside, pitch: r1(d.pitch), yawRate: r1(d.yawRate), roll: r1(d.roll), seatRoll: r1(d.seatRoll) } }
  const shot = async (id) => { const d = await read(); await page.screenshot({ path: `${OUT}/${id}-${name}.png`, timeout: 90000 }); console.log(`[${name}] ${id}: ${JSON.stringify(d)}`); return d }
  const rollOf = (d) => (d.outside ? Math.abs(d.roll ?? 0) : Math.abs(d.seatRoll))
  // A steady drag sideways, `px` CSS pixels a frame for `ms`, pictures every 250 ms; what every frame read meanwhile.
  const sideways = async (id, px, ms) => {
    await page.evaluate((px) => { window.__dive.samples = []; window.__dive.px = px }, px)
    for (let t = 250, n = 1; t <= ms; t += 250, n++) { await page.waitForTimeout(250); await shot(`${id}-${String(n).padStart(2, '0')}`) }
    const samples = await page.evaluate(() => { window.__dive.px = 0; return window.__dive.samples })
    const most = Math.max(0, ...samples.map(rollOf)), turn = Math.max(0, ...samples.map((x) => Math.abs(x.yawRate)))
    const pitches = samples.map((x) => x.pitch)
    console.log(`[${name}] ${id}: ${samples.length} frames, pitch ${r1(Math.min(...pitches))} to ${r1(Math.max(...pitches))}, most roll ${r1(most)} deg, most turn read ${r1(turn)} rad/s`)
    return { most, frames: samples.length, pitch: pitches[0] }
  }
  // A frame's worth of stillness: what every frame reads while nothing is dragged, for `ms`.
  const still = async (ms) => {
    await page.evaluate(() => { window.__dive.samples = [] })
    await page.waitForTimeout(ms)
    const samples = await page.evaluate(() => window.__dive.samples)
    return Math.max(0, ...samples.map(rollOf))
  }
  const pitchNow = async () => (await read()).pitch
  // The look pitched to `deg` by drags, as a finger would: which way of drag is down is measured first.
  // Until the look has stopped turning: its pitch the same over three frames (a drag is spent over several, and a
  // software-drawn frame here can take a third of a second).
  const settle = async () => {
    let was = await pitchNow(), same = 0
    for (let k = 0; k < 40 && same < 3; k++) { await page.waitForTimeout(150); const p = await pitchNow(); same = Math.abs(p - was) < 0.05 ? same + 1 : 0; was = p }
    return was
  }
  // Which way of drag looks down: a drag one way, and if the look was already as far as it goes that way, the other.
  let downSign = 1
  {
    const p0 = await settle()
    await look(0, Math.round(opts.viewport.width / 36))
    const p1 = await settle()
    if (Math.abs(p1 - p0) > 0.5) downSign = p1 < p0 ? 1 : -1
    else { await look(0, -Math.round(opts.viewport.width / 36)); downSign = (await settle()) > p1 ? 1 : -1 }
  }
  const pitchTo = async (deg) => {
    let p = await settle()
    for (let k = 0; k < 30; k++) {
      if (Math.abs(p - deg) < 1.5 || (deg <= -89 && p < -88.5) || (deg >= 89 && p > 88.5)) break
      // A drag across the screen turns the look 360 degrees (lib/walkLook.ts): most of the way there each time, never past.
      await look(0, (p > deg ? 1 : -1) * downSign * Math.max(1, Math.abs(p - deg) * 0.8 * opts.viewport.width / 360))
      const was = p
      p = await settle()
      // Turned away from it, or not at all against a limit: the other way of drag is down.
      if (Math.abs(p - deg) > Math.abs(was - deg) - 0.2) downSign = -downSign

    }
    return p
  }
  await pitchTo(0)
  await ship('setThrottle', 2); await page.waitForTimeout(2500)

  const viewAt = await page.evaluate(() => {
    const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit')
    const b = e?.getBoundingClientRect()
    return b ? [b.left + b.width / 2, b.top + b.height / 2] : null
  })
  const pressView = async () => { if (opts.hasTouch && viewAt) await page.touchscreen.tap(viewAt[0], viewAt[1]); else await page.keyboard.press('KeyV'); await page.waitForTimeout(3300) }
  // A thumb's slow turn: about 1.5 degrees of look a frame on a phone, the same share of a desktop's width.
  const px = Math.round(opts.viewport.width / 240)

  for (const view of ['seat', 'behind']) {
    if (view === 'behind') { await pressView(); check(name, 'VIEW: the Sailfin from behind', (await read()).outside === true) }
    check(name, `${view}: level`, Math.abs(await pitchTo(0)) < 3)
    await shot(`d1-${view}-level`)
    const lean = (await sideways(`d6-${view}-level-turn`, px, 1000)).most
    check(name, `${view}: level, a turn leans the ship into it, as ever`, lean > 2, `lean ${r1(lean)}`)
    await page.waitForTimeout(1200)
    const down = await pitchTo(-90)
    await page.waitForTimeout(800)
    await shot(`d2-${view}-down`)
    check(name, `${view}: looked straight down`, down < -88, `pitch ${down}`)
    const held = await still(800)
    check(name, `${view}: straight down and held still, level`, held < 1, `roll ${r1(held)}`)
    const turn = await sideways(`d3-${view}-down-turn`, px, 1000)
    check(name, `${view}: straight down, a turn of the look rolls the ship a tenth as far as a level turn leans it, or less`, turn.most <= Math.max(1, lean * 0.1), `most ${r1(turn.most)}, level lean ${r1(lean)}`)
    await page.waitForTimeout(1200)
    await shot(`d4-${view}-down-after`)
    const after = await still(600)
    check(name, `${view}: straight down, the drag let go: level`, after < 1, `roll ${r1(after)}`)
    const up = await pitchTo(90)
    const upTurn = await sideways(`d5-${view}-up-turn`, px, 750)
    check(name, `${view}: straight up, a turn of the look rolls the ship a tenth as far as a level turn leans it, or less`, up > 88 && upTurn.most <= Math.max(1, lean * 0.1), `most ${r1(upTurn.most)} pitch ${up}`)
    await page.waitForTimeout(1200)
  }
  await ship('setThrottle', 0)
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
