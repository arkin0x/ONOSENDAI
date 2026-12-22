/**
 * view-on-well-shots.mjs - VIEW behind you where there is little room for it (src/scene/followCam.ts and followRoom.ts),
 * looking level, up and nearly straight up: on a gravity well's core (STANDS top, side, under), on flat ground (flat) and
 * with a wall at your back (wall). As v2 had it ("before": the same page with the cores and coming in over you taken out)
 * and as it is, at 390 and 1440 wide. It prints how far the camera is over the surface, in gibsons, and how far the
 * picture's middle is from your look.
 *
 * The well is another owner's, set straight into this page's own store and field, and the ground is this page's own field
 * only: nothing is placed, signed or published. LOCAL: a fresh key, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then
 *   CORES=4,32 STANDS=top,side,under,flat,wall LOOKS=0,45,80 node scripts/view-on-well-shots.mjs [http://127.0.0.1:5173/] [out dir] [390 1440]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const [, , URL = 'http://127.0.0.1:5173/', OUT = 'view-on-well-shots', ...WIDTHS] = process.argv
const CORES = (process.env.CORES ?? '4').split(',').map(Number)
const STANDS = (process.env.STANDS ?? 'top,flat').split(',')
const LOOKS = (process.env.LOOKS ?? '0,45,80').split(',').map(Number)
const WHENS = (process.env.WHEN ?? 'before,after').split(',')
mkdirSync(OUT, { recursive: true })
let bad = 0

async function open(W, when) {
  const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: W, h: 900, touch: false }
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { bad++; console.log('an event was refused'); ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => { bad++; console.log('page error', e.message) })
  if (when === 'before') {
    const was = async (glob, from, to) => page.route(glob, async (route) => {
      const r = await route.fetch(); const text = await r.text(); const body = text.replace(from, to)
      if (body === text) { bad++; console.log('could not take out', String(from)) }
      await route.fulfill({ response: r, body })
    })
    await was(/scene\/followRoom\.ts/, 'if (this.coreCount > 0)', 'if (false)')
    await was(/scene\/followCam\.ts/, /room = this\.overYou\([^)]*\)/, 'this.cutting = Math.min(want, room) < nearest')
  }
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(1000)
  await page.evaluate(async () => { (await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false }) })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(3000)
  return { browser, page }
}

/** Flat ground under you in this page's own field, open over it, with a wall right behind you for 'wall'. */
const ground = async (stand) => {
  const t = await import('/src/store/useTerrain.ts')
  await t.syncTerrain()
  const s = t.terrainSession, h = t.offsetOf(s, t.headNow())
  for (const slot of s.world.slots) if (!slot.blocks && Math.max(...slot.off.map((o, i) => Math.abs(o - Math.floor(h[i] / 32)))) <= 1) s.world.setBlocks(slot.key, new Uint8Array(32768), new Uint8Array(32768))
  for (let x = -14; x <= 14; x++) for (let y = -3; y <= 12; y++) for (let z = -14; z <= 14; z++) s.world.setCs(h[0] + x, h[1] + y, h[2] + z, y < 0 || (stand === 'wall' && z === -1 && y < 4) ? 1 : 0)
  s.version++
  const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(true); w.getState().enter()
  await new Promise((r) => setTimeout(r, 1500))
  ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 })
}

const menuAway = async (page) => {
  const up = await page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
  if (up) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
}

for (const W of WIDTHS.length ? WIDTHS.map(Number) : [390, 1440]) for (const stand of STANDS) for (const cores of ['flat', 'wall'].includes(stand) ? [0] : CORES) for (const when of WHENS) {
  const { browser, page } = await open(W, when)
  try {
    if (cores === 0) await page.evaluate(ground, stand)
    else await page.evaluate(async ([cores, stand]) => {
      const { headNow } = await import('/src/store/useTerrain.ts')
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const { useGravityWells } = await import('/src/store/useGravityWells.ts')
      const { wellField } = await import('/src/store/wellHold.ts')
      const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
      const h = headNow(), d = BigInt(cores + 3)
      const at = stand === 'side' ? { x: h.x - d, y: h.y, z: h.z } : { x: h.x, y: stand === 'under' ? h.y + d : h.y - d, z: h.z }
      const well = { owner: 'f'.repeat(64), id: 'e'.repeat(64), at, plane: cs.plane, cores, strength: '1', placed: 1, createdAt: 1, out: false }
      const set = () => {
        wellField.set([{ key: `${placementKey(well)}|1`, at: well.at, plane: well.plane, cores, strength: 1, instant: true }], performance.now())
        useGravityWells.setState((s) => ({ owners: [{ owner: well.owner, wells: [well] }], version: s.version + 1 }))
      }
      set()
      // The store's own reads may clear it: kept as set while the pictures are taken.
      window.__keepWell = setInterval(() => { if (useGravityWells.getState().owners[0]?.owner !== well.owner) set() }, 500)
      const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(true); w.getState().enter()
    }, [cores, stand])
    await page.waitForTimeout(12000)
    await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
    await page.waitForTimeout(4000)
    const read = () => page.evaluate(async () => {
      const { followCam } = await import('/src/scene/followCam.ts'); const { wellWalker } = await import('/src/store/wellHold.ts')
      const { following } = await import('/src/store/followView.ts')
      const { walkerUp } = await import('/src/scene/wellRoll.ts'); const { mirrorWellsForTest } = await import('/src/scene/wellMirror.ts')
      const w = mirrorWellsForTest().find((x) => x.shown), cam = window.__camera
      const up = walkerUp(followCam.eye.clone()), look = up.clone().set(0, 0, -1).applyQuaternion(followCam.head)
      const deg = (v) => Math.round(Math.asin(v.dot(up)) * 573) / 10, two = (n) => Math.round(n * 100) / 100
      const eyeOver = w ? followCam.eye.distanceTo(w.centre) - w.rc : 0.875
      const over = w ? cam.position.distanceTo(w.centre) - w.rc : eyeOver + cam.position.clone().sub(followCam.eye).dot(up)
      return { behind: following(), away: followCam.applied, onCore: wellWalker.onCore, look: deg(look), picture: deg(up.clone().set(0, 0, -1).applyQuaternion(cam.quaternion)), cameraOverSurface: two(over), eyeOverSurface: two(eyeOver), fromYou: two(cam.position.distanceTo(followCam.eye)), cutAt: two(cam.near) }
    })
    const lookTo = async (deg) => {
      for (let i = 0; i < 14; i++) {
        const now = (await read()).look
        if (Math.abs(now - deg) <= 2) break
        await page.evaluate(async (by) => (await import('/src/lib/walkLook.ts')).walkLookBy(0, by), ((now - deg) * W) / 360)
        await page.waitForTimeout(1200)
      }
    }
    for (const deg of LOOKS) {
      await lookTo(deg)
      await page.waitForTimeout(2500)
      await menuAway(page)
      const r = await read()
      console.log(W, cores ? `${cores} cores` : '', stand, when, JSON.stringify(r))
      if (!r.behind || !r.away || (cores && !r.onCore)) { bad++; console.log('FAIL not standing there with VIEW behind you') }
      if (when === 'after' && !(r.cameraOverSurface > 0.1)) { bad++; console.log('FAIL the camera is under the surface') }
      await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${stand}${cores || ''}-look${deg}-${when}.png` })
    }
  } finally { await browser.close() }
}
if (bad) { console.log(`${bad} not as it should be`); process.exit(1) }
console.log('all as it should be')
