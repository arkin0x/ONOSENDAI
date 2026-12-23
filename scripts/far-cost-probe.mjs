/**
 * far-cost-probe.mjs: what Far terrain and the nebulas' further levels cost on a phone-sized screen (390x844), beside
 * the same view with them off (`?far=0`, which is everything as it was before them), standing still and walking, over
 * open ground and in a town; and that the default falls back by itself when the frames stay slow
 * (terrain/farTerrain.ts farFallBack).
 *
 * LOCAL only, as far-terrain-probe.mjs: a throwaway identity, every non-localhost request refused, every socket
 * answered here, so nothing reaches a relay. Generated ground, marked surveyed in the page's memory:
 *   open: everything within 2 chunks of you and a third of the chunks out to 14, as a lone surveyor's country.
 *   town: every chunk out to 10, one beside the other, which fills the phone's cap on rectangles.
 *
 * This machine draws in SOFTWARE. Its frame times say which is slower and by what share, never what a phone's GPU
 * does: the draw calls, triangles and bytes are exact, the milliseconds are not a phone's.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/far-cost-probe.mjs http://localhost:5392/ <out dir>
 *   ONLY=open-0,town-8,fall for some of them.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'


const URL = process.argv[2] ?? 'http://localhost:5392/'
const OUT = process.argv[3] ?? 'far-cost'
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean)
mkdirSync(OUT, { recursive: true })
const rows = []
let bad = 0

async function open(browser, LABEL, query, view = { width: 390, height: 844 }, scale = 2) {
  const ctx = await browser.newContext({ viewport: view, deviceScaleFactor: scale, isMobile: true, hasTouch: true })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  let sent = 0
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m
      try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
      else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id, true, ''])) }
    })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${LABEL} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}${query}`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  await page.evaluate(async () => {
    const { coordPlace } = await import('/src/lib/coordRoute.ts')
    const { BLOCK_101_ROOT } = await import('/src/demo/script.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const { position, plane } = coordPlace(BLOCK_101_ROOT)
    const p = { x: position.x, y: (position.y & ~31n) + 6n, z: position.z }
    cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: 0, plane, anchorPlane: plane, headPlane: plane })
  })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  for (let i = 0; i < 40 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  return { ctx, page, sent: () => sent }
}

/** Mark ground surveyed round you: `town` every chunk out to 10, else the near ones and a third out to 14. */
async function lay(page, town) {
  return page.evaluate(async (town) => {
    const t = await import('/src/store/useTerrain.ts')
    const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const s = t.terrainSession
    if (!s) return { error: 'no field' }
    const at = t.headNow()
    const c = chunkOf(at.x, at.y, at.z, cs.plane)
    const R = town ? 10 : 14
    let n = 0
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const near = Math.abs(dx) <= 2 && Math.abs(dz) <= 2
      if (!town && !near && ((dx + 17) * 73 + (dz + 19) * 151) % 97 % 3 !== 0) continue
      const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n, z: c.z + 32n * BigInt(dz), plane: cs.plane })
      s.surveyedKeys.add(key)
      s.revisions.set(key, { revision: 5, surveyed: 1 })
      n++
    }
    s.version++
    await t.syncTerrain()
    return { chunks: n }
  }, town)
}

const stats = (page) => page.evaluate(async () => {
  const f = await import('/src/terrain/farTerrain.ts')
  const b = await import('/src/store/farBuild.ts')
  const t = await import('/src/store/useTerrain.ts')
  let full = 0, puffs = 0
  window.__scene?.traverse((o) => {
    if (o.name?.startsWith('terrain-chunk-') && o.name !== 'terrain-chunk-wall' && o.visible) full++
    if (/nebula/i.test(o.name ?? '') && o.visible && o.geometry) puffs += o.isInstancedMesh ? o.count : (o.geometry.instanceCount && Number.isFinite(o.geometry.instanceCount) ? o.geometry.instanceCount : 0)
  })
  return { reach: f.farReach(), fell: f.farFell(), levels: f.nebulaExtraLevels(), chunks: f.farStats.chunks, quads: f.farStats.quads, bytes: f.farStats.bytes, pickMs: f.farStats.buildMs, missing: f.farStats.missing, waiting: b.farBuildStats.waiting, building: t.terrainSession?.building.size ?? 0, full, puffs }
})

/** `ms` of frames, the view kept awake so every one is drawn: the gaps between drawn frames, and what each drew. */
async function frames(page, ms) {
  return page.evaluate(async (ms) => {
    const gl = window.__gl
    if (!gl) return { error: 'no renderer on window' }
    const auto = gl.info.autoReset
    gl.info.autoReset = false
    const gaps = [], calls = [], tris = []
    let last = NaN, frame = gl.info.render.frame
    const t0 = performance.now()
    await new Promise((done) => {
      const tick = (t) => {
        window.dispatchEvent(new Event('pointermove'))
        if (gl.info.render.frame !== frame) {
          frame = gl.info.render.frame
          if (!Number.isNaN(last)) { gaps.push(t - last); calls.push(gl.info.render.calls); tris.push(gl.info.render.triangles) }
          last = t
          gl.info.reset()
          frame = gl.info.render.frame
        }
        if (t - t0 < ms) requestAnimationFrame(tick); else done()
      }
      requestAnimationFrame(tick)
    })
    gl.info.autoReset = auto
    const mid = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN }
    const top = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length * 0.95)] : NaN }
    return { n: gaps.length, ms: Math.round(mid(gaps) * 10) / 10, p95: Math.round(top(gaps) * 10) / 10, calls: mid(calls), triangles: mid(tris), ratio: gl.getPixelRatio() }
  }, ms)
}

const where = (page) => page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const h = t.headNow(); return [Number(h.x & 0xffffn), Number(h.z & 0xffffn)] })

async function settle(page, far) {
  let s = await stats(page)
  for (let i = 0; i < 150; i++) {
    await page.waitForTimeout(2000)
    s = await stats(page)
    if (s.waiting === 0 && s.missing === 0 && s.building === 0 && (far === 0 || s.chunks > 0 || i > 20)) return s
  }
  console.log('NOT settled in 5 min'); bad++
  return s
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const ground of ['open', 'town']) for (const far of [0, 8]) {
    const LABEL = `${ground}-${far}`
    if (ONLY.length && !ONLY.includes(LABEL)) continue
    const { ctx, page, sent } = await open(browser, LABEL, `?far=${far}`)
    const laid = await lay(page, ground === 'town')
    const s = await settle(page, far)
    // Level with the ground, so the far ground is in the picture and in the cost.
    await page.evaluate(async () => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.pitch = -0.12; ti.yaw = 0.6 })
    // The resolution governor steps down on slow frames: let it finish, so both sides are measured at the same ratio.
    await frames(page, 25_000)
    const still = await frames(page, 12_000)
    await page.screenshot({ path: `${OUT}/${LABEL}.png` })
    const from = await where(page)
    await page.keyboard.down('w')
    const walk = await frames(page, 12_000)
    await page.keyboard.up('w')
    const to = await where(page)
    const after = await stats(page)
    const moved = Math.hypot(to[0] - from[0], to[1] - from[1])
    rows.push({ LABEL, laid: laid.chunks, ...s, still, walk, moved, pickWalk: after.pickMs })
    console.log(`${LABEL}: laid ${laid.chunks} chunks; reach ${s.reach}, nebula levels +${s.levels}, full chunks ${s.full}, copies ${s.chunks} (${s.quads} rectangles, ${(s.bytes / 1024).toFixed(0)} KB), pick ${s.pickMs.toFixed(1)} ms`)
    console.log(`${LABEL}: standing ${JSON.stringify(still)}`)
    console.log(`${LABEL}: walking  ${JSON.stringify(walk)} moved ${moved.toFixed(1)} blocks, last pick ${after.pickMs.toFixed(1)} ms`)
    console.log(`${LABEL}: events answered at the socket (none reached a relay): ${sent()}`)
    if (still.error || walk.error || !(still.n > 5) || !(walk.n > 5)) { console.log(`${LABEL}: PROBLEM: not enough frames measured`); bad++ }
    if (!(moved > 1)) { console.log(`${LABEL}: PROBLEM: the walk did not move`); bad++ }
    if (far > 0 && !(s.chunks > 0)) { console.log(`${LABEL}: PROBLEM: no copies drawn`); bad++ }
    if (far === 0 && s.chunks !== 0) { console.log(`${LABEL}: PROBLEM: copies drawn with Far terrain off`); bad++ }
    await ctx.close()
  }
  // The default by itself: no `?far`, nothing kept, frames that stay slow. The governor reads frames of 28 to 250 ms
  // (scene/renderBudget.ts SLOW_MS, GAP_MS), so the view is made small and the page's thread slowed until this
  // machine's frames are in that band, as a weak phone's are.
  if (!ONLY.length || ONLY.includes('fall')) {
    const LABEL = 'fall'
    const { ctx, page } = await open(browser, LABEL, '', { width: 240, height: 400 }, 1)
    await lay(page, true)
    await page.keyboard.down('w')
    let f = await frames(page, 4000)
    let rate = 1
    const cdp = await ctx.newCDPSession(page)
    for (let i = 0; i < 4 && f.ms < 45; i++) {
      rate = Math.min(20, Math.ceil(rate * Math.max(1.5, 60 / Math.max(1, f.ms))))
      await cdp.send('Emulation.setCPUThrottlingRate', { rate })
      f = await frames(page, 4000)
    }
    console.log(`${LABEL}: frames ${f.ms} ms (95th ${f.p95}) at 240x400, the page's thread slowed ${rate} times`)
    const readable = f.ms > 34 && f.p95 < 240
    const seen = []
    let s = await stats(page)
    seen.push(`0 s: ${s.reach} chunks`)
    const t0 = Date.now()
    for (let i = 0; i < 30 && s.reach > 0; i++) {
      f = await frames(page, 3000)
      const n = await stats(page)
      if (n.reach !== s.reach) seen.push(`${((Date.now() - t0) / 1000).toFixed(0)} s: ${n.reach} chunks (frames ${f.ms} ms at ratio ${f.ratio})`)
      s = n
    }
    await page.keyboard.up('w')
    console.log(`${LABEL}: the default reach, walking with slow frames: ${seen.join(', ')}; fell back ${s.fell} times, nebula levels +${s.levels}, copies drawn ${s.chunks}`)
    const kept = await page.evaluate(() => localStorage.getItem('onosendai:far-terrain'))
    if (kept !== null) { console.log(`${LABEL}: PROBLEM: the fall-back was kept on the device (${kept})`); bad++ }
    if (s.reach === 0 && s.fell === 2) console.log(`${LABEL}: FELL BACK BY ITSELF`)
    else if (readable) { console.log(`${LABEL}: PROBLEM: frames were slow and readable, and the default did not fall back to off`); bad++ }
    else console.log(`${LABEL}: NOT PROVEN HERE: this machine's frames were outside what the governor reads (28 to 250 ms)`)
    await page.screenshot({ path: `${OUT}/${LABEL}.png` })
    await ctx.close()
  }
  const by = Object.fromEntries(rows.map((r) => [r.LABEL, r]))
  for (const ground of ['open', 'town']) {
    const a = by[`${ground}-0`], b = by[`${ground}-8`]
    if (!a || !b) continue
    for (const how of ['still', 'walk']) {
      const x = a[how], y = b[how]
      console.log(`COST ${ground} ${how}: off ${x.ms} ms (95th ${x.p95}), ${x.calls} draws, ${x.triangles} triangles, ratio ${x.ratio} | 8 chunks ${y.ms} ms (95th ${y.p95}), ${y.calls} draws, ${y.triangles} triangles, ratio ${y.ratio} | ${(100 * (y.ms / x.ms - 1)).toFixed(0)}% frame time, +${y.calls - x.calls} draws, +${y.triangles - x.triangles} triangles`)
    }
  }
  console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
} finally {
  await browser.close()
}
process.exit(bad ? 1 : 0)
