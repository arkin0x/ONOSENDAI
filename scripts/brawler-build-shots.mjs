/**
 * brawler-build-shots.mjs: the Brawler at 390x844 with a finger and 1440x900 with a mouse, on a device with nothing set
 * up but `?ship=1&swarm=1&salvage=2` (every ship, a swarm pod and its Salvage II, all preview grants):
 *   r2-seat           in its seat with WEAPON opened: the dash display, the launchers' Salvage rings turning
 *   r2-throttle       the orange analog throttle, its lever half up the band
 *   r2-reticle-spinup FIRE held a second: the reticle closing in, its arc filling
 *   r2-reticle        r2-gatling   FIRE up to speed on the preview's aiming wall: tracers, flashes, the range
 *   r2-launch         LAUNCH held: the swarm pod's missiles leaving the launchers
 *   r2-outside        VIEW: from behind, the rings round the launcher mouths
 * It checks what it sees (which ship, its top speed, WEAPON with FIRE and LAUNCH, no UTILITY or SURVEY, 9,999 rounds,
 * rounds spent and tracers flying, a launch and never a smash).
 * With `icon` it first draws the hotbar picture (scripts/brawler-icon.entry.ts) into src/lib/ships/brawler/brawler.png
 * and the two engine previews (brawler-engine-idle.wav, brawler-engine-thrust.wav) into the out dir.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-build-shots.mjs [http://localhost:5311/] [out dir] [icon]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-shots'
const ICON = process.argv[4] === 'icon'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

if (ICON) {
  const PREAMBLE = '<script type="module">import R from "/@react-refresh"; R.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script>'
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.error('icon pageerror', e.message) })
  await page.route(`${URL}__brawler-icon?*`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>${PREAMBLE}<script type="module" src="/scripts/brawler-icon.entry.ts"></script></body></html>` }))
  await page.goto(`${URL}__brawler-icon?x=1`)
  await page.waitForFunction(() => typeof window.__thrust === 'string' || window.__err, null, { timeout: 150_000 })
  const err = await page.evaluate(() => window.__err)
  if (err) { bad++; console.log('icon error', err) } else {
    const got = await page.evaluate(() => ({ icon: window.__icon, idle: window.__idle, thrust: window.__thrust }))
    writeFileSync('src/lib/ships/brawler/brawler.png', Buffer.from(got.icon.slice(got.icon.indexOf(',') + 1), 'base64'))
    writeFileSync(`${OUT}/brawler-engine-idle.wav`, Buffer.from(got.idle, 'base64'))
    writeFileSync(`${OUT}/brawler-engine-thrust.wav`, Buffer.from(got.thrust, 'base64'))
    console.log('wrote the icon and both engine previews')
  }
  await ctx.close()
}

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
// SHOT_SCREEN=390x844 (or 1440x900) takes one screen only: each in its own short browser session.
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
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
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1&salvage=2`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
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

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
    if (i < 0) return 'not on the bar'
    const img = document.querySelectorAll('.terrain-slot--ship img')
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 7000))
    return `${(await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'} pictures:${[...img].map((x) => x.naturalWidth).join(',')}`
  })
  check(name, 'seated in the Brawler', sat.startsWith('brawler'), sat)
  // WEAPON opens with a tap, or a click (it stays with a mouse, its holds carrying their keys).
  const weapon = page.locator('.terrain-tools--weapon .terrain-act--weapon')
  if (opts.hasTouch) await weapon.tap(); else await weapon.click()
  await page.waitForTimeout(2500)
  const seat = await page.evaluate(async () => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const tools = document.querySelector('.terrain-tools--weapon')
    const words = [...(tools?.querySelectorAll('button') ?? [])].filter((b) => b.getClientRects().length).map((b) => (b.textContent ?? '').trim())
    const launch = tools?.querySelector('.terrain-act--launch')
    const shown = [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => (b.textContent ?? '').trim())
    const pod = (await import('/src/store/useSeatWeapon.ts')).seatPod
    const rings = []
    window.__scene?.traverse((o) => { if (/^brawler-ring/.test(o.name)) rings.push(`${o.name}:${o.visible ? 1 : 0}`) })
    return { pod: { ...pod }, rings, kind: f.kind, top: f.top, words, launchOff: launch?.getAttribute('aria-disabled') ?? null, stray: shown.filter((w) => /UTILITY|SURVEY|GATHER/.test(w)) }
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(800)
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/r2-${what}-${name}.png`, timeout: 90000 }) }
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await shot('seat')
  console.log(`[${name}] seat: ${JSON.stringify(seat)}`)
  check(name, 'its own speeds: the afterburner 24', seat.kind === 'brawler' && seat.top === 24, JSON.stringify(seat))
  check(name, 'WEAPON opens FIRE and LAUNCH, LAUNCH ready with the pod', seat.words.some((w) => w.startsWith('WEAPON')) && seat.words.some((w) => w.startsWith('FIRE')) && seat.words.some((w) => w.startsWith('LAUNCH')) && seat.launchOff === null, JSON.stringify(seat.words))
  check(name, 'no UTILITY, SURVEY or GATHER button shows in the seat', seat.stray.length === 0, JSON.stringify(seat.stray))
  check(name, '9,999 rounds with the ship', seat.pod.rounds === 9999, JSON.stringify(seat.pod))

  // The orange throttle, the lever half up its band.
  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).setEase(0.55) })
  await page.waitForTimeout(250)
  const lever = await page.evaluate(async () => ({ ease: (await import('/src/store/useShip.ts')).useShip.getState().ease, orange: !!document.querySelector('.ship-throttle.is-analog.is-orange') }))
  await shot('throttle')
  check(name, 'the throttle is the orange analog one, its lever in the band', lever.ease > 0 && (lever.orange || !opts.hasTouch), JSON.stringify(lever))
  await page.evaluate(async () => { (await import('/src/store/useShip.ts')).setThrottle(0) })

  // A wall of blocks ahead to shoot at (the preview's aiming wall, never published).
  const wall = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor
    await new Promise((r) => setTimeout(r, 300))
    // The chunk ahead surveyed first (the wall goes only where you have surveyed), as a player would.
    const s = t.terrainSession, e = c.eye, l = c.look
    if (s && e && l) {
      const fl = Math.hypot(l[0], l[2]) || 1
      const at = s.world.locate(Math.round(e[0] + (l[0] / fl) * 16), Math.round(e[1]), Math.round(e[2] + (l[2] / fl) * 16))
      if (at.slot && !at.slot.surveyed) { await t.useTerrain.getState().survey(at.slot.key); await new Promise((r) => setTimeout(r, 2500)) }
    }
    const n = t.useTerrain.getState().testWall(16)
    return { n, eye: !!c.eye, look: !!c.look }
  })
  console.log(`[${name}] wall: ${JSON.stringify(wall)}`)
  await page.waitForTimeout(1500)

  // FIRE: the reticle in the spin-up, then the gatling firing, tracers and flashes.
  if (opts.hasTouch) await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).holdFire() })
  else await page.keyboard.down('KeyR').catch(() => undefined)
  await page.evaluate(async () => { const w = await import('/src/store/useSeatWeapon.ts'); if (w.useSeatGun.getState().since === null) w.holdFire() })
  // Pictures take seconds here, so each waits on the gun itself: half spun up, then its first rounds striking.
  const until = (what) => page.evaluate(async (what) => {
    const w = await import('/src/lib/ships/seatWeapon.ts'), t0 = performance.now()
    while (performance.now() - t0 < 8000) {
      if (what === 'half' ? w.seatGun.speed >= 0.5 : w.gunFx.aim.hitAt > t0 && w.gunFx.aim.distance !== null) return true
      await new Promise((r) => setTimeout(r, 16))
    }
    return false
  }, what)
  await until('half')
  await shot('reticle-spinup')
  const struck = await until('hit')
  await shot('reticle')
  console.log(`[${name}] first rounds striking: ${struck}`)
  const gun = await page.evaluate(async () => {
    const w = await import('/src/lib/ships/seatWeapon.ts'), t = (await import('/src/store/useTerrain.ts')).useTerrain
    const c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor, ts = (await import('/src/store/useTerrain.ts')).terrainSession
    const rc = await import('/src/lib/terrain/raycast.ts')
    const probe = c.eye && c.look && ts ? rc.raycast([...c.eye], [...c.look], 64, rc.aimTest((i, j, k) => ts.world.blockCs(i, j, k))) : 'no eye'
    const hits = w.gunFx.tracers.filter((x) => x.hit).length
    return { probe: probe && typeof probe === 'object' ? probe.distance : probe, eye: c.eye && [...c.eye].map(Math.round), look: c.look && [...c.look].map((v) => Math.round(v * 100) / 100), hits, hitAt: w.gunFx.aim.hitAt, speed: Math.round(w.seatGun.speed * 100) / 100, aim: w.gunFx.aim.distance, resists: w.gunFx.aim.resists, rounds: (await import('/src/lib/terrain/terrainDb.ts')).roundsHeld(t.getState().inventory), tracers: w.gunFx.tracers.filter((x) => x.at > performance.now() - 300).length }
  })
  await shot('gatling')
  console.log(`[${name}] gatling: ${JSON.stringify(gun)}`)
  check(name, 'FIRE fires after the spin-up: rounds leave, tracers fly, blocks struck', gun.speed === 1 && gun.rounds < 9999 && gun.tracers > 0 && gun.hitAt > 0, JSON.stringify(gun))
  await page.keyboard.up('KeyR').catch(() => undefined)
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire() })
  await page.waitForTimeout(2500)

  // LAUNCH held: the swarm pod's missiles leave the launchers.
  const launchBtn = page.locator('.terrain-tools--weapon .terrain-act--launch')
  const lb = await launchBtn.boundingBox().catch(() => null)
  if (lb && !opts.hasTouch) { await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2); await page.mouse.down() }
  else await page.evaluate(async () => { (await import('/src/lib/blueprint/smashRun.ts')).holdSmash() })
  await page.waitForTimeout(3700)
  const launch = await page.evaluate(async () => {
    const sw = (await import('/src/store/useSwarm.ts')).useSwarm.getState(), sm = (await import('/src/terrain/smashHold.ts')).useSmashHold.getState()
    const ring = [...document.querySelectorAll('.hold-ring, [class*="hold-ring"]')].map((e) => (e.textContent ?? '').trim()).join('|')
    return { phase: sw.phase, launched: sw.launched, ring, smash: sm.since !== null }
  })
  await shot('launch')
  console.log(`[${name}] launch: ${JSON.stringify(launch)}`)
  check(name, 'LAUNCH held fires the swarm pod from the seat, never a smash', launch.launched > 0 && !/SMASH/.test(launch.ring), JSON.stringify(launch))
  if (lb && !opts.hasTouch) await page.mouse.up()
  await page.evaluate(async () => { (await import('/src/store/useSwarm.ts')).releaseLaunch() })
  await page.waitForTimeout(2500)
  await dismiss()

  // VIEW: the Brawler from outside, the Salvage rings round its launcher mouths.
  const viewAt = await page.evaluate(() => {
    const e = document.querySelector('.terraindock__btn--view') ?? document.querySelector('.touchops--viewdock .touchops__recall') ?? document.querySelector('.touchops--viewdock .touchops__commit')
    const b = e?.getBoundingClientRect()
    return b ? [b.left + b.width / 2, b.top + b.height / 2] : null
  })
  if (opts.hasTouch && viewAt) await page.touchscreen.tap(viewAt[0], viewAt[1]); else await page.keyboard.press('KeyV')
  await page.waitForTimeout(2500)
  const outsideSoon = () => page.evaluate(async () => {
    const fv = (await import('/src/store/followView.ts')).useFollowView, t0 = performance.now()
    while (performance.now() - t0 < 6000) { if (fv.getState().outside) return true; await new Promise((r) => setTimeout(r, 100)) }
    return false
  })
  if (!(await outsideSoon())) { await page.keyboard.press('KeyV'); await outsideSoon() }
  const out = await page.evaluate(async () => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const fv = (await import('/src/store/followView.ts')).useFollowView.getState()
    return { kind: f.kind, outside: fv.outside }
  })
  await shot('outside')
  check(name, 'VIEW shows the Brawler from outside', out.outside === true && out.kind === 'brawler', JSON.stringify(out))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
