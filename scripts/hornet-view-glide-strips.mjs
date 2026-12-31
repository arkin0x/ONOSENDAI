/**
 * hornet-view-glide-strips.mjs: the Cyber Hornet's VIEW switch between the saddle and behind (scene/followCam.ts glide;
 * owner, 2026-12-31: "the transition between first and third person is not smooth"), as frame strips every 50 ms in the
 * real app at `?ship=1&track=1&course=glassworks` (preview grants only). The page's clock is Playwright's (page.clock):
 * paused for each strip, VIEW pressed, then 50 ms run at a time with a picture after each, so every frame is 50 ms of the
 * game's own time apart whatever the machine's speed.
 *
 *   stopped   on the Meridian's first STRAIGHT 512, at rest: to the saddle, then back behind
 *   at128     there at 128 with ACCEL held and a turn held through the way to the saddle: to the saddle, then back
 *   bore      inside the Glassworks' BORE, 70 degrees round its roll, rolling on: to the saddle, then back
 *
 * Each strip's frames are logged (how far along, the camera's offset, seen from outside or not, the field of view, the
 * trail's length, the lap clock, the bike's way) and laid out on one sheet: <out>/<strip>-<screen>-sheet.png.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: start the dev server, then node scripts/hornet-view-glide-strips.mjs [http://localhost:5311/] [out dir]
 *   SHOT_SCREEN=1440x900 (or 412x915): one screen only. STRIPS=stopped,bore: only those.
 */
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-glide-strips'
const COURSE = 'glassworks'
const SET = 'glide'
const STRIPS = (process.env.STRIPS ?? 'stopped,at128,bore').split(',')
const FRAMES = Number(process.env.FRAMES ?? 12)
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=4096'] })
let bad = 0, sent = 0
/** Each strip's frames, laid out on sheets once every strip is taken (a context of their own, its clock the real one). */
const sheets = []
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
]
const DEG = Math.PI / 180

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
  // The page's clock, Playwright's: running as ever until a strip pauses it.
  await page.clock.install()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('crash', () => console.log(`[${name}] the page crashed (${new Date().toISOString()})`))
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // Once to let the dev server find every module the game asks for (a server that has to re-bundle them part way
  // through a load gives that page two copies of React), then the load the pictures come from.
  await page.goto(`${URL}?ship=1&track=1`)
  await page.waitForTimeout(20000)
  await page.goto(`${URL}?ship=1&track=1&course=${COURSE}${SET === 'braidin' ? '&braid=in' : ''}`)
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
  const ready = await page.evaluate(async () => !!(await import('/src/scene/trackRide.ts')).track.course).catch(() => false)
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  const state = () => page.evaluate(async () => {
    const { track } = await import('/src/scene/trackRide.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const r = track.rider, c = track.course
    return { laid: !!track.laid, gravity: w.gravity, seated: sh.seated?.id ?? null, riding: track.riding, on: track.on, course: c ? c.placed[r.piece].course : null, piece: c ? c.placed[r.piece].def.id : null, mode: r.mode, v: Math.round(r.v), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(80); s = await state() } return s }
  const tapText = async (re) => { await page.locator('button').filter({ hasText: re }).first().tap() }
  const hold = async (re, on) => {
    const b = page.locator('button').filter({ hasText: re }).first()
    const box = await b.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    if (on) await page.mouse.down(); else await page.mouse.up()
  }
  const slotKey = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(HORNET.itemId)
  })
  // The slot's key on every screen: these pictures are of the course, not a test of the hotbar.
  const pressHornet = async () => { await page.keyboard.press(`Digit${slotKey + 1}`) }
  const accel = async (on) => { if (touch) await hold(/ACCEL/, on); else if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft') }

  // On foot on the asked level's start line, GRAVITY on, then the Hornet.
  const s0 = await state()
  // A tap where the button shows; on a screen that tucks it away, its key (the pictures, not a test of the HUD).
  if (!s0.gravity) { if (touch) await page.locator('button').filter({ hasText: /GRAVITY/ }).first().tap({ timeout: 4000 }).catch(() => page.keyboard.press('KeyZ')); else await page.keyboard.press('KeyZ') }
  await page.waitForTimeout(2500)
  await pressHornet()
  const s1 = await until((s) => s.riding, 8000)
  check(name, `on ${COURSE}'s start line, the Hornet sat in: on that course's gate`, s1.riding && (s1.course === COURSE || s1.course === `${COURSE}-in`) && s1.piece === 'GATE', JSON.stringify(s1))
  if (!s1.riding) { console.log(`[${name}] not riding (course laid before: ${ready}): no pictures`); await ctx.close(); continue }
  await dismiss()
  const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  if (!out) await page.keyboard.press('KeyV')
  await page.waitForTimeout(2500)

  /** The bike put on a piece by the ride's own code (lib/track/follow.ts placeRider), then left to ride (or stepped here). */
  const put = (spec) => page.evaluate(async (spec) => {
    const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
    const t = tr.track, c = t.course, r = t.rider
    t.paused = true
    const idx = c.placed.findIndex((q) => q.course === (spec.course ?? 'glassworks') && q.def.id === spec.id)
    if (idx < 0) return { error: `no ${spec.id}` }
    f.placeRider(c, r, idx, spec.s ?? 0)
    r.w = spec.w ?? 0; r.psi = spec.psi ?? 0; r.v = spec.v ?? 0
    t.shot = null
    t.paused = !!spec.paused
    return { piece: c.placed[r.piece].def.id, mode: r.mode, v: Math.round(r.v) }
  }, spec)
  /** The ride stepped by the ride's own code, `n` steps of 1/60 s, as the Bore's roll goes on while the ride is held. */
  const roll = (n) => page.evaluate(async (n) => {
    const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    const t = tr.track, c = t.course, r = t.rider, g = HORNET.ground
    for (let i = 0; i < n; i++) f.stepRider(c, t.index, r, 1 / 60, { target: r.v, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: false, laneStrength: g.lane.strength, top: 128, rail: g.lane.rail, jump: 0, airRight: g.airRight })
  }, n)
  /** What one frame shows, read only. */
  const info = () => page.evaluate(async () => {
    const { followCam } = await import('/src/scene/followCam.ts')
    const { track } = await import('/src/scene/trackRide.ts')
    const fv = (await import('/src/store/followView.ts')).useFollowView.getState()
    const cam = window.__camera, sc = window.__scene
    let trail = null
    sc?.traverse((o) => { if (o.isMesh && o.userData?.stays && !trail) trail = o })
    const r = track.rider
    return {
      share: Math.round(followCam.share * 1000) / 1000, offset: Math.round(followCam.offset * 1000) / 1000, lift: Math.round(followCam.lift * 1000) / 1000,
      applied: followCam.applied, outside: fv.outside, fov: cam ? Math.round(cam.fov * 100) / 100 : null,
      trail: trail ? { shown: trail.visible, count: trail.geometry.drawRange.count } : null,
      clock: Math.round(track.clock * 1000) / 1000, piece: track.course?.placed[r.piece].def.id ?? null, v: Math.round(r.v), psi: Math.round(r.psi * 1000) / 1000, w: Math.round(r.w * 100) / 100,
      up: r.up.map((x) => Math.round(x * 100) / 100),
    }
  })
  /** VIEW pressed with the clock paused, then FRAMES pictures 50 ms apart; `step` before each 50 ms (the Bore's roll). */
  const strip = async (label, step) => {
    const shots = [], seen = []
    // Named by the way it goes, as the view is when VIEW is pressed.
    label = `${label}-${(await info()).outside ? 'to-1p' : 'to-3p'}-${name}`
    const now = await page.evaluate(() => Date.now())
    // A little ahead of the clock as the page reads it (the clock may be a step on already): then held.
    await page.clock.pauseAt(now + 500)
    seen.push(await info())
    await page.keyboard.press('KeyV')
    for (let k = 0; k <= FRAMES; k++) {
      const file = `${OUT}/${label}-${String(k * 50).padStart(3, '0')}ms.png`
      await page.screenshot({ path: file, timeout: 120000 })
      shots.push(file)
      const i = await info()
      seen.push(i)
      console.log(`[${name}] ${label} ${k * 50} ms ${JSON.stringify(i)}`)
      if (step) await step()
      await page.clock.runFor(50)
    }
    await page.clock.resume()
    // The trail never cut on the way: its length never fell (at its most, 160 points, its oldest end goes as it grows).
    const counts = seen.map((s) => s.trail?.count ?? 0)
    check(name, `${label}: the trail drawn all the way, never cut`, seen.every((s) => s.trail?.shown) && counts.every((c, i) => i === 0 || c >= counts[i - 1] - 12 || counts[i - 1] >= 1900), JSON.stringify(counts))
    check(name, `${label}: there by 0.5 s`, seen[seen.length - 1].share === (label.includes('to-3p') ? 1 : 0) || !seen[seen.length - 1].applied, JSON.stringify(seen.map((s) => s.share)))
    sheets.push({ label, files: shots, seen: seen.slice(1), wide: opts.viewport.width > opts.viewport.height })
  }
  const viewNow = () => page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  const behind = async () => { if (!(await viewNow())) { await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) } }

  if (STRIPS.includes('stopped')) {
    const p = await put({ course: 'meridian', id: 'ST-512', s: 40, v: 0 })
    console.log(`[${name}] stopped: ${JSON.stringify(p)}`)
    await behind()
    await page.waitForTimeout(3000)
    await strip('stopped')
    await page.waitForTimeout(1500)
    await strip('stopped')
  }
  if (STRIPS.includes('at128')) {
    const p = await put({ course: 'meridian', id: 'ST-512', s: 10, v: 128 })
    console.log(`[${name}] at128: ${JSON.stringify(p)}`)
    await page.keyboard.down('ShiftLeft')
    await behind()
    // ACCEL held until the top (the ride eases what put gave it down to what is asked first).
    const top = await until((x) => x.v >= 126, 15000)
    check(name, 'at 128 for the strips', top.v >= 126, JSON.stringify(top))
    // A turn held through the way to the saddle (STEER: A): steering works on the way.
    await page.keyboard.down('KeyA')
    await strip('at128')
    await page.keyboard.up('KeyA')
    await page.waitForTimeout(600)
    await strip('at128')
    await page.keyboard.up('ShiftLeft')
  }
  if (STRIPS.includes('bore')) {
    const p = await put({ id: 'BORE', s: 110, psi: 70 * DEG, v: 64, paused: true })
    console.log(`[${name}] bore: ${JSON.stringify(p)}`)
    await roll(30)
    await behind()
    await page.waitForTimeout(2500)
    await strip('bore', () => roll(3))
    await page.waitForTimeout(800)
    await strip('bore', () => roll(3))
  }
  if (process.env.PAINT) {
    // A colorway built elsewhere (scripts/hornet-blueprint-shots.mjs), ridden here: owned as a made ship, on the bar, its slot pressed.
    await page.keyboard.up('ShiftLeft')
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).exitShip())
    await page.waitForTimeout(2500)
    for (const id of process.env.PAINT.split(',')) {
      const slot = await page.evaluate(async (id) => {
        const { shipKind } = await import('/src/lib/ships/shipDef.ts'), t = (await import('/src/store/useTerrain.ts')).useTerrain
        const k = shipKind(id)
        t.setState((s) => ({ inventory: { ...s.inventory, ships: { ...s.inventory.ships, [id]: 'made' } } }))
        t.getState().assignSlot(k.itemId, 8)
        return t.getState().inventory.hotbar.indexOf(k.itemId)
      }, id)
      await page.keyboard.press(`Digit${slot + 1}`)
      const s = await until((x) => x.seated === id && x.riding, 8000)
      check(name, `${id} sat in on the course`, s.seated === id && s.riding, JSON.stringify(s))
      await put({ course: 'meridian', id: 'ST-512', s: 60, v: 0 })
      await behind()
      await page.waitForTimeout(4000)
      await page.screenshot({ path: `${OUT}/ride-${id}-${name}.png`, timeout: 120000 })
      await page.evaluate(async () => (await import('/src/store/useShip.ts')).exitShip())
      await page.waitForTimeout(2500)
    }
  }
  await ctx.close()
}
// The frames on one sheet each, four across, each labelled with its time.
const sheetCtx = await browser.newContext({ viewport: { width: 1500, height: 400 } })
for (const { label, files, seen, wide } of sheets) {
  const p = await sheetCtx.newPage()
  const w = wide ? 360 : 180
  const imgs = files.map((f, k) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${k * 50} ms &middot; ${seen[k]?.outside ? 'outside' : 'saddle'} &middot; ${seen[k]?.share}</figcaption></figure>`).join('')
  await p.setViewportSize({ width: w * 4 + 50, height: 400 })
  await p.setContent(`<html><body style="margin:0;background:#000;color:#ddd;font:12px monospace"><h3 style="margin:6px 10px">${label}</h3><div style="display:grid;grid-template-columns:repeat(4,${w}px);gap:6px;padding:6px">${imgs}</div><style>img{width:${w}px;display:block}figure{margin:0}figcaption{padding:2px 0}</style></body></html>`)
  await p.waitForTimeout(500)
  await p.screenshot({ path: `${OUT}/${label}-sheet.png`, fullPage: true, timeout: 180000 })
  await p.close()
}
await browser.close()
console.log(`${bad ? `${bad} FAILED` : 'all checks passed'}; events answered locally: ${sent}`)
