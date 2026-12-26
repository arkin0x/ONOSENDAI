/**
 * wild-wells-shots.mjs - wild gravity wells as a player sees them (scene/WildWells.tsx, scene/WildLens.tsx), with
 * `?wildwells=1`: a small well close in deep space, a large well in front of a nebula, a giant far off with the path
 * ahead, a pair circling each other, and the small well again just after a new block. Each well is a real one, found
 * from the coordinates by the app's own code; the clock is held still for each picture so nothing moves while it is
 * taken. LOCAL: a fresh key, every socket answered here, every other host blocked; nothing is signed for a relay or
 * published.
 *
 * Usage: start the dev server, then
 *   node scripts/wild-wells-shots.mjs [http://127.0.0.1:5173/] [out dir] [390|412|1440 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL0 = 'http://127.0.0.1:5173/', OUT = 'wild-wells-shots', ...WIDTHS] = process.argv
// NOWILD=1: the same places with the switch off, to compare what the app shows without wild wells.
const NOWILD = !!process.env.NOWILD
const URL = NOWILD ? URL0 : URL0 + (URL0.includes('?') ? '&' : '?') + 'wildwells=1'
mkdirSync(OUT, { recursive: true })
const SCENES = (process.env.ONLY ?? 'deep,close,stand,nebula,far,pair,block').split(',')
let failed = 0
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [390, 412, 1440]) {
  const size = W === 412 ? { w: 412, h: 915, touch: true } : W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  let sent = 0
  try {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => console.log('page error', e.message))
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && (process.env.DEBUG || /shader|GLSL|THREE|WebGL|program/i.test(m.text()))) console.log('console', m.type(), m.text().slice(0, 1500)) })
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
    await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
    await page.waitForTimeout(800)
    const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
    if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
    console.log('switch', await page.evaluate(async () => (await import('/src/lib/wildWells/switch.ts')).wildWellsOn()))

    for (const scene of SCENES) {
      // The well, found from the coordinates; the clock held at T; you set down where the picture is taken from.
      const set = await page.evaluate(async ([scene, nowild]) => {
        const ww = await import('/src/lib/wildWells/wildWells.ts')
        const { kAt, hardness } = await import('/src/lib/terrain/generate.ts')
        const clock = await import('/src/store/wildClock.ts')
        const store = await import('/src/store/useWildWells.ts')
        const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
        const T = Date.UTC(2026, 11, 26, 20, 0, 0)
        clock.setWildClockForTest(() => T)
        const p = new Float64Array(6), v = new Float64Array(6)
        const centreOf = (w, m = 0) => { ww.stateAt(w, T, p, v); return { off: [p[3 * m], p[3 * m + 1], p[3 * m + 2]], vel: [v[3 * m], v[3 * m + 1], v[3 * m + 2]] } }
        const pick = (tier, ok, count = 6000) => {
          const n = BigInt(ww.TIERS[tier].n)
          for (let i = 0; i < count; i++) {
            const w = ww.wellOf(tier, (1_000_000n + BigInt(i)) << n, (BigInt(scene.length) * 7n + 300n) << n, (2_000_000n + BigInt(i % 17)) << n, 0)
            if (w && ok(w)) return w
          }
          return null
        }
        let w = null, dist = 0, lift = 0.28, along = -0.35, member = 0
        if (scene === 'deep' || scene === 'block') { w = pick(0, (w) => !w.pair && w.reach === 256 && w.hardness < 3); dist = 7.5 * w.core }
        // Near enough for the engraved panels and the cyan seams (scene/wellSurface.ts: they fade out by 42 gibsons).
        else if (scene === 'close') { w = pick(1, (w) => !w.pair && w.reach === 1024); dist = w.core + 14; lift = 0.35; along = -0.2 }
        else if (scene === 'stand') { w = pick(1, (w) => !w.pair && w.reach === 1024) }
        else if (scene === 'pair') { w = pick(0, (w) => w.pair && w.reach >= 256) ?? pick(0, (w) => w.pair); dist = 0 }
        else if (scene === 'nebula') {
          w = pick(1, (w) => { if (w.pair) return false; const c = centreOf(w).off; return hardness(kAt(w.bx + BigInt(Math.floor(c[0])), w.by + BigInt(Math.floor(c[1])), w.bz + BigInt(Math.floor(c[2])), 0)) >= 6 }, 20000)
          w ??= pick(1, (w) => !w.pair)
          dist = 7.5 * w.core
        } else if (scene === 'far') { w = pick(2, (w) => w.reach === 4096); dist = 4.5 * w.reach; lift = 0.08; along = 0.2 }
        if (!w) return { error: `no well for ${scene}` }
        const { off, vel } = centreOf(w, member)
        const vl = Math.hypot(...vel) || 1
        const fwd = vel.map((x) => x / vl)
        // Beside its path, a little above, a little behind (as the prototype's pictures).
        let side = [fwd[2], 0, -fwd[0]]; const sl = Math.hypot(...side) || 1; side = side.map((x) => x / sl)
        let eye
        if (scene === 'pair') {
          const o2 = centreOf(w, 1).off
          const dir = [o2[0] - off[0], o2[1] - off[1], o2[2] - off[2]]; const dl = Math.hypot(...dir); const u = dir.map((x) => x / dl)
          const s2 = [u[2], 0, -u[0]]; const s2l = Math.hypot(...s2) || 1
          const back = Math.max(40, dl * 0.45)
          eye = [0, 1, 2].map((i) => off[i] - u[i] * back + (s2[i] / s2l) * back * 0.45 + (i === 1 ? back * 0.3 : 0))
        } else if (scene === 'stand') eye = [off[0], off[1] + w.core + 0.6, off[2]]
        else eye = [0, 1, 2].map((i) => off[i] + side[i] * dist + (i === 1 ? dist * lift : 0) + fwd[i] * dist * along)
        const at = { x: w.bx + BigInt(Math.floor(eye[0])), y: w.by + BigInt(Math.floor(eye[1])), z: w.bz + BigInt(Math.floor(eye[2])) }
        C.setState({ position: { ...at }, cursor: { ...at }, anchor: { ...at }, scaleExp: 0, plane: 0, anchorPlane: 0, headPlane: 0 })
        if (!nowild) store.lookAround(at, 0)
        if (scene === 'block') store.useWildWells.setState({ blockAt: performance.now() - 600 })
        else store.useWildWells.setState({ blockAt: -Infinity })
        window.__wild = { at, w, scene, look: scene === 'stand' ? [off[0] + fwd[0] * w.core * 0.9, off[1] + w.core * 0.45, off[2] + fwd[2] * w.core * 0.9] : scene === 'pair' ? (() => { const o2 = centreOf(w, 1).off; return [0, 1, 2].map((i) => off[i] + (o2[i] - off[i]) * 0.3) })() : off.map((x, i) => x + fwd[i] * w.core * 1.2) }
        return { id: w.id, tier: w.tier, reach: w.reach, core: w.core, pair: w.pair, hardness: w.hardness, eyeFrom: Math.hypot(eye[0] - off[0], eye[1] - off[1], eye[2] - off[2]).toFixed(0) }
      }, [scene, NOWILD])
      console.log(scene, W, JSON.stringify(set))
      if (set.error) { failed++; continue }
      // Software drawing is about a frame a second: time for the walk and the drawing to settle where you were put.
      await page.waitForTimeout(7000)
      // Turn to it: face from where you stand to the point beside the well.
      await page.evaluate(async () => {
        const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
        const { faceWalkToward } = await import('/src/lib/walkLook.ts')
        const { w, look } = window.__wild
        const c = C.getState().cursor
        faceWalkToward({ x: Number(w.bx - c.x) + look[0] - 0.5, y: Number(w.by - c.y) + look[1] - 1.2, z: Number(w.bz - c.z) + look[2] - 0.5 })
      })
      await page.waitForTimeout(2500)
      await page.waitForTimeout(1500)
      await page.screenshot({ path: `${OUT}/${scene}-${size.w}x${size.h}${NOWILD ? '-off' : ''}.png` })
      if (process.env.DEBUG) {
        // The scene drawn straight, without the passes after it (lens, bloom): what the lens starts from.
        const raw = await page.evaluate(() => { const g = window.__gl; g.setRenderTarget(null); g.render(window.__scene, window.__camera); const c = document.createElement('canvas'); c.width = g.domElement.width; c.height = g.domElement.height; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.drawImage(g.domElement, 0, 0); return c.toDataURL('image/png') })
        const { writeFileSync } = await import('node:fs')
        writeFileSync(`${OUT}/${scene}-${size.w}x${size.h}-raw.png`, Buffer.from(raw.split(',')[1], 'base64'))
        console.log('core', JSON.stringify(await page.evaluate(() => { const out = []; window.__scene.traverse((o) => { if (o.isMesh && o.material?.uniforms?.uLattice) { let vis = true; for (let n = o; n; n = n.parent) if (!n.visible) vis = false; const u = o.material.uniforms; out.push({ vis, fade: u.uFade.value, detail: u.uDetail.value, scale: o.scale.x, keys: Object.keys(u).filter((k) => !k.startsWith('uL')).slice(0, 30) }) } }); return out.slice(0, 4) })))
      }
      console.log('shot', scene, size.w, size.h, JSON.stringify(await page.evaluate(async () => {
        const { Matrix4, Vector3 } = await import('/node_modules/.vite/deps/three.js')
        const { originMatrix, drawnScale, drawnAnchor } = await import('/src/scene/TerrainLayer.tsx')
        const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
        const s = (await import('/src/store/useWildWells.ts')).useWildWells.getState()
        const { w, look } = window.__wild
        const m = new Matrix4()
        originMatrix({ x: w.bx, y: w.by, z: w.bz }, C.getState().axes(), drawnScale(), m)
        const target = new Vector3(look[0], look[1], look[2]).applyMatrix4(m)
        const cam = window.__camera
        const fwd = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
        const to = target.clone().sub(cam.position)
        const cores = []
        window.__scene.traverse((o) => { if (o.isMesh && o.material?.uniforms?.uLattice && o.parent?.visible) { const p = new Vector3(); o.getWorldPosition(p); cores.push({ d: p.distanceTo(cam.position).toFixed(1), s: o.scale.x.toFixed(2) }) } })
        const a = drawnAnchor(), cs = C.getState()
        const at0 = window.__wild.at
        return { moved: [Number(cs.cursor.x - at0.x), Number(cs.cursor.y - at0.y), Number(cs.cursor.z - at0.z)], wells: s.wells.length, here: s.wells.some((x) => x.id === w.id), dist: to.length().toFixed(1), angle: (fwd.angleTo(to) * 180 / Math.PI).toFixed(1), cores: cores.slice(0, 6), anchorIsCursor: a.x === cs.cursor.x && a.y === cs.cursor.y && a.z === cs.cursor.z, mode: (await import('/src/store/padMode.ts')).currentPadMode(), walking: cs.walking }
      })))
    }
  } finally {
    await browser.close()
  }
  if (sent > 0) { console.log('EVENTS SENT (blocked):', sent); failed++ }
}
process.exit(failed ? 1 : 0)
