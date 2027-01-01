/**
 * hornet-slice2-shots.mjs: the Cyber Hornet, slice 2, at 390x844 with a finger and 1440x900 with a mouse, on a device
 * with nothing set up but `?ship=1&swarm=1` (every ship and the preview's grants only). ONLY=<group,...> picks groups:
 *   view   the rider's view (owner, 2026-12-30: "the horizon is obscured by the bike's front"): from the saddle at rest
 *          and at 128, and the chase camera at rest, at 128 and leaned; where the horizon lands is reported
 *   wrap   over the edge of a block of Gridstone at 40 g/s and up and round a round shard, a frame sequence
 *   keys   the Hornet's own key strip (1440 only)
 * It checks what it sees. In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/hornet-slice2-shots.mjs [http://localhost:5311/] [out dir]
 *   SHOT_SCREEN=390x844 (or 1440x900): one screen only.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-shots2'
const ONLY = (process.env.ONLY ?? 'view,wrap,keys').split(',')
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
let outsOf = async () => ''
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`); if (!ok) outsOf().then((o) => { if (o) console.log(`   out of the seat: ${o}`) }).catch(() => {}) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  // For measuring only (SHOT_SCREEN=360x640): small, so the software renderer keeps up and the ride runs near real time.
  { name: '360x640', viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, only: true },
  // The key strip beside the hotbar on a narrower desktop (SHOT_SCREEN=1280x800).
  { name: '1280x800', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1, only: true },
]
for (const screen of SCREENS.filter((x) => (!process.env.SHOT_SCREEN && !x.only) || x.name === process.env.SHOT_SCREEN)) {
  const { name, only: _only, ...opts } = screen
  const tag = ''
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  outsOf = () => page.evaluate(() => (window.__outs ?? []).join(' || '))
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|hornet/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1`)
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
  // ONLY=road: a straight road of Gridstone 12 wide and 2 thick, 6000 long ahead (-z), in chunks surveyed all the way, so
  // the field builds them as you come (each chunk's blocks laid in as it is built: world.setBlocks), and nothing else.
  const roadSetup = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), coords = await import('/src/lib/terrain/coords.ts'), wl = await import('/src/lib/walkLook.ts')
    const s = t.terrainSession, w = s.world
    const at = t.offsetOf(s, t.headNow()).map(Number)
    const W = Number(window.__roadWidth ?? 6)
    const X0 = at[0] - W, X1 = at[0] + W - 1, Y0 = at[1] - 2, Y1 = at[1] - 1, Z0 = at[2] - 6000, Z1 = at[2] + 12
    const fill = (key, gen, own) => {
      const sl = w.slotByKey(key)
      if (!sl) return
      const bx = 32 * sl.off[0], by = 32 * sl.off[1], bz = 32 * sl.off[2]
      for (let x = Math.max(X0, bx); x <= Math.min(X1, bx + 31); x++) for (let y = Math.max(Y0, by); y <= Math.min(Y1, by + 31); y++) for (let z = Math.max(Z0, bz); z <= Math.min(Z1, bz + 31); z++) {
        const i = (x - bx) + 32 * (z - bz) + 1024 * (y - by)
        gen[i] = 1; own[i] = 1
      }
    }
    const orig = w.setBlocks.bind(w)
    // Each chunk built: how far ahead of you it was then (gibsons from its near side, riding -z).
    window.__built = []
    w.setBlocks = (key, gen, own) => {
      fill(key, gen, own); orig(key, gen, own)
      const sl = w.slotByKey(key)
      if (sl) window.__built.push({ ahead: t.offsetOf(s, t.headNow())[2] - (32 * sl.off[2] + 32), at: performance.now() })
    }
    for (const slot of w.slots) { const b = new Uint8Array(32768), g = b.slice(); fill(slot.key, g, b); orig(slot.key, g, b); slot.surveyed = true; slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
    for (let cz = Math.floor(Z0 / 32); cz <= Math.floor(Z1 / 32); cz++) for (let cx = Math.floor(X0 / 32); cx <= Math.floor(X1 / 32); cx++) for (let cy = Math.floor(Y0 / 32); cy <= Math.floor(Y1 / 32); cy++) {
      s.surveyedKeys.add(coords.chunkKey({ x: w.origin.x + BigInt(32 * cx), y: w.origin.y + BigInt(32 * cy), z: w.origin.z + BigInt(32 * cz), plane: s.plane }))
    }
    s.version++; t.useTerrain.setState({})
    wl.faceWalkToward({ x: 0, y: 0, z: -1 })
    window.__road = { at, Y0, Y1 }
    void t.syncTerrain()
  })
  // The view pictures ride a wide road too, so the ground is there at 128 and leaned (the coordinator, 2026-12-30).
  const onRoad = ONLY.includes('road') || ONLY.includes('view')
  if (onRoad) {
    // This shared machine measures a low hop ceiling, so WALK holds the bike at the first grid line over it (about 80
    // gibsons on): HOP_H (12, WALK's own top) lets it sign the hops a faster machine does (a picture harness only).
    await page.evaluate(async ([w, h]) => {
      window.__roadWidth = w
      if (h > 0) (await import('/src/lib/calibration.ts')).useCalibration.setState({ hopHeight: h })
    }, [ONLY.includes('view') ? 64 : 6, Number(process.env.HOP_H ?? (ONLY.includes('view') ? 12 : 0))])
    await roadSetup()
  }
  else await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), wl = await import('/src/lib/walkLook.ts')
    const s = t.terrainSession, w = s.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
    const at = t.offsetOf(s, t.headNow()).map(Number)
    const lay = () => {
      let n = 0
      for (let x = -12; x <= 11; x++) for (let z = -40; z <= 11; z++) for (let y = -24; y <= -1; y++) {
        const X = at[0] + x, Y = at[1] + y, Z = at[2] + z
        if (w.blockCs(X, Y, Z) !== 1 && w.setCs(X, Y, Z, 1)) n++
      }
      if (n) { s.version++; t.useTerrain.setState({}) }
    }
    lay()
    window.__roadTimer = setInterval(lay, 250)
    wl.faceWalkToward({ x: 0, y: 0, z: -1 })
    window.__road = { wall: null }
  })
  await page.waitForTimeout(3000)
  // Standing on it, as a player who rides one is.
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
  await page.waitForTimeout(2500)

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(HORNET.itemId)
    if (i < 0) return 'not on the bar'
    t.getState().selectSlot(i)
    await new Promise((r) => setTimeout(r, 800))
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 1500))
    const sh = await import('/src/store/useShip.ts')
    if (!sh.useShip.getState().seated) sh.enterShip(HORNET)
    await new Promise((r) => setTimeout(r, 3500))
    return `${sh.useShip.getState().seated?.id ?? 'not seated'} gravity:${(await import('/src/store/useWalk.ts')).useWalk.getState().gravity}`
  })
  check(name, 'seated in the Hornet, gravity held on', sat.startsWith('hornet') && sat.includes('gravity:true'), sat)
  // Out of the seat: who took it out (the stack of the store's change), said with any check that fails after.
  await page.evaluate(async () => {
    const sh = await import('/src/store/useShip.ts'), w = await import('/src/store/useWalk.ts')
    window.__outs = []
    sh.useShip.subscribe((s, p) => { if (p.seated && !s.seated) window.__outs.push(new Error('out').stack.split('\n').slice(2, 9).map((l) => l.trim().replace(/https?:\/\/[^/]+/, '')).join(' < ')) })
    const t = await import('/src/store/useTerrain.ts'), walls = await import('/src/lib/terrain/walls.ts'), ga = (await import('/src/store/groundAhead.ts')).groundAheadState
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight, fl = await import('/src/store/walkFluid.ts')
    // Where it was and what was under it and ahead when gravity went off: the chunks down the road from the head.
    const where = () => {
      const s = t.terrainSession, wd = s.world, at = t.offsetOf(s, t.headNow()), c = (window.useCyberspaceRef?.getState?.().cursor) ?? null
      const cx = Math.floor(at[0] / 32), cy = Math.floor(at[1] / 32), cz = Math.floor(at[2] / 32)
      const sl = (x, y, z) => { const q = wd.slotAt(x, y, z); return q ? `${q.blocks ? 'B' : '-'}${walls.wallsHeld(q) ? 'W' : '-'}${s.surveyedKeys.has(q.key) ? 'S' : '-'}` : 'none' }
      const row = []
      for (let k = 1; k >= -4; k--) row.push(`${cz + k}:${sl(cx, cy, cz + k)}/${sl(cx, cy - 1, cz + k)}`)
      return `head ${at.map((v) => Math.round(v)).join(',')} speed ${Math.round(f.speed)} v ${JSON.stringify(fl.fluidState().v)} ahead clear ${ga.clear} most ${ga.most} given ${ga.givenUp} chunks(here/below) ${row.join(' ')}`
    }
    w.useWalk.subscribe((s, p) => { if (p.gravity && !s.gravity) window.__outs.push('gravity off: ' + where() + ' :: ' + new Error('g').stack.split('\n').slice(2, 7).map((l) => l.trim().replace(/https?:\/\/[^/]+/, '')).join(' < ')) })
  })
  await dismiss()

  const accel = (on) => page.evaluate(async (on) => { (await import('/src/store/useShip.ts')).holdAccel(on) }, on)
  const until = (test, ms = 15000) => page.evaluate(async ([test, ms]) => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight, t0 = performance.now()
    const ok = new Function('f', `return ${test}`)
    while (performance.now() - t0 < ms) { if (ok(f)) return true; await new Promise((r) => setTimeout(r, 30)) }
    return false
  }, [test, ms])
  const flight = () => page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight; return { speed: Math.round(f.speed), fans: Math.round((f.fans ?? 0) * 100) / 100, lean: Math.round((f.lean ?? 0) * 100) / 100, pitch: Math.round(((f.pitch ?? 0) * 180) / Math.PI) } })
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
  // Where the level horizon lands on the screen, as a share from the top, from the look's own pitch.
  const pitchShare = async () => {
    const p = await page.evaluate(async () => {
      const f = (await import('/src/lib/ships/flight.ts')).shipFlight
      return f.pitch ?? 0
    })
    const vfov = name === '390x844' ? 2 * Math.atan(Math.tan((55 * Math.PI) / 360) / (390 / 844)) : (55 * Math.PI) / 180
    return Math.round((0.5 - Math.tan(-p) / Math.tan(vfov / 2) / 2) * 100) / 100
  }

  if (ONLY.includes('probe')) {
    page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 400)))
    page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)) })
    const log = await page.evaluate(async () => {
      const sh = await import('/src/store/useShip.ts'), f = (await import('/src/lib/ships/flight.ts')).shipFlight
      const w = await import('/src/store/useWalk.ts'), gg = await import('/src/store/groundGrip.ts'), d = (await import('/src/lib/ships/drive.ts')).shipDrive
      const fl = await import('/src/store/walkFluid.ts')
      const out = []
      try { gg.groundGripFrame() ; out.push('grip ok') } catch (e) { out.push('grip threw ' + String(e?.stack ?? e).slice(0, 600)) }
      try { sh.tickShip(); out.push('tick ok') } catch (e) { out.push('tick threw ' + String(e?.stack ?? e).slice(0, 600)) }
      const wio = await import('/src/store/walkInput.ts').catch(() => null)
      out.push('inputOpen ' + (wio?.walkInputOpen ? wio.walkInputOpen() : '?'))
      sh.holdAccel(true)
      const t0 = performance.now()
      while (performance.now() - t0 < 8000) {
        await new Promise((r) => setTimeout(r, 300))
        const st = fl.fluidState?.()
        const ga = (await import('/src/store/groundAhead.ts')).groundAheadState
        out.push(`${Math.round(performance.now() - t0)} ahead${d.ahead} clear${ga.clear} since${ga.since} given${ga.givenUp} cruise${d.cruise} asking${d.asking} fasked${Math.round(f.asked)} facing${(await import('/src/lib/walkEye.ts')).walkFacing.valid ? 1 : 0} wish${JSON.stringify(fl.fluidWish)} fluidOn${(await import('/src/store/fluidSwitch.ts')).fluidOn()} v${Math.round(f.speed)} acc${sh.useShipAccel.getState().on ? 1 : 0} cap${Math.round(d.cap ?? -1)} step${sh.useShip.getState().step} g${w.useWalk.getState().gravity ? 1 : 0} fall${w.fallState() ? 1 : 0} down${JSON.stringify(w.walkDown())} over${gg.groundWraps.over} up${gg.groundWraps.up} fluid${st ? JSON.stringify({ v: st.v ?? st.speed, held: st.held }) : '-'}`)
      }
      sh.holdAccel(false)
      return out
    })
    console.log(log.join('\n'))
  }

  if (ONLY.includes('road')) {
    // A phone-class budget: the CPU slowed CPU times (CDP), as a mid phone is to this machine.
    const cdp = await ctx.newCDPSession(page)
    const rate = Number(process.env.CPU ?? 4)
    if (rate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate })
    await page.evaluate(() => { window.__frames = 0; const f = () => { window.__frames++; requestAnimationFrame(f) }; requestAnimationFrame(f) })
    if (process.env.ROAD_VIEW !== 'saddle') await view(true)
    await accel(true)
    const t0 = Date.now()
    const samples = []
    let shotAt = 0, n = 0
    while (Date.now() - t0 < Number(process.env.ROAD_S ?? 60) * 1000) {
      await page.waitForTimeout(1000)
      const st = await page.evaluate(async () => {
        const t = await import('/src/store/useTerrain.ts'), walls = await import('/src/lib/terrain/walls.ts')
        const f = (await import('/src/lib/ships/flight.ts')).shipFlight, ga = (await import('/src/store/groundAhead.ts')).groundAheadState
        const s = t.terrainSession, w = s.world, r = window.__road
        const at = t.offsetOf(s, t.headNow())
        const cx = Math.floor(at[0] / 32), cy = Math.floor(r.Y1 / 32)
        let cz = Math.floor(at[2] / 32)
        while (cz > Math.floor(at[2] / 32) - 400) { const sl = w.slotAt(cx, cy, cz); if (!sl?.blocks || !walls.wallsHeld(sl)) break; cz-- }
        const frames = window.__frames; window.__frames = 0
        // The governor's own cost, a frame's worth: what groundPending costs at 128.
        const g0 = performance.now()
        let pend = null
        for (let i = 0; i < 20; i++) pend = t.groundPending([0, 0, -1], [0, -1, 0], 168)
        const pendMs = (performance.now() - g0) / 20
        const next = w.slotAt(cx, cy, cz)
        const why = next ? (next.blocks ? 'walls' : 'building') : 'unasked'
        return { z: -(at[2] - r.at[2]), v: Math.round(f.speed), loaded: at[2] - 32 * (cz + 1), most: ga.most === Infinity ? null : Math.round(ga.most), clear: ga.clear, frames, pendMs, pend, why, building: s.building.size, seated: !!(await import('/src/store/useShip.ts')).useShip.getState().seated, gravity: (await import('/src/store/useWalk.ts')).useWalk.getState().gravity, built: window.__built.length }
      })
      samples.push(st)
      console.log(`[road] t${Math.round((Date.now() - t0) / 1000)}s z${st.z} v${st.v} loaded-ahead${st.loaded} most${st.most} clear${st.clear} fps${st.frames} pending${st.pend}@${st.pendMs.toFixed(3)}ms next:${st.why} building${st.building} built${st.built}${st.seated ? '' : ' OUT'}${st.gravity ? '' : ' GRAVITY-OFF'}`)
      if (st.v >= 120 && Date.now() - shotAt > 15000 && n < 3) { shotAt = Date.now(); await shot(`road-${process.env.ROAD_VIEW === 'saddle' ? 'saddle' : 'chase'}-128-${++n}`) }
      if (!st.seated || !st.gravity) break
    }
    await accel(false)
    const fast = samples.filter((x) => x.v >= 120)
    const built = await page.evaluate(() => window.__built.filter((b) => b.ahead > -64).map((b) => b.ahead))
    const sorted = [...built].sort((a, b) => a - b)
    console.log(`[road] at 120+: ${fast.length} samples, loaded ahead min ${Math.min(...fast.map((x) => x.loaded))} median ${fast.map((x) => x.loaded).sort((a, b) => a - b)[Math.floor(fast.length / 2)]} gibsons; fps median ${samples.map((x) => x.frames).sort((a, b) => a - b)[Math.floor(samples.length / 2)]}; chunks built ${built.length}, ahead when built min ${sorted[0]} p10 ${sorted[Math.floor(sorted.length / 10)]} median ${sorted[Math.floor(sorted.length / 2)]}; governor ${Math.max(...samples.map((x) => x.pendMs)).toFixed(3)} ms a frame at most; held below 120 in ${samples.filter((x) => x.most !== null && x.most < 120).length} samples`)
    check(name, 'a long ride at full speed: never thrown, never out of the seat', samples.every((x) => x.seated && x.gravity) && fast.length > 0, `${samples.length} samples, furthest ${Math.max(...samples.map((x) => x.z))}`)
  }

  // How far ahead (riding -z) the road under you is built with its walls made, in gibsons; waits up to `ms` for `want`.
  const groundIn = (want, ms) => page.evaluate(async ([want, ms]) => {
    const t = await import('/src/store/useTerrain.ts'), walls = await import('/src/lib/terrain/walls.ts')
    const s = t.terrainSession, w = s.world, r = window.__road, t0 = performance.now()
    let got = 0
    while (performance.now() - t0 < ms) {
      const at = t.offsetOf(s, t.headNow())
      const cx = Math.floor(at[0] / 32), cy = Math.floor(r.Y1 / 32)
      let cz = Math.floor(at[2] / 32)
      while (cz > Math.floor(at[2] / 32) - 40) { const sl = w.slotAt(cx, cy, cz); if (!sl?.blocks || !walls.wallsHeld(sl)) break; cz-- }
      got = at[2] - 32 * (cz + 1)
      if (got >= want) break
      await new Promise((res) => setTimeout(res, 200))
    }
    return got
  }, [want, ms])
  if (ONLY.includes('view')) {
    // From behind at rest first, on the road where it starts (after a ride at 128 it may have left the road's side).
    await view(true)
    await page.waitForTimeout(1500)
    await shot('view-chase-rest')
    // The way back into the seat, timed: the longest frame in the 3 s after it, against the frames before it (owner,
    // 2026-12-30: "a hard screen freeze when going from 3rd person to 1st person").
    const switchTimes = async (out) => {
      await page.evaluate(() => { window.__ft = []; let last = performance.now(); const f = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 400) requestAnimationFrame(f) }; requestAnimationFrame(f) })
      await page.waitForTimeout(2500)
      const before = await page.evaluate(() => window.__ft.splice(0))
      // What the switch had to make: shader programs compiled and geometries built (renderer.info), which on this
      // machine's software GPU stand for the freeze better than its frame times.
      const made = () => page.evaluate(() => ({ p: window.__gl?.info.programs?.length ?? -1, g: window.__gl?.info.memory.geometries ?? -1 }))
      const m0 = await made()
      await page.keyboard.press('KeyV')
      await page.waitForTimeout(3000)
      const m1 = await made()
      const after = await page.evaluate(() => window.__ft.splice(0))
      const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0
      return `${out ? 'to chase' : 'to saddle'}: ${m1.p - m0.p} programs compiled, ${m1.g - m0.g} geometries made; longest frame ${Math.round(Math.max(...after))} ms after the switch (median frame before ${Math.round(med(before))} ms, longest before ${Math.round(Math.max(...before))} ms)`
    }
    for (let k = 0; k < 2; k++) {
      console.log(`[${name}] switch ${k + 1} ${await switchTimes(false)}`)
      console.log(`[${name}] switch ${k + 1} ${await switchTimes(true)}`)
    }
    await view(false)
    const share = await pitchShare()
    await shot('view-saddle-rest')
    check(name, 'from the saddle at rest the horizon sits about a third down', Math.abs(share - 1 / 3) < 0.06, `horizon at ${share} of the screen from the top, ${JSON.stringify(await flight())}`)
    await accel(true)
    await until('f.speed >= 120', 150000)
    const ahead128 = await groundIn(64, 20000)
    await shot('view-saddle-128')
    check(name, 'ground loaded ahead at 128', ahead128 >= 64, `${ahead128} gibsons ahead`)
    check(name, 'from the saddle at 128', true, JSON.stringify(await flight()))
    await view(true)
    await groundIn(64, 20000)
    await shot('view-chase-128')
    if (opts.hasTouch) await page.evaluate(async () => { (await import('/src/store/walkHold.ts')).holdStart('pad:shots', { fwd: 0, strafe: 1, vert: 0 }) })
    else await page.keyboard.down('KeyD')
    await page.waitForTimeout(500)
    const leaning = await flight()
    await shot('view-chase-lean')
    if (opts.hasTouch) await page.evaluate(async () => { (await import('/src/store/walkHold.ts')).holdEnd('pad:shots') })
    else await page.keyboard.up('KeyD')
    check(name, 'leaned at speed from behind', Math.abs(leaning.lean) > 0.1, JSON.stringify(leaning))
    await accel(false)
    await stop()
  }

  if (ONLY.includes('wrap')) {
    // What a frame of the ride is: its down, its speed, the wraps so far, still seated.
    const state = () => page.evaluate(async () => ({ g: { ...(await import('/src/store/groundGrip.ts')).groundWraps }, d: (({ axis, dir }) => `${axis}${dir > 0 ? '+' : '-'}`)((await import('/src/store/useWalk.ts')).walkDown()), v: Math.round((await import('/src/lib/ships/flight.ts')).shipFlight.speed), seated: !!(await import('/src/store/useShip.ts')).useShip.getState().seated, gravity: (await import('/src/store/useWalk.ts')).useWalk.getState().gravity }))
    // A frame sequence: a picture each ~frame until `more` frames after the wraps counted reach `want`, or `most` frames.
    const sequence = async (what, want, more, most) => {
      const seq = []
      let after = -1
      for (let k = 1; k <= most && after < more; k++) {
        await page.waitForTimeout(350)
        const st = await state()
        seq.push(st)
        await shot(`${what}-${String(k).padStart(2, '0')}`)
        if (after >= 0 || st.g.over + st.g.up >= want) after++
      }
      return seq
    }
    const say = (seq) => seq.map((s) => `${s.d} v${s.v} over${s.g.over} up${s.g.up} off${s.g.off ?? 0}${s.seated ? '' : ' OUT'}`).join(', ')
    const cruise = (speed) => page.evaluate(async (speed) => { const sh = await import('/src/store/useShip.ts'); const { HORNET } = await import('/src/lib/ships/shipDef.ts'); sh.setThrottle(HORNET.steps.findIndex((x) => x >= speed)); (await import('/src/lib/ships/drive.ts')).shipDrive.cap = HORNET.steps.includes(speed) ? Infinity : speed }, speed)
    await view(true)
    let before = await state()
    if (!process.env.NOBALL) {
    // A round shard, radius 5, sunk 2 into the block 8 ahead: ridden into, up it, over it and down, as Mossveil would be.
    await page.evaluate(async () => {
      const sh = await import('/src/store/useShards.ts'), cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const { roundBall } = await import('/src/store/fixtures/roundBall.ts')
      const was = sh.useShards.getState().worldItems
      const at = cs.getState().cursor
      const ball = { key: 'shot-ball', type: 'shard', at: { x: at.x, y: at.y + 3n, z: at.z - 8n }, plane: cs.getState().plane, height: 84, mine: false, shard: roundBall(5, 3) }
      sh.useShards.setState({ worldItems: () => [...was(), ball] })
    })
    await page.waitForTimeout(4000)
    before = await state()
    // Slowly (10 g/s), so this machine's few frames a second still show each part: up, over, off its back, down.
    await cruise(10)
    const ballSeq = await sequence('wrap-shard', before.g.over + before.g.up + 3, 8, 40)
    await stop()
    const lastBall = ballSeq[ballSeq.length - 1]
    check(name, 'into the round shard: up it and round it, never stopped, still seated', lastBall.g.over + lastBall.g.up > before.g.over + before.g.up && ballSeq.every((s) => s.seated && s.gravity), say(ballSeq))
    await page.evaluate(async () => { const sh = await import('/src/store/useShards.ts'); const was = sh.useShards.getState().worldItems; sh.useShards.setState({ worldItems: () => was().filter((w) => w.key !== 'shot-ball') }) })
    await page.waitForTimeout(3000)
    }
    // Off the block's edge at 64: round it onto the next face in one motion.
    before = await state()
    await cruise(64)
    const blockSeq = await sequence('wrap-block', before.g.over + before.g.up + 1, 5, 40)
    await stop()
    const turned = blockSeq.findIndex((s) => s.g.over > before.g.over)
    check(name, "over the block's edge: wrapped round, never stopped, still seated", turned >= 0 && blockSeq.every((s) => s.seated && s.gravity) && blockSeq.slice(Math.max(1, turned - 2), turned + 3).every((s) => s.v > 8), say(blockSeq))
  }

  if (ONLY.includes('keys') && !opts.hasTouch) {
    await view(true)
    await page.waitForTimeout(800)
    await shot('keys')
    const keys = await page.evaluate(() => (document.querySelector('.terrain-shipkeys__keys')?.textContent ?? '').replace(/\s+/g, ' ').trim())
    check(name, 'the Hornet\'s own key strip: ACCEL, JUMP, STEER, no BURN', /ACCEL/.test(keys) && /JUMP/.test(keys) && !/BURN/.test(keys), `"${keys}"`)
    const box = await page.evaluate(() => { const r = document.querySelector('.terrain-shipkeys')?.getBoundingClientRect(); return r ? { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), screen: window.innerWidth } : null })
    check(name, 'the key strip fits on the screen, unclipped', !!box && box.right <= box.screen - 4, JSON.stringify(box))
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
