/**
 * well-inside-shots.mjs - what is drawn as VIEW's camera behind you goes under a gravity well's surface: you stand on a
 * core and look up a little at a time (LOOKS). As v2 had it ("before": the swirl by the camera's own place) and as it is
 * (src/scene/GravityWells.tsx wellDepth). It prints how far the camera is over the surface, in gibsons, and how strong
 * the swirl is drawn. STANDS=in puts you in the core, gravity off. FREE=1 lets go of you after each look, as a drag does,
 * for a second picture from the free VIEW (one look at a time then).
 *
 * The well is another owner's, set straight into this page's own store and field: nothing is placed, signed or
 * published. LOCAL: a fresh key, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then
 *   CORES=4 LOOKS=0,40,50,60,80 node scripts/well-inside-shots.mjs [http://127.0.0.1:5173/] [out dir] [390 1440]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-inside-shots', ...WIDTHS] = process.argv
const CORES = (process.env.CORES ?? '4').split(',').map(Number)
const FREE = process.env.FREE === '1'
const STANDS = (process.env.STANDS ?? 'top').split(',')
const LOOKS = (process.env.LOOKS ?? '0,40,50,60,80').split(',').map(Number)
const WHENS = (process.env.WHEN ?? 'before,after').split(',')
/** 1: through your own eyes, VIEW not pressed. */
const FIRST = process.env.FIRST === '1'
/** How many pictures to take while W is held, after each look. */
const STEPS = Number(process.env.STEPS ?? '0')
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
  if (when !== 'after') {
    const was = async (glob, from, to) => page.route(glob, async (route) => {
      const r = await route.fetch(); const text = await r.text(); const body = text.replace(from, to)
      if (body === text) { bad++; console.log('could not take out', String(from)) }
      await route.fulfill({ response: r, body })
    })
    if (when === 'before') await was(/scene\/GravityWells\.tsx/, 'const k2 = depth * seen', 'const k2 = Math.min(1, Math.max(0, (1.04 - d / rc) / 0.08))')
    // The reflection kept until the camera is in the core.
    if (when === 'kept') await was(/scene\/wellMirror\.ts/, 'd > rc * 1.05', 'd > rc')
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

const menuAway = async (page) => {
  const up = await page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
  if (up) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
}

for (const W of WIDTHS.length ? WIDTHS.map(Number) : [390, 1440]) for (const stand of STANDS) for (const cores of CORES) for (const when of WHENS) {
  const { browser, page } = await open(W, when)
  try {
    await page.evaluate(async ([cores, stand]) => {
      const { headNow } = await import('/src/store/useTerrain.ts')
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const { useGravityWells } = await import('/src/store/useGravityWells.ts')
      const { wellField } = await import('/src/store/wellHold.ts')
      const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
      const h = headNow(), d = stand === 'in' ? 0n : BigInt(cores + 3)
      const at = stand === 'side' ? { x: h.x - d, y: h.y, z: h.z } : { x: h.x, y: stand === 'under' ? h.y + d : h.y - d, z: h.z }
      const well = { owner: 'f'.repeat(64), id: 'e'.repeat(64), at, plane: cs.plane, cores, strength: '1', placed: 1, createdAt: 1, out: false }
      const set = () => {
        wellField.set([{ key: `${placementKey(well)}|1`, at: well.at, plane: well.plane, cores, strength: 1, instant: true }], performance.now())
        useGravityWells.setState((s) => ({ owners: [{ owner: well.owner, wells: [well] }], version: s.version + 1 }))
      }
      set()
      // The store's own reads may clear it: kept as set while the pictures are taken.
      window.__keepWell = setInterval(() => { if (useGravityWells.getState().owners[0]?.owner !== well.owner) set() }, 500)
      const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(stand !== 'in'); w.getState().enter()
    }, [cores, stand])
    await page.waitForTimeout(12000)
    if (!FIRST) await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
    await page.waitForTimeout(4000)
    const read = () => page.evaluate(async () => {
      const { followCam } = await import('/src/scene/followCam.ts'); const { wellWalker } = await import('/src/store/wellHold.ts')
      const { following } = await import('/src/store/followView.ts')
      const { walkerUp } = await import('/src/scene/wellRoll.ts'); const { mirrorWellsForTest } = await import('/src/scene/wellMirror.ts')
      const w = mirrorWellsForTest().find((x) => x.shown), cam = window.__camera
      const swirl = () => { let k = 0; window.__scene?.traverse((o) => { if (o.material?.uniforms?.uInside && o.visible && o.parent.visible) k = two(o.material.uniforms.uInside.value) }); return window.__scene ? k : null }
      const eye = followCam.applied ? followCam.eye : cam.position, up = walkerUp(eye.clone()), look = up.clone().set(0, 0, -1).applyQuaternion(followCam.applied ? followCam.head : cam.quaternion)
      const deg = (v) => Math.round(Math.asin(v.dot(up)) * 573) / 10, two = (n) => Math.round(n * 100) / 100
      const eyeOver = w ? eye.distanceTo(w.centre) - w.rc : 0.875
      const over = w ? cam.position.distanceTo(w.centre) - w.rc : eyeOver + cam.position.clone().sub(eye).dot(up)
      return { behind: following(), away: followCam.applied, onCore: wellWalker.onCore, look: deg(look), picture: deg(up.clone().set(0, 0, -1).applyQuaternion(cam.quaternion)), cameraOverSurface: two(over), eyeOverSurface: two(eyeOver), fromYou: two(cam.position.distanceTo(eye)), cutAt: two(cam.near), swirl: swirl(), reflects: w ? two(w.mat.uniforms.uReflOn.value) : null, round: w ? up.toArray().map(two) : null }
    })
    const lookTo = async (deg) => {
      for (let i = 0; i < 14; i++) {
        const now = (await read()).look
        if (Math.abs(now - deg) <= 0.4) break
        await page.evaluate(async (by) => (await import('/src/lib/walkLook.ts')).walkLookBy(0, by), ((now - deg) * W) / 360)
        await page.waitForTimeout(1200)
      }
    }
    for (const deg of LOOKS) {
      await lookTo(deg)
      await page.waitForTimeout(1500)
      await menuAway(page)
      const r = await read()
      console.log(W, `${cores} cores`, stand, when, JSON.stringify(r))
      if (r.behind === FIRST || r.away === FIRST || r.onCore !== (stand !== 'in')) { bad++; console.log('FAIL not standing there with VIEW behind you') }
      await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${stand}${cores}${FIRST ? '-own' : ''}-look${deg}-${when}.png` })
      // COST=1: what the reflection costs standing there, on, off and on again: faces drawn, their time, and the frames, over 12 s each.
      if (process.env.COST === '1') for (const on of [true, false, true, false]) {
        const c = await page.evaluate(async (on) => {
          const { wellMirrorStats, wellMirrorSwitch, WELL_MIRROR } = await import('/src/scene/wellMirror.ts')
          wellMirrorSwitch.on = on
          await new Promise((r) => setTimeout(r, 1500))
          wellMirrorStats.views = 0; wellMirrorStats.ms = 0
          let frames = 0; const t0 = performance.now()
          await new Promise((done) => { const f = () => { frames++; performance.now() - t0 < 12000 ? requestAnimationFrame(f) : done() }; requestAnimationFrame(f) })
          const s = performance.now() - t0
          wellMirrorSwitch.on = true
          return { on, frames, msPerFrame: +(s / frames).toFixed(1), faces: wellMirrorStats.views, msPerFace: wellMirrorStats.views ? +(wellMirrorStats.ms / wellMirrorStats.views).toFixed(2) : 0, every: WELL_MIRROR.every }
        }, on)
        console.log(W, `${cores} cores`, stand, when, 'cost', JSON.stringify(c))
      }
      if (STEPS) {
        await page.keyboard.down('w')
        for (let i = 1; i <= STEPS; i++) {
          await page.waitForTimeout(1500)
          await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${stand}${cores}${FIRST ? '-own' : ''}-look${deg}-${when}-walk${i}.png` })
          console.log(W, `${cores} cores`, stand, when, 'walking', i, JSON.stringify(await read()))
        }
        await page.keyboard.up('w')
        await page.waitForTimeout(1500)
      }
      if (FREE) {
        await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).openFreeView())
        await page.waitForTimeout(3000)
        await menuAway(page)
        const f = await read()
        console.log(W, `${cores} cores`, stand, when, 'let go', JSON.stringify(f))
        if (f.behind) { bad++; console.log('FAIL not a free VIEW') }
        await page.screenshot({ timeout: 120000, path: `${OUT}/${W}-${stand}${cores}-look${deg}-free-${when}.png` })
        await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView())
        await page.waitForTimeout(4000)
      }
    }
  } finally { await browser.close() }
}
if (bad) { console.log(`${bad} not as it should be`); process.exit(1) }
console.log('all as it should be')
