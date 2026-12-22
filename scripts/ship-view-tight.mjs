/**
 * ship-view-tight.mjs: VIEW behind a ship in a tight place, and out of it (scene/followCam.ts, scene/followRoom.ts). The
 * camera may slide into the seat while there is no room behind the ship (owner, 2026-12-21) and must come back out by
 * itself once there is. Watched frame by frame: how much room there is behind, and how far off the camera stands.
 *
 *   rock    real ground from its generator: VIEW is opened in the open air, the ship flies nose down until the rock stops
 *           it, and on along it in other directions until there is no room behind. Then either the rock is cleared away
 *           (clear) or the ship turns and flies out (out).
 *   tunnel  a hole one cell wide, closed right behind the ship: it flies out ahead.
 *
 * FAIL is the camera in the seat for a second of the camera's own time while there was room to stand behind.
 * Every host but this machine is refused, every socket answered here, a throwaway identity, LOCAL.
 *
 *   node scripts/ship-view-tight.mjs http://localhost:5400/ <out dir>     ONLY=rock,tunnel  SHIPS=sailfin,skiff  PLACES=1,2,3
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/', OUT = process.argv[3] ?? 'ship-view-tight'
const list = (v, d) => (process.env[v] ?? d).split(',')
const ONLY = list('ONLY', 'rock,tunnel'), SHIPS = list('SHIPS', 'sailfin,skiff'), PLACES = list('PLACES', '1,2,3').map(Number)
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, tightSeen = 0

async function open(place) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, true, ''])) }) })
  const page = await ctx.newPage(); page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  // The same made-up identity for the same place, so a place can be gone back to: it is nobody's.
  const sk = new Uint8Array(32).fill(16 + place), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`); await page.waitForTimeout(12000); await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
  })
  for (let i = 0; i < 60 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
  return { ctx, page }
}
/** Every frame of the camera from here: the room asked for and found, and where it stood. */
const watch = (page) => page.evaluate(async () => {
  const f = (await import('/src/scene/followCam.ts')).followCam, fl = (await import('/src/lib/ships/flight.ts')).shipFlight
  const s = await import('/src/lib/followSettings.ts'), L = window.__log = [], real = f.apply.bind(f)
  f.apply = (cam, fr) => {
    let last = null
    real(cam, { ...fr, free: (a, b, len, r, u) => { const v = fr.free(a, b, len, r, u); last = [len, v]; return v } })
    const near = fr.body + s.FOLLOW_NEAREST, want = Math.max(near, (s.FOLLOW_DISTANCE + s.FOLLOW_DISTANCE_PER_CELL * Math.max(0, fr.body - 0.5)) * fr.zoom)
    // The last cast that is as long as the arm is the arm's own.
    const room = last ? (last[0] > want ? last[1] - s.FOLLOW_ROOM : last[1] - s.FOLLOW_ROOM) : null
    L.push({ t: performance.now(), dt: fr.dt, on: fr.on, near, want, room, d: f.distance, arm: f.arm, open: f.open, sq: f.squeezed, duck: f.duck, speed: fl.speed })
  }
})
const last = (page) => page.evaluate(() => window.__log[window.__log.length - 1])
const mark = (page) => page.evaluate(() => window.__log.length)
const ship = (page, what, ...args) => page.evaluate(async ([what, args]) => { (await import('/src/store/useShip.ts'))[what](...args) }, [what, args])
const face = (page, v) => page.evaluate(async ([x, y, z]) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x, y, z }), v)
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, timeout: 90000 }).catch((e) => console.log(`no picture ${name}: ${e.message.split('\n')[0]}`))
/** Frames of the camera's own time go by, `s` seconds of it, or `max` seconds of ours. */
async function pass(page, s, max = 90) {
  const from = await mark(page), t0 = Date.now()
  while (Date.now() - t0 < max * 1000) { if (await page.evaluate((n) => window.__log.slice(n).reduce((a, l) => a + l.dt, 0), from) >= s) break; await page.waitForTimeout(250) }
}
/** Ground from its generator, one chunk below you. */
const lay = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(), s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane)
  for (let dy = 1; dy <= 2; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n * BigInt(dy), z: c.z + 32n * BigInt(dz), plane: cs.plane }); s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }) }
  s.version++; await t.syncTerrain()
  for (let i = 0; i < 90; i++) { await new Promise((r) => setTimeout(r, 1000)); if (i > 3 && t.terrainSession.building.size === 0) break }
})
/** What the world itself holds at the ship and behind it, read cell by cell: not the camera's own answer. */
const around = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), { cellReaders } = await import('/src/scene/TerrainLayer.tsx'), { walkLookDirection } = await import('/src/store/walkFluid.ts')
  const s = t.terrainSession, h = t.offsetOf(s, t.headNow()), { solid } = cellReaders(s), f = walkLookDirection().forward
  let near = 0; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (solid(h[0] + x, h[1] + y, h[2] + z)) near++
  let back = 0; while (back < 8 && !solid(Math.floor(h[0] + 0.5 - f.x * back), Math.floor(h[1] + 0.5 - f.y * back), Math.floor(h[2] + 0.5 - f.z * back))) back += 0.25
  return { solidOf27: near, openStraightBehind: back, facing: [f.x, f.y, f.z].map((n) => Math.round(n * 100) / 100) }
})
const clear = (page, tunnel) => page.evaluate(async (tunnel) => {
  const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession, h = t.offsetOf(s, t.headNow())
  for (const slot of s.world.slots) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768))
  let n = 0
  if (tunnel) for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) for (let z = -3; z <= 12; z++) if (!(x === 0 && y === 0 && z >= 0) && s.world.setCs(h[0] + x, h[1] + y, h[2] + z, 1)) n++
  s.version++; return n
}, tunnel)
/** What the frames since `from` say: seconds in the seat with no room, seconds in the seat with room, and the way out. */
async function verdict(page, name, from) {
  const L = await page.evaluate((n) => window.__log.slice(n), from)
  let tight = 0, stuck = 0, most = 0
  for (const l of L) {
    const room = l.room !== null && l.room >= Math.min(l.want, l.near * 1.35), home = l.d < l.near * 0.9
    if (l.on && l.room < l.near) tight += l.dt
    if (l.on && room && home) { stuck += l.dt; most = Math.max(most, stuck) } else stuck = 0
  }
  const r = (n) => Math.round(n * 100) / 100, step = Math.max(1, Math.floor(L.length / 24)), end = L[L.length - 1]
  console.log(`${name}: ${L.length} frames, no room for ${r(tight)} s, in the seat with room for at most ${r(most)} s, ends ${r(end.d)} cells off (wants ${r(end.want)}, room ${r(end.room)}, speed ${r(end.speed)})`)
  console.log(`  [camera s, room, distance] ${JSON.stringify(L.reduce((a, l, i) => { a.s += l.dt; if (i % step === 0) a.o.push([r(a.s), r(l.room), r(l.d)]); return a }, { s: 0, o: [] }).o)}`)
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify(L))
  return { tight, most, end }
}
const judge = (name, v) => { const ok = v.most < 1 && v.end.d >= v.end.near * 0.9; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`) }

try {
  for (const id of SHIPS) for (const what of ONLY.flatMap((w) => (w === 'rock' ? PLACES.flatMap((p) => [['clear', p], ['out', p]]) : [['tunnel', 9]]))) {
    const [how, place] = what, name = `${id}-${how}-${place}`
    const { ctx, page } = await open(place)
    try {
      if (how !== 'tunnel') await lay(page)
      const seated = await page.evaluate(async (id) => {
        const t = (await import('/src/store/useTerrain.ts')).useTerrain, item = (await import('/src/lib/ships/shipDef.ts')).shipKind(id).itemId
        ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(item)); return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
      }, id)
      if (seated !== id) { bad++; console.log(`FAIL ${name}: not seated (${seated})`); continue }
      await watch(page); if (how === 'tunnel') await clear(page, false)
      await face(page, [0, 0, 1]); await page.waitForTimeout(2000)
      await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView()); await pass(page, 3)
      const open0 = await last(page); console.log(`\n${name}: VIEW in the open stands ${open0.d.toFixed(2)} cells off (wants ${open0.want.toFixed(2)})`)
      if (open0.d < open0.near * 0.9) { bad++; console.log(`FAIL ${name}: not behind the ship to begin with`) }
      const from = await mark(page)
      if (how === 'tunnel') console.log(`walls ${await clear(page, true)}`)
      else for (const v of [[0.56, -0.55, 0.83], [0, -1, 0.15], [0.8, -0.5, -0.3], [-0.2, -1, -0.2], [-0.8, -0.4, 0.4], [0.1, -1, 0.1], [0, -0.5, -1], [0.9, -0.3, 0]]) {
        await face(page, v); await ship(page, 'setThrottle', 2)
        for (let i = 0; i < 60; i++) { await pass(page, 0.5); if (i > 2 && (await last(page)).speed < 0.3) break }
        await ship(page, 'allStop'); await pass(page, 1)
        if ((await last(page)).room < open0.near) break
      }
      await pass(page, 3); await shot(page, `${name}-1-tight`)
      const now = await last(page); console.log(`the world there: ${JSON.stringify(await around(page))}`)
      const inThere = await verdict(page, `${name}-in`, from)
      if (now.room >= now.near) { console.log(`note ${name}: no tight place met here`); if (inThere.most >= 1) judge(`${name}-in`, inThere); continue }
      tightSeen++
      const then = await mark(page)
      if (how === 'clear') { await clear(page, false); await pass(page, 4) }
      else if (how === 'tunnel') { await ship(page, 'setThrottle', 1); await pass(page, 5) }
      else { await face(page, [0.1, 1, 0.1]); await pass(page, 1); await ship(page, 'setThrottle', 1); await pass(page, 5); await ship(page, 'allStop'); await pass(page, 2) }
      await shot(page, `${name}-2-after`); console.log(`the world then: ${JSON.stringify(await around(page))}`)
      const v = await verdict(page, `${name}-after`, then); judge(name, v)
      const back = (await last(page)); if (how === 'out' && back.room < back.near) console.log(`note ${name}: the ship did not get out of there, so this says nothing`)
    } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`) } finally { await ctx.close() }
  }
} finally { await browser.close() }
if (!tightSeen) { bad++; console.log('FAIL no tight place was met at all') }
console.log(bad ? `${bad} FAILED` : 'all ok')
process.exit(bad ? 1 : 0)
