/**
 * spawn-marker-near-shots.mjs - your own spawn marker in GO, from where you spawn and from 5, 15 and 40 gibsons off,
 * and in VIEW, as it was and as it is (scene/nearFade.ts, scene/SpawnMarker.tsx). LOCAL: a fresh key, every socket
 * answered here, every other host blocked; nothing is signed for a relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/spawn-marker-near-shots.mjs [http://127.0.0.1:5173/] [out dir] [1366|390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'spawn-marker-near-shots', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
// One key for every picture, so before and after stand at the same spawn.
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
let bad = 0
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [1366, 390]) for (const when of (process.env.ONLY ? [process.env.ONLY] : ['before', 'after'])) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1366, h: 600, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  // As it was: the marker's fade stood down with the eye on the avatar, as the lines' does.
  if (when === 'before') await page.route(/scene\/SpawnMarker\.tsx/, async (route) => {
    const r = await route.fetch(); const was = await r.text()
    const swaps = [['patchNearFade(shader, fade)', 'patchNearFade(shader, fade, lineFade.on)'], ['lineFade.on.value < 0.5 ? 1 : 0', '0'], ['const near = camera', 'const near = lineFade.on.value > 0.5 && camera']]
    let old = was
    for (const [a, b] of swaps) { if (!old.includes(a)) { console.log('as it was: not found', a); bad++ } old = old.split(a).join(b) }
    await route.fulfill({ response: r, body: old })
  })
  page.on('pageerror', (e) => console.log('page error', e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE/i.test(m.text())) { bad++; console.log('console', m.text().slice(0, 400)) } })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  })
  await page.waitForTimeout(1000)
  const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  // Stand at your own spawn point, at the finest zoom, and open GO.
  const spawn = await page.evaluate(async (pk) => {
    const { spawnPosition, spawnPlane } = await import('/src/scene/SpawnMarker.tsx')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const p = spawnPosition(pk); const plane = spawnPlane(pk)
    cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: 0, plane, anchorPlane: plane, headPlane: plane })
    return { x: String(p.x), y: String(p.y), z: String(p.z) }
  }, pk)
  await page.waitForTimeout(1500)
  const opened = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true }))
  // The field can take a while on a loaded machine.
  let field = false
  for (let i = 0; i < 40 && !field; i++) { field = await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession); if (!field) await page.waitForTimeout(1000) }
  await page.waitForTimeout(6000)
  console.log(W, when, 'field', field, await page.evaluate(() => document.querySelector('.terrainview')?.className ?? 'no terrainview'))
  /** What the scene holds now: the mode, the eye's distance from the marker in cells, where it is to the eye, how it is drawn. */
  const now = () => page.evaluate(async () => {
    const { lineFade } = await import('/src/scene/nearFade.ts')
    const mode = (await import('/src/store/padMode.ts')).currentPadMode()
    const walking = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().walking
    const scene = window.__scene; const camera = window.__camera
    const g = scene?.getObjectByName('spawn-marker')
    if (!g || !camera) return { mode, walking, gate: lineFade.on.value, marker: 'not drawn' }
    const c = g.getWorldPosition(g.position.clone()); const to = c.clone().sub(camera.position)
    const ahead = camera.getWorldDirection(c.clone()).dot(to.clone().normalize())
    const m = g.children[0]?.material
    const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput
    const r = (v) => v.toArray().map((n) => +n.toFixed(2))
    return { mode, walking, gate: lineFade.on.value, cells: +to.length().toFixed(2), ahead: +ahead.toFixed(2), seeThrough: !!m?.transparent, scale: g.scale.x, toMarker: r(to), looking: r(camera.getWorldDirection(c.clone())), yaw: +ti.yaw.toFixed(2), pitch: +ti.pitch.toFixed(2) }
  })
  const stand = async (d) => {
    await page.evaluate(async ([spawn, d]) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const p = { x: BigInt(spawn.x) + BigInt(d[0]), y: BigInt(spawn.y) + BigInt(d[1]), z: BigInt(spawn.z) + BigInt(d[2]) }
      cs.setState({ position: p, cursor: { ...p }, anchor: { ...p } })
    }, [spawn, d])
    await page.waitForTimeout(2500)
  }
  const shot = async (name) => {
    const s = await now()
    console.log(W, when, name, JSON.stringify(s))
    await page.screenshot({ timeout: 120000, path: `${OUT}/${size.w}x${size.h}-${name}-${when}.png` })
    return s
  }
  console.log(W, when, 'GO opened', opened, 'at', JSON.stringify(spawn))
  const inside = await shot('1-at-spawn')
  if (inside.mode !== 'terrain') { bad++; console.log('not in GO') }
  // The same place, looking down, up, behind and to the sides (cyberspace axes; it opens looking along +z).
  const look = (x, y, z) => page.evaluate(async (d) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: d[0], y: d[1], z: d[2] }), [x, y, z])
  for (const [name, x, y, z] of [['y-less', 0, -0.8, 0.6], ['y-more', 0, 0.8, 0.6], ['behind', 0, 0, -1], ['x-less', -0.8, 0, 0.6], ['x-more', 0.8, 0, 0.6]]) {
    await look(x, y, z); await page.waitForTimeout(1500)
    await shot(`1-at-spawn-${name}`)
  }
  await look(0, 0, 1); await page.waitForTimeout(1200)
  // Step back from it the way that leaves it straight ahead.
  let back = [0, 0, -1], best = -2
  for (const d of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
    await stand(d.map((v) => v * 15))
    const s = await now()
    if (typeof s.ahead === 'number' && s.ahead > best) { best = s.ahead; back = d }
  }
  console.log(W, when, 'stepping back along', JSON.stringify(back), 'marker ahead', best)
  for (const [k, n] of [[2, 5], [3, 15], [4, 40]]) {
    await stand(back.map((v) => v * n))
    await page.waitForTimeout(1500)
    await shot(`${k}-from-${n}`)
  }
  // Back to the spawn point, and out to VIEW.
  await stand([0, 0, 0])
  const back0 = await now()
  console.log(W, when, 'back at spawn', JSON.stringify(back0))
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).switchMode('view'))
  await page.waitForTimeout(6000)
  const view = await shot('5-view')
  if (view.mode !== 'view') { bad++; console.log('not in VIEW') }
  console.log(W, when, 'events refused by the stub:', sent)
} finally { await browser.close() }
}
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
