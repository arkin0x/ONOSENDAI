/**
 * view-behind-cost.mjs: what a frame costs walking behind yourself in VIEW against GO, at phone size (390 by 844) with
 * the page's processor slowed four and six times, on open ground and in a tunnel. GO and VIEW take turns, ROUNDS times
 * each, so a machine that slows down slows both. It prints, for each:
 *   frame   all the page's own work in a frame (the scene's animation callback), milliseconds: the middle one and the mean
 *   camera  the part of it that is the camera behind you: the room round you and where it stands (scene/followCam.ts)
 * The drawing itself is this machine's own software renderer, in another process, and is not counted.
 *
 * Nothing reaches a relay, as in view-behind-shots.mjs, and the blocks are drawn into this page's own field only.
 *
 * Usage: start the dev server, then node scripts/view-behind-cost.mjs [http://localhost:5311/]. ROUNDS=4 SECONDS=5 SLOW=4,6
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/view-behind-cost'
const ROUNDS = Number(process.env.ROUNDS ?? 4), SECONDS = Number(process.env.SECONDS ?? 5)
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
const page = await ctx.newPage()
let bad = 0
page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  // Every animation callback of a frame, timed together.
  const cost = (window.__cost = { on: false, frames: [], camera: [], cam: 0, stamp: -1 })
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (f) => raf((t) => {
    const at = performance.now()
    try { f(t) } finally {
      if (cost.on) {
        const ms = performance.now() - at
        if (cost.stamp !== t) { cost.stamp = t; cost.frames.push(0); cost.camera.push(0) }
        cost.frames[cost.frames.length - 1] += ms
        cost.camera[cost.camera.length - 1] += cost.cam
      }
      cost.cam = 0
    }
  })
}, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(12000)
await page.keyboard.press('Escape')
const entered = await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
  const t = await import('/src/store/useTerrain.ts')
  if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  await t.syncTerrain()
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  // The camera's own part, timed.
  const { followCam } = await import('/src/scene/followCam.ts')
  const { FollowRoom } = await import('/src/scene/followRoom.ts')
  const time = (o, name) => { const was = o[name]; o[name] = function (...a) { const at = performance.now(); try { return was.apply(this, a) } finally { window.__cost.cam += performance.now() - at } } }
  time(Object.getPrototypeOf(followCam), 'apply'); time(Object.getPrototypeOf(followCam), 'restore'); time(FollowRoom.prototype, 'frame'); time(FollowRoom.prototype, 'inBlock')
  return t.useTerrain.getState().active && !!t.terrainSession
})
if (!entered) { console.log('FAIL GO did not open'); process.exit(1) }
await page.waitForTimeout(4000)
const carve = (what) => page.evaluate(async (what) => {
  const t = await import('/src/store/useTerrain.ts')
  const s = t.terrainSession, h = t.offsetOf(s, t.headNow())
  for (const slot of s.world.slots) if (!slot.blocks && Math.max(...slot.off.map((o, i) => Math.abs(o - Math.floor(h[i] / 32)))) <= 1) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768))
  const inside = { tunnel: (x, y) => x === 0 && y >= 0 && y <= 1, open: (x, y) => y >= 0 }[what]
  for (let x = -14; x <= 14; x++) for (let y = -4; y <= 9; y++) for (let z = -14; z <= 14; z++) s.world.setCs(h[0] + x, h[1] + y, h[2] + z, inside(x, y) ? 0 : 1)
  s.version++
}, what)
const face = () => page.evaluate(async () => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: -0.05, z: 1 }))
const see = (behind) => page.evaluate(async (behind) => {
  const f = await import('/src/store/followView.ts')
  if (f.following() !== behind) (await import('/src/store/viewToggle.ts')).pressView()
  return f.following()
}, behind)
const cdp = await ctx.newCDPSession(page)
const middle = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0 }
const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length)
const r2 = (v) => Math.round(v * 100) / 100
const rows = []
for (const place of ['open', 'tunnel']) {
  await carve(place); await face(); await page.waitForTimeout(4000)
  for (const slow of (process.env.SLOW ?? '4,6').split(',').map(Number)) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
    const got = { go: { frames: [], camera: [], moved: 0 }, behind: { frames: [], camera: [], moved: 0 } }
    for (let n = 0; n < ROUNDS; n++) for (const which of n % 2 ? ['behind', 'go'] : ['go', 'behind']) {
      if (await see(which === 'behind') !== (which === 'behind')) { bad++; console.log(`FAIL not ${which}`) }
      await page.waitForTimeout(1500)
      const one = await page.evaluate(async (ms) => {
        const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
        const from = window.__camera.position.clone()
        const c = window.__cost
        const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true, cancelable: true }))
        const wait = (t) => new Promise((r) => setTimeout(r, t))
        c.frames = []; c.camera = []; c.cam = 0; c.on = true
        // There and back, walking all the time.
        let moved = 0
        for (const code of ['KeyW', 'KeyS']) { const at = `${cs.getState().cursor.z}`; key('keydown', code); await wait(ms / 2); key('keyup', code); if (`${cs.getState().cursor.z}` !== at) moved++ }
        c.on = false
        return { frames: c.frames, camera: c.camera, moved, far: window.__camera.position.distanceTo(from) }
      }, SECONDS * 1000)
      got[which].frames.push(...one.frames.slice(1)); got[which].camera.push(...one.camera.slice(1)); got[which].moved += one.moved
    }
    const row = { place, slow: `${slow}x`, ...Object.fromEntries(Object.entries(got).map(([k, v]) => [k, { frames: v.frames.length, middle: r2(middle(v.frames)), mean: r2(mean(v.frames)), cameraMiddle: r2(middle(v.camera)), cameraMean: r2(mean(v.camera)), walked: v.moved }])) }
    row.extraMiddle = r2(middle(got.behind.frames) - middle(got.go.frames)); row.extraMean = r2(mean(got.behind.frames) - mean(got.go.frames))
    rows.push(row); console.log(JSON.stringify(row))
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
  await see(true); await page.waitForTimeout(1500); await page.screenshot({ path: `${OUT}/${place}.png`, timeout: 90000 }); await see(false)
}
writeFileSync(`${OUT}/cost.json`, JSON.stringify(rows, null, 1))
await browser.close()
process.exit(bad ? 1 : 0)
