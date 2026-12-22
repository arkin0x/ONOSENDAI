/**
 * far-terrain-probe.mjs: terrain far away as simplified copies
 * (terrain/farTerrain.ts; owner, 2026-12-21: "we don't lose ourselves after
 * only 3 chunks of travel"): what is drawn, what it costs, and the picture,
 * with Far terrain off and on.
 *
 * LOCAL only: a throwaway identity, every non-localhost request refused,
 * every socket answered here, so nothing reaches a relay. It lands at block
 * 101's port and marks a country of chunks as surveyed in the page's memory
 * (generated ground, the app's own generator): everything within 2 chunks of
 * you, and a scatter of a third of the chunks out to 14, one layer under you.
 *
 * It reports the copies drawn, their rectangles and triangles, the one draw
 * call, the bytes, how long the pick took, and how long the background took
 * to make the copies of chunks the field never held. This machine draws in
 * software, so frame times are not reported.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   PHONE=1 FAR=8 node scripts/far-terrain-probe.mjs http://localhost:5392/ <out dir> <label>
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5392/'
const OUT = process.argv[3] ?? 'far-terrain'
const LABEL = process.argv[4] ?? 'shot'
const PHONE = process.env.PHONE === '1'
const FAR = Number(process.env.FAR ?? 16)
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const ctx = await browser.newContext(PHONE
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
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
  page.on('console', (m) => { if (m.type() === 'error' && /shader|program|GLSL|WebGL/i.test(m.text())) console.log(`${LABEL} console: ${m.text().slice(0, 600)}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?far=${FAR}`)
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
  const t0 = Date.now()
  const laid = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const s = t.terrainSession
    if (!s) return { error: 'no field' }
    const at = t.headNow()
    const c = chunkOf(at.x, at.y, at.z, cs.plane)
    let n = 0
    for (let dz = -14; dz <= 14; dz++) for (let dx = -14; dx <= 14; dx++) {
      const near = Math.abs(dx) <= 2 && Math.abs(dz) <= 2
      if (!near && ((dx + 17) * 73 + (dz + 19) * 151) % 97 % 3 !== 0) continue
      const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n, z: c.z + 32n * BigInt(dz), plane: cs.plane })
      s.surveyedKeys.add(key)
      s.revisions.set(key, { revision: 5, surveyed: 1 })
      n++
    }
    s.version++
    await t.syncTerrain()
    return { chunks: n, ring: (await import('/src/terrain/fieldRing.ts')).fieldRing(), far: (await import('/src/terrain/farTerrain.ts')).farReach() }
  })
  console.log(`${LABEL}: laid ${JSON.stringify(laid)}`)
  const stats = () => page.evaluate(async () => {
    const f = await import('/src/terrain/farTerrain.ts')
    const b = await import('/src/store/farBuild.ts')
    const t = await import('/src/store/useTerrain.ts')
    let draws = 0, boxes = 0, full = 0
    window.__scene?.traverse((o) => {
      if (o.name === 'terrain-far' && o.visible && o.parent?.visible) draws++
      if (o.name === 'terrain-far-cubes' && o.isInstancedMesh) boxes = o.count
      if (o.name?.startsWith('terrain-chunk-') && o.name !== 'terrain-chunk-wall' && o.visible) full++
    })
    return { ...f.farStats, made: b.farBuildStats.made, failed: b.farBuildStats.failed, makeMs: Math.round(b.farBuildStats.ms), waiting: b.farBuildStats.waiting, draws, boxes, full, building: t.terrainSession?.building.size ?? 0, worldChunks: t.terrainSession?.world.chunks.size ?? 0 }
  })
  // Until the background has nothing left to make and the field nothing to build, 4 minutes at most.
  let s = await stats(), settledAt = null
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(2000)
    s = await stats()
    if (s.waiting === 0 && s.missing === 0 && s.building === 0 && (FAR === 0 || s.chunks > 0 || i > 20)) { settledAt = Date.now(); break }
  }
  console.log(`${LABEL}: ${settledAt ? `settled in ${((settledAt - t0) / 1000).toFixed(0)} s` : 'NOT settled in 4 min'}: ${JSON.stringify(s)}`)
  if (s.made) console.log(`${LABEL}: the background made ${s.made} copies in ${s.makeMs} ms of its own time, ${(s.makeMs / s.made).toFixed(0)} ms each (software GL and a loaded machine: slower than a desktop)`)
  await page.waitForTimeout(3000)
  await page.screenshot({ path: `${OUT}/${LABEL}.png` })
  // Looking along the ground toward the horizon: the look turned level.
  await page.evaluate(async () => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.pitch = -0.12; ti.yaw = 0.6 })
  await page.waitForTimeout(4000)
  await page.screenshot({ path: `${OUT}/${LABEL}-level.png` })
  // A flight: 12 chunks along +X, one chunk a step, and what each crossing wrote (only what changed, unless it packs).
  const flight = []
  for (let i = 0; i < 12; i++) {
    await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const p = { ...cs.getState().position }
      p.x += 32n
      cs.setState({ position: p, cursor: { ...p }, anchor: { ...p } })
    })
    await page.waitForTimeout(2500)
    const f = await stats()
    flight.push(`${f.written}/${f.quads} in ${f.buildMs.toFixed(1)} ms`)
  }
  const end = await stats()
  console.log(`${LABEL}: a flight of 12 chunks, rectangles written of those drawn at the last pick after each crossing: ${flight.join(', ')}; ${end.whole} of ${end.picks} picks wrote everything afresh; draws ${end.draws}, boxes ${end.boxes}`)
  await page.screenshot({ path: `${OUT}/${LABEL}-after-flight.png` })
  console.log(`${LABEL}: events answered at the socket (none reached a relay): ${sent}`)
} finally {
  await browser.close()
}
