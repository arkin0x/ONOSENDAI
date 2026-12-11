/**
 * rare-sfx-probe.mjs: proof of the rare-block mining sounds (owner,
 * 2026-12-11: "special sounds for mining rare blocks"; lib/sfxFiles.ts
 * RARE_TIERS) in the real app, after scripts/block-sfx-probe.mjs. Headless
 * audio cannot be heard, so every `sfx.play` is logged (its name, whether
 * the gates let it out) and every recording actually started on the one
 * audio context is counted (AudioBufferSourceNode.start, with its buffer's
 * length, which tells a rare tier's file from a mine clink's).
 *
 * Runs, in one page, LOCAL with a fresh key:
 *   0. the page loaded, TERRAIN not open: no rare file fetched;
 *   1. TERRAIN open: the rare files fetched;
 *   2. each tier, Glowcore to Genesis shard: a block of that kind of your
 *      own, mined: its own sound let out, one recording started, the length
 *      of its file, and no mine clink;
 *   3. a common block mined: one mine clink, as before;
 *   4. MUTE ALL, Sound effects off, TV on: a Genesis shard mined, nothing
 *      started.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every
 * socket is answered here (EOSE to a REQ, nothing else), LOCAL is set before
 * load, and the run fails if any EVENT is sent on a socket.
 *
 * Usage: start the dev server (npx vite --port 5287), then
 *   node scripts/rare-sfx-probe.mjs [http://localhost:5287/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5287/'
const OUT = process.argv[3] ?? '/tmp/rare-sfx-probe'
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
const rareFetched = []
page.on('request', (r) => { if (/\/audio\/blocks\/rare-/.test(r.url())) rareFetched.push(r.url().split('/').pop()) })
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.addInitScript(() => {
  window.__started = []
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...a) { window.__started.push({ t: Math.round(performance.now()), dur: +(this.buffer?.duration ?? 0).toFixed(3), rate: +this.playbackRate.value.toFixed(3), phase: window.__phase ?? '' }); return start.apply(this, a) }
})
await page.goto(URL)
await page.waitForTimeout(9000)
let bad = 0
const expect = (what, ok) => { if (!ok) { bad++; console.log(`FAIL: ${what}`) } else console.log(`ok: ${what}`) }
const results = {}
// 0. The page loaded, before anything opens TERRAIN (here a newcomer graduated, or WALK, opens it): no rare file fetched.
const before = await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().active)
results['0 loaded'] = { terrain: before, rareFetched: rareFetched.length }
expect('page loaded, TERRAIN not open: no rare file fetched', !before && rareFetched.length === 0)

await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  const wc = await import('/src/store/whatChanged.ts')
  const { kvSet } = await import('/src/lib/kvStore.ts')
  const me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
  kvSet(wc.CHANGED_PREFIX + me, '1')
  wc.markHint('view'); wc.markHint('hop')
})
await page.waitForTimeout(800)
await page.evaluate(async () => {
  const { sfx } = await import('/src/lib/sfx.ts')
  window.__sfxTrace = []
  const play = sfx.play
  sfx.play = (name, strength, now) => {
    const ret = play(name, strength, now)
    window.__sfxTrace.push({ t: Math.round(performance.now()), name, letOut: ret, phase: window.__phase ?? '' })
    return ret
  }
})
// 1. TERRAIN open.
const entered = await page.evaluate(async () => {
  window.__phase = '1 terrain'
  await (await import('/src/store/padMode.ts')).enterTerrainMode()
  const t = await import('/src/store/useTerrain.ts')
  if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  await t.syncTerrain()
  for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
  t.useTerrain.setState({ hint: 3 })
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  return t.useTerrain.getState().active && !!t.terrainSession
})
if (!entered) { console.log('TERRAIN did not open'); process.exit(1) }
await page.waitForTimeout(3000)
const { RARE_FILES, RARE_TIERS } = await page.evaluate(async () => { const m = await import('/src/lib/sfxFiles.ts'); return { RARE_FILES: m.RARE_FILES, RARE_TIERS: m.RARE_TIERS } })
const rareCount = Object.values(RARE_FILES).flat().length
results['1 terrain'] = { rareFetched: new Set(rareFetched).size }
expect(`TERRAIN open: every rare file fetched (${new Set(rareFetched).size} of ${rareCount})`, new Set(rareFetched).size === rareCount)
await page.evaluate(() => { const later = [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? '')); later?.click() })

// A solid cell in reach with open air above, made a block of `id` of your own, then mined by TERRAIN's own mine.
const mineAs = (id) => page.evaluate(async (id) => {
  const t = await import('/src/store/useTerrain.ts')
  const { EMPTY } = await import('/src/lib/terrain/blocks.ts')
  const s = t.terrainSession
  const w = t.offsetOf(s, t.headNow())
  let cell = null
  for (let r = 1; r <= 4 && !cell; r++) for (let dy = -3; dy <= 1 && !cell; dy++) for (let dz = -r; dz <= r && !cell; dz++) for (let dx = -r; dx <= r && !cell; dx++) {
    const c = [w[0] + dx, w[1] + dy, w[2] + dz]
    if (s.world.blockCs(...c) !== EMPTY && s.world.blockCs(c[0], c[1] - 1, c[2]) !== EMPTY && t.cellInReach(s, c) && !(dx === 0 && dz === 0)) cell = c
  }
  if (!cell) return { cell: null }
  if (id !== null) {
    // A block of that kind of your own, by TERRAIN's own way, sounds kept out of the trace: the ground there mined, the
    // kind carried, chosen and placed back on the block under it.
    const phase = window.__phase
    window.__phase = 'setup'
    const st = t.useTerrain.getState()
    st.mine({ cell, normal: [0, 1, 0], distance: 1 })
    st.carry(id, 1)
    st.assignSlot(id, 2)
    st.selectSlot(2)
    const placed = st.place({ cell: [cell[0], cell[1] - 1, cell[2]], normal: [0, 1, 0], distance: 1 })
    await new Promise((r) => setTimeout(r, 120))
    window.__phase = phase
    if (!placed || s.world.blockCs(...cell) !== id) return { cell, set: false }
  }
  const kind = s.world.blockCs(...cell)
  const before = t.useTerrain.getState().inventory.counts[kind] ?? 0
  const mined = t.useTerrain.getState().mine({ cell, normal: [0, 1, 0], distance: 1 })
  return { cell, kind, mined, carried: (t.useTerrain.getState().inventory.counts[kind] ?? 0) - before }
}, id)
const inPhase = (name) => page.evaluate((n) => ({ trace: window.__sfxTrace.filter((r) => r.phase === n), started: window.__started.filter((r) => r.phase === n) }), name)

const setPhase = (name) => page.evaluate((n) => { window.__phase = n }, name)

// The file lengths, to know a tier's recording from a clink's when started.
const lengths = await page.evaluate(async (names) => {
  const { audioContext } = await import('/src/lib/audioContext.ts')
  const ac = audioContext()
  const out = {}
  for (const n of names) { const b = await (await fetch(`/audio/blocks/${n}.mp3`)).arrayBuffer(); out[n] = +(await ac.decodeAudioData(b)).duration.toFixed(3) }
  return out
}, [...Object.values(RARE_FILES).flat(), 'mine-1', 'mine-2', 'mine-3', 'mine-4'])
const mineLens = ['mine-1', 'mine-2', 'mine-3', 'mine-4'].map((n) => lengths[n])

// 2. Each tier.
for (const tier of RARE_TIERS) {
  const name = `2 ${tier.name}`
  await setPhase(name)
  const r = await mineAs(tier.id)
  await page.waitForTimeout(250)
  const { trace, started } = await inPhase(name)
  const own = RARE_FILES[tier.sound].map((n) => lengths[n])
  results[name] = { ...r, asked: trace.map((x) => `${x.name}${x.letOut ? '' : ' (kept quiet)'}`), started: started.map((s) => s.dur) }
  expect(`${tier.name}: mined and carried; its own sound let out once, no mine clink; one recording, its own (${started.map((s) => s.dur).join(', ')} s)`,
    r.mined && r.carried === 1 && trace.length === 1 && trace[0].name === tier.sound && trace[0].letOut && started.length === 1 && own.includes(started[0].dur))
}

// 3. A common block.
await setPhase('3 common')
const common = await mineAs(null)
await page.waitForTimeout(250)
{
  const { trace, started } = await inPhase('3 common')
  results['3 common'] = { ...common, asked: trace.map((x) => x.name), started: started.map((s) => s.dur) }
  expect(`a common block (kind ${common.kind}): one mine clink, as before`, common.mined && trace.length === 1 && trace[0].name === 'mine' && started.length === 1 && mineLens.includes(started[0].dur))
}

// 4. The gates.
for (const [name, on, off] of [
  ['4 MUTE ALL', async () => { (await import('/src/store/useSoundMutes.ts')).useSoundMutes.setState({ master: true }) }, async () => { (await import('/src/store/useSoundMutes.ts')).useSoundMutes.setState({ master: false }) }],
  ['4 Sound effects off', async () => { (await import('/src/store/sfxSwitch.ts')).setSfxOn(false) }, async () => { (await import('/src/store/sfxSwitch.ts')).setSfxOn(true) }],
  ['4 TV on', async () => { (await import('/src/store/tvOn.ts')).setTvOn(true) }, async () => { (await import('/src/store/tvOn.ts')).setTvOn(false) }],
]) {
  await setPhase(name)
  await page.evaluate(on)
  const r = await mineAs(197)
  await page.waitForTimeout(250)
  const { trace, started } = await inPhase(name)
  await page.evaluate(off)
  results[name] = { ...r, asked: trace.map((x) => `${x.name}${x.letOut ? '' : ' (kept quiet)'}`), started: started.length }
  expect(`${name}: a Genesis shard mined, kept quiet, nothing started`, r.mined && trace.every((x) => !x.letOut) && started.length === 0)
}

writeFileSync(`${OUT}/rare-sfx-trace.json`, JSON.stringify({ results, lengths, rareFetched, eventsSent }, null, 1))
console.log(JSON.stringify(results, null, 1))
expect('no EVENT sent on any socket', eventsSent === 0)
await browser.close()
console.log(bad ? `${bad} problem(s)` : 'rare sfx probe: all clear')
process.exit(bad ? 1 : 0)
