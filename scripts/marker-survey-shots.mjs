/**
 * marker-survey-shots.mjs - the Region Marker's size survey on screen (store/markerSurvey.ts, scene/surveyCam.ts,
 * scene/MarkerSurveyBox.tsx; regions/HANDOFF-TIER-PICKER-2026-12-31.md §3). ?marker=3, a preview or localhost only.
 *
 *   node scripts/marker-survey-shots.mjs <app address> <out folder>
 *   Env: SIZES=1440x900,412x915 (the default)   TIERS=12,5,8,16,20,24,30 (the default order)   SLOW=8 (the strips' slow motion)
 *
 * In TERRAIN with a Marker in hand: the first-person frame, then PLACE's card (which starts the survey on the Grid
 * itself), then through the survey's window hook (window.__markerSurvey, dev server or preview only): each tier in
 * turn, a strip of frames while it zooms and the settled frame; a tier picked mid-move (Sector, then Chunk); then the
 * card's close: the strip home and the frame home, checked against the first-person frame (camera place and facing,
 * the 2^x scale, the survey cleared, walking still). A screenshot here takes longer than a whole move, so the strips
 * run the survey in slow motion (SLOW times longer; the survey's clock, in each frame's name, is in slow-motion ms).
 *
 * Checks: the card stays up throughout, each tier settles with the scale stepped as far as the fit needs, your gibson
 * never jumps on screen between two drawn frames at a 2^x step (the survey's per-frame trace: seamless steps), and
 * home is home.
 * Nothing reaches a relay: every other host is refused and every socket is answered here. A throwaway key.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?marker=3'
const OUT = process.argv[3] ?? '/tmp/marker-survey-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = (process.env.SIZES ? process.env.SIZES.split(',') : ['1440x900', '412x915'])
  .map((n) => { const [w, h] = n.split('x').map(Number); return { name: n, w, h, touch: !(w >= 1200 && h >= 700) } })
const TIERS = (process.env.TIERS ? process.env.TIERS.split(',') : ['12', '5', '8', '16', '20', '24', '30']).map(Number)
const STRIP_MS = 100
const SLOW = Number(process.env.SLOW ?? 8)
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const lines = []
let failed = 0
const note = (ok, line) => { if (!ok) failed++; const l = `${ok ? 'ok  ' : 'FAIL'} ${line}`; console.log(l); lines.push(l) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const errors = []
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${size.name} page error: ${e.message}`) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 180_000 }) }
  /** The camera, the scale and the survey as they are now. */
  const probe = () => page.evaluate(async () => {
    const c = window.__camera
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sc = (await import('/src/scene/surveyCamState.ts')).surveyCam
    const sv = window.__markerSurvey.state()
    return {
      pos: c ? [c.position.x, c.position.y, c.position.z] : null, quat: c ? [c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w] : null,
      scale: cs.scaleExp, walking: cs.walking, gibsons: sc.gibsons, applied: sc.applied,
      active: sv.active, settled: sv.settled, leaving: sv.leaving, tier: sv.tier,
      card: !!document.querySelector('.markerplace'),
    }
  })
  /** Frames until `done` says so or `ms` pass: each named by the ms since the start, each probed. */
  const strip = async (tag, ms, done) => {
    const t0 = Date.now(), got = []
    while (Date.now() - t0 < ms) {
      const t = Date.now() - t0
      await shot(`${tag}-f${String(t).padStart(5, '0')}`)
      const p = await probe()
      got.push({ t, ...p })
      if (done && done(p)) break
      const wait = STRIP_MS - (Date.now() - t0 - t)
      if (wait > 0) await page.waitForTimeout(wait)
    }
    return got
  }
  /**
   * The 2^x steps in a trace ([ms, scale, x, y] a drawn frame): how far your gibson moved on screen over each step,
   * against the most it moved over the frames either side. A seamless step moves it no more than its neighbours do.
   */
  const stepJumps = (trace) => {
    const out = []
    const move = (i) => (i > 0 && i < trace.length ? Math.hypot(trace[i][2] - trace[i - 1][2], trace[i][3] - trace[i - 1][3]) : 0)
    for (let i = 1; i < trace.length; i++) {
      if (trace[i][1] === trace[i - 1][1]) continue
      const around = Math.max(move(i - 2), move(i - 1), move(i + 1), move(i + 2))
      out.push({ at: trace[i][0], from: trace[i - 1][1], to: trace[i][1], px: move(i), around })
    }
    return out
  }
  const seamless = (jumps) => jumps.every((j) => j.px <= Math.max(6, j.around * 2.5))

  await page.goto(URL)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  note(await page.evaluate(() => typeof window.__markerSurvey === 'object'), `${size.name}: the survey's hook is there`)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  if (!entered) { note(false, `${size.name}: TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(4000)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const at = t.useTerrain.getState().inventory.hotbar.indexOf(db.MARKER_ID)
    if (at >= 0) t.useTerrain.getState().selectSlot(at)
  })
  await page.waitForTimeout(2500)
  // A little down, so the first-person frame shows ground and the way out reads.
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 10) })
  await page.waitForTimeout(1500)

  // First person, before the card: home, as the survey must bring it back.
  const home = await probe()
  await shot('0-first-person')
  note(!home.active && home.scale === 0, `${size.name}: first person at 2^${home.scale} before the card`)
  await page.evaluate((n) => { window.__markerSurvey.slow(n); window.__markerSurvey.trace(true) }, SLOW)

  // PLACE's card, two cells ahead on the floor, as region-marker-shots.mjs opens it: the card starts the survey on the Grid.
  const begun = await page.evaluate(async (ahead) => {
    const t = await import('/src/store/useTerrain.ts')
    const m = await import('/src/store/useMarkers.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    const f = walkLookDirection().forward
    const len = Math.hypot(f.x, f.z) || 1
    const fx = len > 0.05 ? f.x / len : 1, fz = len > 0.05 ? f.z / len : 0
    const o = s.world.origin
    const cell = { x: o.x + BigInt(Math.round(w[0] + fx * ahead)), y: o.y + BigInt(w[1] - 1), z: o.z + BigInt(Math.round(w[2] + fz * ahead)) }
    return m.beginMarkerPlacing(cell, s.plane, t.headNow(), db.markersHeld(t.useTerrain.getState().inventory)) ?? 'open'
  }, 2)
  await page.waitForTimeout(900)
  note(begun === 'open' && (await page.locator('.markerplace').count()) === 1, `${size.name}: the card ${begun}`)
  const opening = await strip('open', 2500 * SLOW, (p) => p.settled)
  note(opening.length > 3 && opening.at(-1).tier === 12, `${size.name}: the card opened the survey on the Grid (${opening.length} frames)`)

  const begin = (tier) => page.evaluate(async (tier) => {
    const t = await import('/src/store/useTerrain.ts')
    window.__markerSurvey.beginSurvey(tier, t.headNow(), t.terrainSession.plane)
  }, tier)

  let prevScale = 0
  for (const tier of TIERS) {
    await page.evaluate(() => window.__markerSurvey.trace(true))
    await begin(tier)
    const frames = await strip(`t${tier}`, 3200 * SLOW, (p) => p.settled)
    const trace = await page.evaluate(() => window.__markerSurvey.traced())
    await page.waitForTimeout(400)
    const p = await probe()
    await shot(`t${tier}-settled`)
    const jumps = stepJumps(trace)
    writeFileSync(`${OUT}/${size.name}-t${tier}-frames.json`, JSON.stringify({ frames, jumps, trace }, null, 1))
    note(p.settled && p.tier === tier, `${size.name}: h${tier} settled at 2^${p.scale}, ${Math.round(p.gibsons)} g out, ${frames.length} frames`)
    note(frames.every((f) => f.card) && p.card, `${size.name}: h${tier} the card stayed up`)
    note(p.scale >= Math.max(0, tier - 8) && p.scale <= tier, `${size.name}: h${tier} the scale 2^${p.scale} is in reach of the tier`)
    note(seamless(jumps), `${size.name}: h${tier} seamless 2^x steps: ${jumps.map((j) => `${j.from}->${j.to} ${j.px.toFixed(1)}px (around ${j.around.toFixed(1)})`).join(', ') || 'none'} over ${trace.length} drawn frames`)
    const steps = frames.map((f) => f.scale).filter((s, i, a) => i === 0 || s !== a[i - 1])
    note(steps.every((s, i) => i === 0 || Math.abs(s - steps[i - 1]) <= 8), `${size.name}: h${tier} the 2^x scale went ${prevScale} -> ${steps.join(' -> ')}`)
    prevScale = p.scale
  }

  // Turned round mid-move: Sector, then Chunk 0.7 s (of survey time) in.
  await begin(12)
  await page.waitForFunction(() => window.__markerSurvey.state().settled, null, { timeout: 8000 * SLOW }).catch(() => {})
  await page.evaluate(() => window.__markerSurvey.trace(true))
  await begin(30)
  await page.waitForTimeout(700 * SLOW)
  await begin(5)
  const turn = await strip('turn-30-to-5', 3200 * SLOW, (p) => p.settled)
  const turnJumps = stepJumps(await page.evaluate(() => window.__markerSurvey.traced()))
  note(seamless(turnJumps), `${size.name}: turned round mid-move, seamless steps (${turnJumps.length})`)
  const tp = await probe()
  await shot('turn-settled')
  note(tp.settled && tp.tier === 5, `${size.name}: Sector then Chunk mid-move settles on Chunk at 2^${tp.scale} (${turn.length} frames)`)

  // The card's close (its ✕ and Escape call this): home again, as it was.
  await page.evaluate(() => window.__markerSurvey.trace(true))
  await page.evaluate(async () => (await import('/src/store/useMarkers.ts')).cancelMarkerPlacing())
  const back = await strip('cancel', 3600 * SLOW, (p) => !p.active)
  const backJumps = stepJumps(await page.evaluate(() => window.__markerSurvey.traced()))
  note(seamless(backJumps), `${size.name}: home, seamless steps (${backJumps.length})`)
  await page.waitForTimeout(500)
  const h = await probe()
  await shot('cancel-home')
  const moved = home.pos && h.pos ? Math.hypot(h.pos[0] - home.pos[0], h.pos[1] - home.pos[1], h.pos[2] - home.pos[2]) : Infinity
  const turned = home.quat && h.quat ? 2 * Math.acos(Math.min(1, Math.abs(home.quat.reduce((s, q, i) => s + q * h.quat[i], 0)))) * 180 / Math.PI : Infinity
  note(!h.active && h.scale === home.scale && h.walking && !h.card, `${size.name}: home: survey cleared ${!h.active}, 2^${h.scale} (was 2^${home.scale}), walking ${h.walking}, card shut ${!h.card} (${back.length} frames)`)
  note(moved < 0.05 && turned < 0.5, `${size.name}: home where it was: moved ${moved.toFixed(4)} cells, turned ${turned.toFixed(3)} degrees`)

  if (errors.length) note(false, `${size.name}: page errors: ${[...new Set(errors)].join('; ')}`)
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
