/**
 * trackbuilder-ride-shots.mjs: a ride on a ready-made Cyber Hornet course on the track builder's branch, to see the
 * courses ride as they do on v2 with v2's vehicle controls (hud/RacerPads.tsx, hud/VehicleHud.tsx). Through the real
 * input path: a fresh load of `?ship=1&track=1&course=glassworks` (COURSE=meridian or gauntlet for the others), GO,
 * GRAVITY, the Hornet's slot, then the lever up (a phone's thumb on it; a desk's W held) and a ride from behind and in
 * the seat. The page is read, never written, after GO opens.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/trackbuilder-ride-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const COURSE = process.env.COURSE ?? 'glassworks'
const OUT = process.argv[3] ?? '/tmp/trackbuilder-ride'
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
  const touch = opts.hasTouch
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&track=1&course=${COURSE}`)
  await page.waitForTimeout(3000)
  // Past the newcomer's first screens and into GO, as a returning player is (setup, not play).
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
    await (await import('/src/lib/ships/hornet/data.ts')).loadHornet()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  /** What the page says now: read only. */
  const state = () => page.evaluate(async () => {
    const { track, walkerOnDeck } = await import('/src/scene/trackRide.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const r = track.rider, c = track.course
    // How far your published place (the anchor) is from the bike, gibsons; and whether you are in WALK.
    // placeGap: where you are (the walker; in VIEW, your avatar) from the bike; chainGap: the last published hop's end.
    let gap = null, chain = null
    if (track.laid && cs.anchor) {
      const { toWorld } = await import('/src/lib/track/walls.ts')
      const o = toWorld(track.laid, r.at[0], r.at[1], r.at[2], [0, 0, 0]), l = track.laid.origin
      const d = (p) => Math.round(Math.hypot(Number(p.x - l.x) - o[0], Number(p.y - l.y) - o[1], Number(p.z - l.z) - o[2]))
      gap = d(cs.walking ? cs.cursor ?? cs.anchor : cs.anchor)
      chain = d(cs.anchor)
    }
    return {
      walking: cs.walking, placeGap: gap, chainGap: chain,
      laid: !!track.laid, walls: track.walls.length, gravity: w.gravity, falling: !!w.falling, onDeck: !!walkerOnDeck(),
      anchor: cs.anchor ? [String(cs.anchor.x % 100000n), String(cs.anchor.y % 100000n), String(cs.anchor.z % 100000n)] : null,
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c ? c.placed[r.piece].def.id : null, frac: c ? Math.round((r.s / c.placed[r.piece].L) * 100) / 100 : 0,
      mode: r.mode, v: Math.round(r.v), speed: Math.round(f.speed), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best, started: track.laps.startedAt,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(60); s = await state() } return s }

  const slotKey = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(HORNET.itemId)
  })
  const pressHornet = async () => { if (touch) await page.locator('.terrain-slot').nth(slotKey).tap(); else await page.keyboard.press(`Digit${slotKey + 1}`) }
  const gravityOn = async () => { if (touch) { const b = page.locator('button').filter({ hasText: /GRAVITY/ }).first(); if (await b.isVisible().catch(() => false)) { await b.tap(); return } } await page.keyboard.press('KeyZ') }
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), n)
  const padBox = async (sel) => { const el = page.locator(sel).first(); return (await el.count()) ? await el.boundingBox() : null }
  const visible = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'), sel)
  const outside = () => page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  const view = async (out) => { if ((await outside()) !== out) { if (touch) { const v = page.locator('.vehicle-view button').first(); if (await v.count()) await v.tap(); else await page.keyboard.press('KeyV') } else await page.keyboard.press('KeyV') } await page.waitForTimeout(1500) }

  const s0 = await state()
  check(name, `the stack is laid, ${COURSE} under you`, s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  await pressHornet()
  const s1 = await until((s) => s.riding, 8000)
  check(name, 'the Hornet sat in on the gate', s1.seated === 'hornet' && s1.riding, JSON.stringify(s1))
  await dismiss()
  await view(true)
  await frames(20)
  await shot('a-seat-behind')
  // v2's vehicle controls: STEER, the lever, LOOK, the EXIT chip; no ACCEL button, no key strip.
  const pads = { steer: !!(await padBox('.racerpad.racersteer')), lever: !!(await padBox('.racer-speed .ship-throttle')), look: !!(await padBox('.racerpad.racerlook')), exit: await visible('.vehicle-exit'), accel: await visible('.walkside .touchpad__key--down'), strip: await visible('.terrain-shipkeys') }
  check(name, "v2's vehicle controls in the seat: STEER, the lever, LOOK and EXIT; no ACCEL, no key strip", pads.steer && pads.lever && pads.look && pads.exit && !pads.accel && !pads.strip, JSON.stringify(pads))

  // The lever up: a thumb slid up it (a phone), or W held (a desk).
  let cdp = null
  if (touch) {
    cdp = await ctx.newCDPSession(page)
    const lever = await padBox('.racer-speed .ship-throttle')
    const lx = lever.x + lever.width / 2, ly = lever.y + lever.height - 50
    const thumbs = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: (type === 'touchEnd' ? [] : pts).map(([x, y, id]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) })
    await thumbs('touchStart', [[lx, ly, 2]])
    for (let k = 1; k <= 14; k++) { await thumbs('touchMove', [[lx, ly - 8 * k, 2]]); await page.waitForTimeout(40) }
    await thumbs('touchEnd', [])
  } else {
    await page.keyboard.down('KeyW'); await frames(120); await page.keyboard.up('KeyW')
  }
  const s2 = await until((s) => s.v > 20 || !s.riding, 20000)
  check(name, 'the lever up: the Hornet away down the course', s2.riding && s2.v > 20, JSON.stringify(s2))
  await page.waitForTimeout(5000)
  const s3 = await state()
  await shot('b-ride-behind')
  check(name, 'still riding the course after a few seconds at speed', s3.riding && s3.seated === 'hornet', JSON.stringify(s3))
  await view(false)
  await frames(20)
  await page.waitForTimeout(2500)
  const s4 = await state()
  await shot('c-ride-seat')
  check(name, 'in the seat at speed, still on the course', s4.riding, JSON.stringify(s4))
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
