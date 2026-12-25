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
 * The check: diving or climbing straight, the ship rolls on screen no more than a level turn leans it, and comes back
 * level once the drag stops.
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
  // How the ship sits on screen now.
  const read = () => page.evaluate(async () => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const fv = (await import('/src/store/followView.ts')).useFollowView.getState()
    const cam = window.__camera
    const e = cam.matrixWorld.elements
    const cr = [e[0], e[1], e[2]], cu = [e[4], e[5], e[6]], cb = [e[8], e[9], e[10]]
    const pitch = Math.asin(Math.max(-1, Math.min(1, -cb[1]))) * 180 / Math.PI
    let roll = null
    window.__scene?.traverse((o) => {
      if (o.name !== 'ship-outside' || !o.visible) return
      o.updateWorldMatrix(true, false)
      const m = o.matrixWorld.elements
      const u = [m[4], m[5], m[6]]
      const x = u[0] * cr[0] + u[1] * cr[1] + u[2] * cr[2], y = u[0] * cu[0] + u[1] * cu[1] + u[2] * cu[2]
      roll = Math.atan2(x, y) * 180 / Math.PI
    })
    // From the seat the cockpit leans by the turn rate (lib/ships/sailfin/sailfinCockpit.ts): 0.07 radians for each radian a second, at most 0.16.
    const seatRoll = Math.max(-0.16, Math.min(0.16, -f.yawRate * 0.07)) * 180 / Math.PI
    return { outside: fv.outside, pitch: Math.round(pitch * 10) / 10, yawRate: Math.round(f.yawRate * 100) / 100, roll: roll === null ? null : Math.round(roll * 10) / 10, seatRoll: Math.round(seatRoll * 10) / 10 }
  })
  const shot = async (id) => { const d = await read(); await page.screenshot({ path: `${OUT}/${id}-${name}.png`, timeout: 90000 }); console.log(`[${name}] ${id}: ${JSON.stringify(d)}`); return d }
  const rollOf = (d) => (d.outside ? Math.abs(d.roll ?? 0) : Math.abs(d.seatRoll))
  // A slow drag sideways, as a thumb wobbles or a turn is begun: `px` CSS pixels a step, every 50 ms, for `ms`; frames every 250 ms.
  const sideways = async (id, px, ms) => {
    const out = []
    for (let t = 0; t < ms; t += 50) {
      await look(px, 0)
      await page.waitForTimeout(50)
      if (t % 250 === 200) out.push(await shot(`${id}-${String(out.length + 1).padStart(2, '0')}`))
    }
    return out
  }
  // The look pitched as far as a drag goes: straight down (way 1) or up (way -1). Which sign of drag is down is measured.
  const pitchTo = async (way) => {
    for (let i = 0; i < 12; i++) { await look(0, 160 * way * downSign); await page.waitForTimeout(120) }
    await page.waitForTimeout(800)
  }
  await page.waitForTimeout(1500)
  const p0 = (await read()).pitch
  await look(0, 80); await page.waitForTimeout(800)
  const p1 = (await read()).pitch
  const downSign = p1 < p0 ? 1 : -1
  await look(0, -80); await page.waitForTimeout(800)
  await ship('setThrottle', 2); await page.waitForTimeout(2500)

  const viewAt = await page.evaluate(() => {
    const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit')
    const b = e?.getBoundingClientRect()
    return b ? [b.left + b.width / 2, b.top + b.height / 2] : null
  })
  const pressView = async () => { if (opts.hasTouch && viewAt) await page.touchscreen.tap(viewAt[0], viewAt[1]); else await page.keyboard.press('KeyV'); await page.waitForTimeout(3300) }

  for (const view of ['seat', 'behind']) {
    if (view === 'behind') { await pressView(); check(name, 'VIEW: the Sailfin from behind', (await read()).outside === true) }
    // Level, first: the lean into a turn, as it is.
    const lv = await shot(`d1-${view}-level`)
    const levelTurn = await sideways(`d6-${view}-level-turn`, 6, 1000)
    const leanMost = Math.max(...levelTurn.map(rollOf))
    await page.waitForTimeout(1500)
    await pitchTo(1)
    const down = await shot(`d2-${view}-down`)
    check(name, `${view}: looked straight down`, down.pitch < -85, JSON.stringify(down))
    check(name, `${view}: straight down and held still, level`, rollOf(down) < 1, JSON.stringify(down))
    const turn = await sideways(`d3-${view}-down-turn`, 6, 1000)
    const most = Math.max(...turn.map(rollOf))
    check(name, `${view}: straight down, a drag sideways rolls the ship no more than a level turn leans it`, most <= Math.max(2, leanMost * 0.25), `most ${most} level lean ${leanMost}`)
    await page.waitForTimeout(1200)
    const after = await shot(`d4-${view}-down-after`)
    check(name, `${view}: straight down, the drag let go: level again`, rollOf(after) < 1, JSON.stringify(after))
    await pitchTo(-1)
    const up = await sideways(`d5-${view}-up-turn`, 6, 750)
    const upMost = Math.max(...up.map(rollOf))
    check(name, `${view}: straight up, a drag sideways rolls the ship no more than a level turn leans it`, upMost <= Math.max(2, leanMost * 0.25) && up[0].pitch > 85, `most ${upMost} pitch ${up[0].pitch}`)
    await pitchTo(1); await pitchTo(-1)
    // Back to level for the next view.
    for (let i = 0; i < 6; i++) { await look(0, 160 * downSign); await page.waitForTimeout(100) }
    for (let k = 0; k < 40; k++) { const p = (await read()).pitch; if (Math.abs(p) < 4) break; await look(0, (p > 0 ? 1 : -1) * downSign * Math.min(60, Math.abs(p) * 3)); await page.waitForTimeout(150) }
    check(name, `${view}: level again (pitch ${lv.pitch} at first)`, Math.abs((await read()).pitch) < 6)
  }
  await ship('setThrottle', 0)
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
