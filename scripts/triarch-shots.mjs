/**
 * triarch-shots.mjs: TRIARCH flying and shooting, at 412x915 with a finger and 1440x900 with a mouse, on a device with
 * nothing set up but `?ship=1&triarch=1` (the preview's grants only):
 *   hotbar      the bar on foot, TRIARCH's picture on it with the other ships'
 *   chase-rest  sat in it at rest, seen from behind (VIEW)
 *   seat-rest   from the bridge seat at rest
 *   seat-128    from the seat at full throttle, 128 held
 *   chase-128   from behind at 128
 *   chase-192   from behind on the overboost, 192: the violet plumes
 *   gun-*       the CHAIN GUN held on a wall of blocks, from the seat and from behind
 *   laser-tap   one tap of LASER: the wide fans
 *   laser-1s, laser-2s, laser-3s   LASER held: the fans closing to one white point
 * With the real buttons: HARDPOINT, CHAIN GUN and LASER are pressed on the page as a player presses them.
 * It checks what it sees (the ship sat in, the speeds held, blocks loosened by the gun and by the laser, the focus).
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/triarch-shots.mjs [http://localhost:5347/] [out dir]
 *   SHOT_SCREEN=412x915 (or 1440x900): one screen only.  SHOT_ONLY=rest: stop after the pictures at rest.
 *   SHOT_VIDEO=1: a recording of the run beside the pictures.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5347/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/triarch-shots'
const ONLY = process.env.SHOT_ONLY ?? ''
const ORIGIN = new globalThis.URL(URL).origin
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(ORIGIN)
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext({ ...opts, ...(process.env.SHOT_VIDEO ? { recordVideo: { dir: `${OUT}/video-${name}`, size: opts.viewport } } : {}) })
  // Nothing leaves this machine but the page's own origin: every other request is dropped, every socket answered here.
  await ctx.route((u) => !(u.toString().startsWith(ORIGIN) || /^(data:|blob:)/.test(u.toString()) || (LOCAL && /^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()))), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL && /^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|triarch/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&triarch=1`)
  await page.waitForTimeout(3000)
  // The app's own modules, by the dev server's paths (a built preview exposes the same through window.__ono: see below).
  const mod = (path) => `/src/${path}`
  await page.evaluate(async (p) => { (await import(p)).useTutorial.getState().end?.('skipped') }, mod('store/useTutorial.ts')).catch(() => undefined)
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
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 90000 }) }
  await page.evaluate(async () => { await (await import('/src/lib/ships/triarch/data.ts')).loadTriarch() })
  // Open air all round; a floor of Gridstone well under the ship and a wall of it ahead to shoot at, kept laid as the
  // field moves with the ship.
  const lay = (wallAhead) => page.evaluate(async (wallAhead) => {
    const t = await import('/src/store/useTerrain.ts'), wl = await import('/src/lib/walkLook.ts')
    const s = t.terrainSession, w = s.world
    clearInterval(window.__layTimer)
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
    const at = t.offsetOf(s, t.headNow()).map(Number)
    window.__wall = { z: at[2] - wallAhead, x: at[0], y: at[1] }
    const put = () => {
      const s2 = t.terrainSession
      if (!s2) return
      const w2 = s2.world
      let n = 0
      const W = window.__wall
      // The wall: 40 wide, 24 tall, 3 thick, of three kinds so a broken block shows.
      for (let x = -20; x <= 19; x++) for (let y = -12; y <= 11; y++) for (let z = 0; z < 3; z++) {
        const X = W.x + x, Y = W.y + y, Z = W.z - z
        if (window.__wallGone?.has(`${X},${Y},${Z}`)) continue
        if (!window.__wallLaid) { if (w2.setCs(X, Y, Z, 1 + ((x + y + 64) % 3))) n++ }
      }
      // The floor: under the ship and on to the wall.
      for (let x = -24; x <= 23; x++) for (let z = -wallAhead - 2; z <= 40; z++) {
        const X = W.x + x, Y = W.y - 13, Z = at[2] + z
        if (!window.__wallLaid) { if (w2.setCs(X, Y, Z, 1)) n++ }
      }
      window.__wallLaid = true
      if (n) { s2.version++; t.useTerrain.setState({}) }
    }
    window.__wallLaid = false
    put()
    wl.faceWalkToward({ x: 0, y: 0, z: -1 })
  }, wallAhead)
  await lay(70)
  await page.waitForTimeout(3000)

  const bar = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { SHIP_KINDS } = await import('/src/lib/ships/shipDef.ts')
    const hot = t.getState().inventory.hotbar
    const img = [...document.querySelectorAll('.terrain-slot--ship img')].map((x) => x.getAttribute('src')?.split('/').pop()?.split('?')[0])
    return { onBar: SHIP_KINDS.filter((k) => k.paint === undefined).map((k) => `${k.id}:${hot.indexOf(k.itemId)}`), img }
  })
  await shot('hotbar')
  check(name, 'TRIARCH on the bar with the other ships', bar.onBar.some((s) => s.startsWith('triarch:') && !s.endsWith(':-1')), JSON.stringify(bar))

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const k = shipKind('triarch')
    if (!k) return 'no such kind'
    const i = t.getState().inventory.hotbar.indexOf(k.itemId)
    if (i < 0) return 'not on the bar'
    const sh = await import('/src/store/useShip.ts')
    t.getState().selectSlot(i)
    await new Promise((r) => setTimeout(r, 800))
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    if (!sh.useShip.getState().seated) sh.enterShip(k)
    await new Promise((r) => setTimeout(r, 4000))
    return `${sh.useShip.getState().seated?.id ?? 'not seated'} canSit:${sh.canSit()}`
  })
  check(name, 'seated in TRIARCH', sat.startsWith('triarch'), sat)
  await dismiss()

  const until = (test, ms = 15000) => page.evaluate(async ([test, ms]) => {
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight, t0 = performance.now()
    const ok = new Function('f', `return ${test}`)
    while (performance.now() - t0 < ms) { if (ok(f)) return true; await new Promise((r) => setTimeout(r, 30)) }
    return false
  }, [test, ms])
  const flight = () => page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight; return { kind: f.kind, speed: Math.round(f.speed * 10) / 10, asked: f.asked, top: f.top, step: f.step, burn: Math.round(f.burn * 100) / 100 } })
  const view = async (out) => {
    const now = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
    if (now === out) return
    await page.keyboard.press('KeyV')
    await page.evaluate(async (out) => {
      const fv = (await import('/src/store/followView.ts')).useFollowView, t0 = performance.now()
      while (performance.now() - t0 < 6000) { if (fv.getState().outside === out) return; await new Promise((r) => setTimeout(r, 100)) }
    }, out)
    await page.waitForTimeout(1800)
  }
  const ship = (fn, ...args) => page.evaluate(async ([fn, args]) => { const m = await import('/src/store/useShip.ts'); return m[fn](...args) }, [fn, args])
  const stats = () => page.evaluate(async () => {
    const d = await import('/src/lib/diagCore.ts').catch(() => null)
    const gl = document.querySelector('canvas')?.getContext?.('webgl2')
    return { has: !!d, gl: !!gl }
  })
  void stats

  const walkNow = async (at) => { if (process.env.SHOT_DEBUG) console.log(`[${name}] ${at}: ${await page.evaluate(async () => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), fv = (await import('/src/store/followView.ts')).useFollowView.getState(), sh = await import('/src/store/useShip.ts'); return JSON.stringify({ walking: cs.walking, atHead: cs.atHead(), view: cs.view, on: fv.on, outside: fv.outside, parked: sh.shipParked(), seated: sh.useShip.getState().seated?.id }) })}`) }
  if (process.env.SHOT_DEBUG) await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    cs.subscribe((s, prev) => { if (prev.walking && !s.walking) window.__walkEnd0 = `${new Error().stack.split('\n').slice(2, 16).map((l) => l.trim().replace(/\?t=\d+/, '').replace('http://localhost:5347', '')).join(' | ')}` })
  })
  await walkNow('seated')
  await view(true)
  await walkNow('chase')
  await shot('chase-rest')
  await view(false)
  await walkNow('seat again')
  if (process.env.SHOT_DEBUG) console.log(`[${name}] walk ended at rest: ${await page.evaluate(() => window.__walkEnd0 ?? 'never')}`)
  await shot('seat-rest')
  if (ONLY === 'rest') { await ctx.close(); continue }

  if (ONLY !== 'guns') {
  if (process.env.SHOT_DEBUG) await page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace, f = (await import('/src/lib/ships/flight.ts')).shipFlight
    cs.subscribe((s, prev) => { if (prev.walking && !s.walking) window.__walkEnd = `speed ${f.speed.toFixed(1)} atHead ${s.atHead()} ${new Error().stack.split('\n').slice(2, 14).map((l) => l.trim().replace(/\?t=\d+/, '').replace('http://localhost:5347', '')).join(' | ')}` })
  })
  // Full throttle: four steps up, and it holds 128.
  await ship('setThrottle', 4)
  const at128 = await until('f.speed >= 127.5', 20000)
  await page.waitForTimeout(600)
  const f128 = await flight()
  await shot('seat-128')
  check(name, 'full throttle holds 128', at128 && Math.abs(f128.speed - 128) < 1.5 && f128.step === 4, JSON.stringify(f128))
  if (process.env.SHOT_DEBUG) console.log(`[${name}] walk ended: ${await page.evaluate(() => window.__walkEnd ?? 'never')}`)
  await view(true)
  if (process.env.SHOT_DEBUG) console.log(`[${name}] chase at 128: ${await page.evaluate(async () => { const c = (await import('/src/scene/followCam.ts')).followCam, fv = (await import('/src/store/followView.ts')).useFollowView.getState(); const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(), pm = (await import('/src/store/padMode.ts')).currentPadMode(), mo = (await import('/src/store/modeOrder.ts')).customModesApply(); return JSON.stringify({ active: t.active, walking: cs.walking, atHead: cs.atHead(), pad: pm, custom: mo, on: fv.on, outside: fv.outside, away: fv.away, applied: c.applied, distance: c.distance, offset: c.offset, share: c.share, squeezed: c.squeezed }) })}`)
  await shot('chase-128')
  // The overboost, held: 192.
  await ship('holdBurn', true)
  const at192 = await until('f.speed >= 191', 20000)
  await page.waitForTimeout(500)
  const f192 = await flight()
  await shot('chase-192')
  check(name, 'the overboost reaches 192', at192 && Math.abs(f192.speed - 192) < 2, JSON.stringify(f192))
  await view(false)
  await shot('seat-192')
  if (ONLY === 'fly') { await ship('allStop'); await ctx.close(); continue }
  await ship('holdBurn', false)
  const back = await until('f.speed <= 129 && f.speed >= 126', 12000)
  check(name, 'let go, it is back on 128', back, JSON.stringify(await flight()))
  await ship('allStop')
  await until('Math.abs(f.speed) < 0.5', 12000)
  await page.waitForTimeout(800)
  }

  const wallBlocks = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world, W = window.__wall
    let n = 0
    for (let x = -20; x <= 19; x++) for (let y = -12; y <= 11; y++) for (let z = 0; z < 3; z++) if (w.blockCs(W.x + x, W.y + y, W.z - z) > 0) n++
    return n
  })
  // A fresh wall ahead of where it stopped: as far ahead as the field the ship stopped in has room for.
  await page.waitForTimeout(3000)
  let wallAt = 0
  for (const ahead of [38, 30, 24]) {
    await lay(ahead)
    await page.waitForTimeout(2500)
    if ((await wallBlocks()) === 2880) { wallAt = ahead; break }
  }
  check(name, 'a wall of blocks stands ahead to shoot at', wallAt > 0, `${wallAt} ahead, ${await wallBlocks()} blocks`)
  // The buttons a player presses, by the words on them.
  const btn = (word) => page.locator('.terrain-tools--weapon button', { hasText: new RegExp(`^\\s*${word}`) }).first()
  const words = async () => (await page.locator('.terrain-tools--weapon button:visible').allTextContents()).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const hold = async (word, ms, during) => {
    const b = btn(word)
    // Where the button has come to rest: the menu's buttons slide out from HARDPOINT's place.
    await b.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined)))).catch(() => undefined)
    const box = await b.boundingBox()
    if (!box) return false
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    if (process.env.SHOT_DEBUG) console.log(`[${name}] ${word} at ${Math.round(x)},${Math.round(y)}: ${await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${String(e.className?.baseVal ?? e.className).slice(0, 80)}` : 'nothing' }, [x, y])}`)
    if (opts.hasTouch) {
      const cdp = await ctx.newCDPSession(page)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 7 }] })
      if (during) await during(); else await page.waitForTimeout(ms)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await cdp.detach()
    } else {
      await page.mouse.move(x, y); await page.mouse.down()
      if (during) await during(); else await page.waitForTimeout(ms)
      await page.mouse.up()
    }
    return true
  }
  const tapBtn = async (word) => { const b = btn(word); if (opts.hasTouch) await b.tap(); else await b.click() }

  for (const where of ['seat', 'chase']) {
    // From behind, the bow a little to one side and up: the seat's three seconds of full focus have cut a hole through the
    // wall where it aimed, and rounds down the same line would pass through it.
    if (where === 'chase') { await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0.16, y: 0.1, z: -1 }) }); await page.waitForTimeout(1500) }
    await view(where === 'chase')
    const before = await wallBlocks()
    check(name, `HARDPOINT is on the page (${where})`, (await words()).some((w) => /^HARDPOINT/.test(w)), JSON.stringify(await words()))
    await tapBtn('HARDPOINT')
    await page.waitForTimeout(500)
    const open = await words()
    check(name, `HARDPOINT opens CHAIN GUN and LASER (${where})`, open.some((w) => /^CHAIN GUN/.test(w)) && open.some((w) => /^LASER/.test(w)), JSON.stringify(open))
    if (where === 'seat') await shot('hardpoint-open')
    const roundsBefore = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'), d = await import('/src/lib/terrain/terrainDb.ts'); return d.roundsHeld(t.useTerrain.getState().inventory) })
    // The CHAIN GUN held: two seconds to spin up, then it fires.
    await hold('CHAIN GUN', 0, async () => { await page.waitForTimeout(3200); await shot(`gun-${where}`); await page.waitForTimeout(1200) })
    await page.waitForTimeout(900)
    const afterGun = await wallBlocks()
    const rounds = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'), d = await import('/src/lib/terrain/terrainDb.ts'); return d.roundsHeld(t.useTerrain.getState().inventory) })
    const struckAgo = await page.evaluate(async () => { const g = (await import('/src/lib/ships/seatWeapon.ts')).gunFx; return Math.round(performance.now() - g.aim.hitAt) })
    if (where === 'seat') check(name, `the CHAIN GUN loosens blocks and spends rounds (seat)`, afterGun < before && rounds < roundsBefore, `wall ${before} > ${afterGun}, rounds ${roundsBefore} > ${rounds}`)
    else check(name, `the CHAIN GUN fires, strikes and loosens blocks (chase)`, rounds < roundsBefore && struckAgo < 30000 && afterGun < before, `rounds ${roundsBefore} > ${rounds}, last strike ${struckAgo} ms ago, wall ${before} > ${afterGun}`)
    // LASER tapped: one pulse of the wide fans.
    const open2 = await words()
    if (!open2.some((w) => /^LASER/.test(w))) { await tapBtn('HARDPOINT'); await page.waitForTimeout(400) }
    await hold('LASER', 0, async () => { await page.waitForTimeout(60); await shot(`laser-tap-${where}`) })
    await page.waitForTimeout(700)
    const afterTap = await wallBlocks()
    const tapState = await page.evaluate(async () => { const p = (await import('/src/lib/ships/triarch/prism.ts')).prismFx; const xs = p.rays.filter((r) => r.hit).map((r) => r.to[0]); return { held: p.held, t: p.t, hits: xs.length, span: xs.length ? Math.round(Math.max(...xs) - Math.min(...xs)) : 0 } })
    check(name, `a tap of LASER is one wide pulse, and it lets go (${where})`, !tapState.held && tapState.t === 0, `wall ${afterGun} > ${afterTap} ${JSON.stringify(tapState)}`)
    // LASER held: the fans close to one point over three seconds. A picture takes this machine seconds, so the hold's
    // clock is held still at each moment pictured (the design's four: 0, 1, 2 and 3 s), then let run on to full focus.
    let focus = null
    const pin = (sec) => page.evaluate(async (sec) => {
      const p = (await import('/src/lib/ships/triarch/prism.ts')).prismFx
      clearInterval(window.__pin)
      if (sec !== null) { const set = () => { p.since = performance.now() - sec * 1000 }; set(); window.__pin = setInterval(set, 8) }
    }, sec)
    await hold('LASER', 0, async () => {
      for (const sec of [0, 1, 2, 3]) {
        await pin(sec === 0 ? 0.02 : sec === 3 ? 3.05 : sec)
        await page.waitForTimeout(900)
        await shot(`laser-${sec}s-${where}`)
      }
      await pin(null)
      await page.waitForTimeout(600)
      focus = await page.evaluate(async () => {
        const m = await import('/src/lib/ships/triarch/prism.ts'), p = m.prismFx, a = m.prismAt(p.t)
        const ends = p.rays.map((r) => r.to)
        const spread = Math.max(...ends.map((e) => Math.hypot(e[0] - ends[0][0], e[1] - ends[0][1], e[2] - ends[0][2])))
        return { t: Math.round(p.t * 100) / 100, dmg: a.dmg, white: a.white, focused: a.focused, spread: Math.round(spread * 100) / 100, colour: p.rays[0].colour.map((c) => Math.round(c * 100) / 100) }
      })
    })
    await page.waitForTimeout(800)
    const afterHold = await wallBlocks()
    check(name, `LASER held 3 s is one white point at 3.0 a ray (${where})`, !!focus && focus.focused && focus.t >= 3 && focus.dmg === 3 && focus.white === 1 && focus.spread < 4, JSON.stringify(focus))
    check(name, where === 'seat' ? 'the LASER loosens blocks (seat)' : 'the LASER fires from behind, and loosens what is left in its way (chase)', where === 'seat' ? afterHold < afterGun : afterHold <= afterGun && !!focus && focus.focused, `wall ${afterGun} > ${afterTap} > ${afterHold}`)
    const reset = await page.evaluate(async () => { const p = (await import('/src/lib/ships/triarch/prism.ts')).prismFx; return { held: p.held, t: p.t } })
    check(name, `let go, the LASER is wide again (${where})`, !reset.held && reset.t === 0, JSON.stringify(reset))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
  // Keys, with a keyboard: R the CHAIN GUN, F the LASER, shown on the buttons.
  if (!opts.hasTouch) {
    await tapBtn('HARDPOINT')
    await page.waitForTimeout(400)
    const caps = await words()
    check(name, 'the keys are printed on the buttons with a keyboard', caps.some((w) => /^CHAIN GUN\s*R$/.test(w)) && caps.some((w) => /^LASER\s*F$/.test(w)), JSON.stringify(caps))
    await page.keyboard.press('Escape')
  } else {
    await tapBtn('HARDPOINT')
    await page.waitForTimeout(400)
    const caps = await page.evaluate(() => [...document.querySelectorAll('.terrain-tools--weapon button')].filter((b) => /CHAIN GUN|LASER/.test(b.textContent ?? '')).map((b) => [...b.querySelectorAll('.terrain-key, kbd')].filter((k) => getComputedStyle(k).display !== 'none').length))
    check(name, 'no key is printed on a touch screen', caps.every((n) => n === 0), JSON.stringify(caps))
    await tapBtn('BACK')
  }
  await view(true)
  await shot('chase-after')
  const video = page.video()
  await ctx.close()
  if (video) console.log(`[${name}] recording: ${await video.path()}`)
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
