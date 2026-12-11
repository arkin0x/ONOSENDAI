/**
 * block-sfx-probe.mjs: proof of the block and footstep sounds (owner item
 * #35, 2026-12-09; lib/sfxFiles.ts, store/footsteps.ts) in the real app.
 * Headless audio cannot be heard, so every `sfx.play` is logged (its name,
 * whether the gates let it out, the context's state) and every recording
 * actually started on the one audio context is counted
 * (AudioBufferSourceNode.start).
 *
 * Runs, in one page, LOCAL with a fresh key, TERRAIN open (WALK with it):
 *   1. walk under GRAVITY, fluid WALK, held W: footsteps at the pace;
 *   2. the same in step WALK: footsteps;
 *   3. walk with GRAVITY off (flying): none;
 *   4. a jump (in the air): none while airborne;
 *   5. a block mined and placed back: one mine, one place;
 *   6. MUTE ALL: mine asked for, kept quiet, nothing started;
 *   7. TV on: the same;
 *   8. out of WALK (HOP), the cursor moved: no footsteps.
 * Then a screenshot of TERRAIN at phone, tablet and desktop (no UI changes).
 *
 * Nothing reaches a relay: every non-localhost request is refused, every
 * socket is answered here (EOSE to a REQ, nothing else), LOCAL is set before
 * load, and the run fails if any EVENT is sent on a socket.
 *
 * Usage: start the dev server (npx vite --port 5251), then
 *   node scripts/block-sfx-probe.mjs [http://localhost:5251/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5251/'
const OUT = process.argv[3] ?? '/tmp/block-sfx-probe'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
let eventsSent = 0
await ctx.routeWebSocket(/.*/, (ws) => {
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
    if (m[0] === 'EVENT') eventsSent++
  })
})
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
// Every recording started on an audio context: when, and how long its buffer is.
await page.addInitScript(() => {
  window.__started = []
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...a) { window.__started.push({ t: Math.round(performance.now()), dur: +(this.buffer?.duration ?? 0).toFixed(3), rate: +this.playbackRate.value.toFixed(3) }); return start.apply(this, a) }
})
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  // The returning player's WHAT CHANGED card and its hints, seen: the walk's first events would bring them up over it.
  const wc = await import('/src/store/whatChanged.ts')
  const { kvSet } = await import('/src/lib/kvStore.ts')
  const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
  kvSet(wc.CHANGED_PREFIX + me, '1')
  wc.markHint('view'); wc.markHint('hop')
})
await page.waitForTimeout(800)
// The trace: every sfx.play, wrapped where every caller calls it (the `sfx` object).
await page.evaluate(async () => {
  const { sfx } = await import('/src/lib/sfx.ts')
  const { audioContext } = await import('/src/lib/audioContext.ts')
  const w = await import('/src/store/useWalk.ts')
  const c = (await import('/src/store/useCyberspace.ts')).useCyberspace
  window.__sfxTrace = []
  const play = sfx.play
  sfx.play = (name, strength, now) => {
    const ret = play(name, strength, now)
    window.__sfxTrace.push({ t: Math.round(performance.now()), name, letOut: ret, ctx: audioContext()?.state ?? 'none', walking: c.getState().walking, gravity: w.useWalk.getState().gravity, inAir: w.fallState() !== null, phase: window.__phase ?? '' })
    return ret
  }
})
const entered = await page.evaluate(async () => {
  await (await import('/src/store/padMode.ts')).enterTerrainMode()
  const t = await import('/src/store/useTerrain.ts')
  if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  await t.syncTerrain()
  return t.useTerrain.getState().active && !!t.terrainSession
})
if (!entered) { console.log('TERRAIN did not open'); process.exit(1) }
await page.waitForTimeout(3000)
await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
  t.useTerrain.setState({ hint: 3 })
  // Open ground round you, and a floor under it: a random spawn can stand in a pit or over nothing. Built with gravity
  // off (nothing falls meanwhile), by TERRAIN's own place, from blocks given for it.
  const s = t.terrainSession
  const w = t.offsetOf(s, t.headNow())
  const cells = []
  for (let y = 0; y <= 6; y++) for (let z = -10; z <= 10; z++) for (let x = -10; x <= 10; x++) cells.push([w[0] + x, w[1] + y, w[2] + z])
  t.useTerrain.getState().blast(cells)
  ;(await import('/src/store/airSwitch.ts')).setAirPlacing(true)
  const st = t.useTerrain.getState()
  st.carry(1, 600)
  st.assignSlot(1, 1)
  st.selectSlot(1)
  let laid = 0
  for (let z = -10; z <= 10; z++) for (let x = -10; x <= 10; x++) if (t.useTerrain.getState().place(null, { cell: [w[0] + x, w[1] - 1, w[2] + z], eye: null })) laid++
  window.__floor = { laid, at: w }
})
await page.evaluate(() => { const later = [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? '')); later?.click() })
await page.waitForTimeout(1500)
console.log('floor:', JSON.stringify(await page.evaluate(() => window.__floor)))

// Each phase starts with nothing over the scene: a card that came up meanwhile is dismissed.
const phase = (name) => page.evaluate(async (n) => {
  window.__phase = n
  const wc = await import('/src/store/whatChanged.ts')
  if (wc.useWhatChanged.getState().open) wc.useWhatChanged.getState().dismiss()
}, name)
const set = (code) => page.evaluate(code)
const trace = () => page.evaluate(() => ({ trace: window.__sfxTrace, started: window.__started }))
const counts = async (name) => {
  const { trace: tr } = await trace()
  const rows = tr.filter((r) => r.phase === name)
  const by = (n, letOut) => rows.filter((r) => r.name === n && (letOut === undefined || r.letOut === letOut)).length
  return { steps: by('step'), stepsLetOut: by('step', true), mine: by('mine'), mineLetOut: by('mine', true), place: by('place'), placeLetOut: by('place', true) }
}
// Held W, then held S for as long, so the walk stays in the cleared ground.
const walk = async (ms) => {
  const n = Math.max(2, Math.round(ms / 700))
  for (let i = 0; i < n; i++) { const key = i % 2 ? 'KeyS' : 'KeyW'; await page.keyboard.down(key); await page.waitForTimeout(450); await page.keyboard.up(key); await page.waitForTimeout(500) }
  await page.waitForTimeout(300)
}
// Step WALK: single presses.
const presses = async (n) => {
  for (let i = 0; i < n; i++) { const key = i < n / 2 ? 'KeyW' : 'KeyS'; await page.keyboard.down(key); await page.waitForTimeout(60); await page.keyboard.up(key); await page.waitForTimeout(450) }
  await page.waitForTimeout(500)
}
const results = {}
let bad = 0
const expect = (what, ok) => { if (!ok) { bad++; console.log(`FAIL: ${what}`) } else console.log(`ok: ${what}`) }

/** Where the walker is: its offset in the field, the first block below it, the fall, the switches. */
const where = (label) => page.evaluate(async (label) => {
  const t = await import('/src/store/useTerrain.ts')
  const w = await import('/src/store/useWalk.ts')
  const { EMPTY } = await import('/src/lib/terrain/blocks.ts')
  const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession
  const o = s ? t.offsetOf(s, t.headNow()) : null
  let below = null
  if (o) for (let d = 0; d < 40 && below === null; d++) if (s.world.blockCs(o[0], o[1] - d, o[2]) !== EMPTY) below = d
  const wi = await import('/src/store/walkInput.ts')
  const st = { label, inputOpen: wi.walkInputOpen(true), modal: (document.querySelector('[role=dialog], .modal')?.textContent ?? '').slice(0, 160) || null, active: document.activeElement?.tagName, offset: o, firstBlockBelow: below, walking: c.walking, scaleExp: c.scaleExp, gravity: w.useWalk.getState().gravity, falling: w.useWalk.getState().falling, fall: w.fallState() !== null, terrain: t.useTerrain.getState().active, message: t.useTerrain.getState().message }
  return st
}, label).then((st) => { console.log('where:', JSON.stringify(st)); return st })

const startedBefore = async () => (await trace()).started.length

// 1. fluid WALK under GRAVITY.
await set(async () => {
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true)
  const f = await import('/src/store/fluidSwitch.ts')
  f.useFluidWalk.setState({ on: true, paused: false })
})
await page.waitForTimeout(1500)
await phase('1 fluid walk, gravity on')
await where('1 fluid walk, gravity on')
let s0 = await startedBefore()
await walk(3000)
results['1 fluid walk, gravity on'] = { ...(await counts('1 fluid walk, gravity on')), started: (await startedBefore()) - s0 }
expect('fluid walk under gravity: footsteps', results['1 fluid walk, gravity on'].stepsLetOut >= 2)

// 2. step WALK under GRAVITY.
await set(async () => { (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: false }) })
await page.waitForTimeout(500)
await phase('2 step walk, gravity on')
await where('2 step walk, gravity on')
s0 = await startedBefore()
// The fluid walk's segments proved first: a step press waits behind them.
await page.waitForFunction(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk.getState(); return w.behind === 0 && !w.running && !w.open }, null, { timeout: 30_000, polling: 300 }).catch(() => console.log('walk still busy before the presses'))
const cur0 = await page.evaluate(async () => { const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().cursor; return [String(c.x % 1000n), String(c.y % 1000n), String(c.z % 1000n)] })
await presses(8)
const cur1 = await page.evaluate(async () => { const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().cursor; return [String(c.x % 1000n), String(c.y % 1000n), String(c.z % 1000n)] })
console.log('step walk cursor', JSON.stringify(cur0), '->', JSON.stringify(cur1))
results['2 step walk, gravity on'] = { ...(await counts('2 step walk, gravity on')), started: (await startedBefore()) - s0 }
expect('step walk under gravity: footsteps', results['2 step walk, gravity on'].stepsLetOut >= 2)

// 3. GRAVITY off: flying.
await set(async () => {
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  ;(await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false })
})
await page.waitForTimeout(800)
await phase('3 walk, gravity off')
await where('3 walk, gravity off')
await walk(2500)
results['3 walk, gravity off'] = await counts('3 walk, gravity off')
expect('gravity off (flying): no footsteps', results['3 walk, gravity off'].steps === 0)

// 4. a jump while walking: none while in the air (sampled each frame).
await set(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
await page.waitForTimeout(1500)
await phase('4 jump')
await where('4 jump')
await page.evaluate(async () => {
  const w = await import('/src/store/useWalk.ts')
  window.__airFrames = 0
  const loop = () => { if (window.__phase !== '4 jump') return; if (w.fallState() !== null) window.__airFrames++; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
})
await page.keyboard.down('KeyW')
await page.waitForTimeout(250)
await page.keyboard.press('Space')
await page.waitForTimeout(1200)
await page.keyboard.up('KeyW')
await page.waitForTimeout(600)
const jump = await page.evaluate(() => {
  const steps = window.__sfxTrace.filter((r) => r.phase === '4 jump' && r.name === 'step')
  return { airborneFrames: window.__airFrames, steps: steps.length, stepsInAir: steps.filter((r) => r.inAir).length }
})
results['4 jump'] = jump
expect('a jump: it left the ground, and no footstep while airborne', jump.airborneFrames > 0 && jump.stepsInAir === 0)

// 5. a block mined and placed back.
await phase('5 mine and place')
await where('5 mine and place')
s0 = await startedBefore()
const built = await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const { EMPTY } = await import('/src/lib/terrain/blocks.ts')
  const s = t.terrainSession
  const w = t.offsetOf(s, t.headNow())
  let cell = null
  for (let r = 1; r <= 4 && !cell; r++) for (let dy = -3; dy <= 0 && !cell; dy++) for (let dz = -r; dz <= r && !cell; dz++) for (let dx = -r; dx <= r && !cell; dx++) {
    const c = [w[0] + dx, w[1] + dy, w[2] + dz]
    if (s.world.blockCs(...c) !== EMPTY && s.world.blockCs(c[0], c[1] + 1, c[2]) === EMPTY && t.cellInReach(s, c)) cell = c
  }
  if (!cell) return { cell: null }
  const mined = t.useTerrain.getState().mine({ cell, normal: [0, 1, 0], distance: 1 })
  await new Promise((r) => setTimeout(r, 300))
  const inv = t.useTerrain.getState().inventory
  const slot = inv.hotbar.findIndex((h) => h > 0 && (inv.counts[h] ?? 0) > 0)
  if (slot >= 0) t.useTerrain.getState().selectSlot(slot)
  const placed = t.useTerrain.getState().place({ cell: [cell[0], cell[1] - 1, cell[2]], normal: [0, 1, 0], distance: 1 })
  return { cell, mined, placed, message: t.useTerrain.getState().message }
})
await page.waitForTimeout(500)
results['5 mine and place'] = { ...built, ...(await counts('5 mine and place')), started: (await startedBefore()) - s0 }
expect('a block mined: one mine let out', results['5 mine and place'].mineLetOut === 1)
expect('a block placed: one place let out', results['5 mine and place'].placeLetOut === 1)
expect('mine and place: two recordings started', results['5 mine and place'].started >= 2)

// 6 and 7. MUTE ALL, then TV on: a mine asked for, kept quiet.
for (const [name, on, off] of [
  ['6 MUTE ALL', async () => { (await import('/src/store/useSoundMutes.ts')).useSoundMutes.setState({ master: true }) }, async () => { (await import('/src/store/useSoundMutes.ts')).useSoundMutes.setState({ master: false }) }],
  ['7 TV on', async () => { (await import('/src/store/tvOn.ts')).setTvOn(true) }, async () => { (await import('/src/store/tvOn.ts')).setTvOn(false) }],
]) {
  await phase(name)
  await set(on)
  s0 = await startedBefore()
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const { EMPTY } = await import('/src/lib/terrain/blocks.ts')
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    for (let dy = -3; dy <= 0; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const c = [w[0] + dx, w[1] + dy, w[2] + dz]
      if (s.world.blockCs(...c) !== EMPTY && t.cellInReach(s, c) && !(dx === 0 && dz === 0)) { t.useTerrain.getState().mine({ cell: c, normal: [0, 1, 0], distance: 1 }); return }
    }
  })
  await walk(1200)
  results[name] = { ...(await counts(name)), started: (await startedBefore()) - s0 }
  await set(off)
  expect(`${name}: nothing let out, nothing started`, results[name].mineLetOut === 0 && results[name].stepsLetOut === 0 && results[name].started === 0)
}

// 8. out of WALK: HOP, the cursor moved.
await phase('8 HOP')
await where('8 HOP')
await page.evaluate(async () => {
  await (await import('/src/store/useTerrain.ts')).useTerrain.getState().exit()
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().exit()
  await new Promise((r) => setTimeout(r, 300))
  const c = (await import('/src/store/useCyberspace.ts')).useCyberspace
  for (let i = 0; i < 10; i++) { const cur = c.getState().cursor; c.setState({ cursor: { ...cur, x: cur.x + 1n } }); await new Promise((r) => setTimeout(r, 120)) }
})
await page.waitForTimeout(500)
results['8 HOP'] = { ...(await counts('8 HOP')), walking: await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().walking) }
expect('out of WALK (HOP): no footsteps', !results['8 HOP'].walking && results['8 HOP'].steps === 0)

const all = await trace()
writeFileSync(`${OUT}/sfx-trace.json`, JSON.stringify({ results, trace: all.trace, started: all.started, eventsSent }, null, 1))
console.log(JSON.stringify(results, null, 1))
expect('no EVENT sent on any socket', eventsSent === 0)
const wrong = all.trace.filter((r) => r.name === 'step' && (!r.walking || !r.gravity || r.inAir))
expect(`every footstep asked for in WALK, under GRAVITY, on the ground (${all.trace.filter((r) => r.name === 'step').length} asked)`, wrong.length === 0)

// Screenshots, back in TERRAIN: nothing on screen changed.
await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); await t.useTerrain.getState().enter() })
for (const [w, h] of [[390, 844], [1024, 768], [1440, 900]]) {
  await page.setViewportSize({ width: w, height: h })
  await page.waitForTimeout(2500)
  await page.screenshot({ path: `${OUT}/terrain-${w}x${h}.png`, timeout: 120_000 }).catch((e) => console.log(`screenshot ${w}x${h}: ${e.message.split('\n')[0]}`))
}
await browser.close()
console.log(bad ? `${bad} problem(s)` : 'block sfx probe: all clear')
process.exit(bad ? 1 : 0)
