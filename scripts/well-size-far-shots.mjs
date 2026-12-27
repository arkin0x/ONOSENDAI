/**
 * well-size-far-shots.mjs - gravity wells told apart by size from far off (src/lib/gravityWell/farSize.ts,
 * src/scene/GravityWells.tsx, src/scene/WildWells.tsx): each picture twice, "before" with the far sign off and
 * "after" as it is, from the same spot in the same frame.
 *
 * | Scene | What |
 * |---|---|
 * | sky | wild wells of every size at several distances at once: a giant at mid distance right behind the reticle, its halo over a good part of the view, a large one far, small ones near, mid and at sight range, a pair, a giant at sight range |
 * | sight | every wild size (cores of 4 to 256 gibsons) at the edge of its plain sight, smallest at the bottom |
 * | placed | placed wells of 1, 2, 4, 8, 16 and 32 cores, each as far off as it is seen whole, smallest at the bottom |
 * | close | a large wild well and a placed well of 8 cores close by: the two pictures are the same, nothing near is changed |
 *
 * The wild wells are real ones found by the app's own code, moved whole to where the picture needs them; the placed
 * ones are set straight into this page's own stores. The clock is held still. LOCAL: a fresh key, every socket
 * answered here, every other host blocked; nothing is signed for a relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/well-size-far-shots.mjs [http://127.0.0.1:5173/] [out dir] [412x915|915x412|1440x900 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL0 = 'http://127.0.0.1:5173/', OUT = 'well-size-far-shots', ...SIZES] = process.argv
const URL = URL0 + (URL0.includes('?') ? '&' : '?') + 'wildwells=1'
mkdirSync(OUT, { recursive: true })
const SCENES = (process.env.ONLY ?? 'sky,sight,placed,close').split(',')
let failed = 0
for (const S of SIZES.length ? SIZES : ['412x915', '915x412']) {
  const [w, h] = S.split('x').map(Number)
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  let sent = 0
  try {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 1000, hasTouch: w < 1000, deviceScaleFactor: 1 })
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

    // Set down in empty space, the clock held, facing along x.
    const here = await page.evaluate(async () => {
      const { kAt, hardness } = await import('/src/lib/terrain/generate.ts')
      const clock = await import('/src/store/wildClock.ts')
      const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const { faceWalkToward } = await import('/src/lib/walkLook.ts')
      const T = Date.UTC(2026, 11, 27, 20, 0, 0)
      clock.setWildClockForTest(() => T)
      let at = null
      for (let i = 0n; i < 4000n && !at; i++) {
        const c = { x: (1_000_000n + i * 37n) << 12n, y: (320n + (i % 9n)) << 12n, z: (2_000_000n + i * 11n) << 12n }
        let soft = true
        for (const [dx, dy, dz] of [[0, 0, 0], [3000, 0, 0], [12000, 0, 0], [30000, 3000, 0], [1000, 600, 300], [1000, -600, -300]]) if (hardness(kAt(c.x + BigInt(dx), c.y + BigInt(dy), c.z + BigInt(dz), 0)) > 1) soft = false
        if (soft) at = c
      }
      if (!at) return null
      C.setState({ position: { ...at }, cursor: { ...at }, anchor: { ...at }, scaleExp: 0, plane: 0, anchorPlane: 0, headPlane: 0 })
      window.__far = { at, T }
      faceWalkToward({ x: 1, y: 0, z: 0 })
      return `${at.x},${at.y},${at.z}`
    })
    console.log('here', S, here)
    if (!here) { failed++; continue }
    await page.waitForTimeout(8000)
    await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 1, y: 0, z: 0 }) })
    await page.waitForTimeout(2500)

    for (const scene of SCENES) {
      const set = await page.evaluate(async ([scene]) => {
        const ww = await import('/src/lib/wildWells/wildWells.ts')
        const wild = await import('/src/store/useWildWells.ts')
        const placed = await import('/src/store/useGravityWells.ts')
        const { wellField } = await import('/src/store/wellHold.ts')
        const { wellKey } = await import('/src/lib/gravityWell/wellRules.ts')
        const { at, T } = window.__far
        const cam = window.__camera
        const tanV = Math.tan((cam.fov * Math.PI) / 360), tanH = tanV * cam.aspect
        // A real wild well with a core of `core` gibsons (a pair if asked), found from the coordinates.
        const real = (core, pair = false) => {
          const tier = core <= 16 ? 0 : core <= 64 ? 1 : 2
          const n = BigInt(ww.TIERS[tier].n)
          for (let i = 0; i < 40000; i++) {
            const w = ww.wellOf(tier, (900_000n + BigInt(i)) << n, (300n + BigInt(i % 13)) << n, (1_900_000n + BigInt(i % 17)) << n, 0)
            if (w && w.core === core && w.pair === pair) return w
          }
          return null
        }
        // Where a thing `d` gibsons off stands to show at (nx, ny) on screen: you face along x, y is up.
        const spot = (d, nx, ny) => {
          const v = [1, ny * tanV, nx * tanH]; const l = Math.hypot(...v)
          return { x: at.x + BigInt(Math.round((v[0] / l) * d)), y: at.y + BigInt(Math.round((v[1] / l) * d)), z: at.z + BigInt(Math.round((v[2] / l) * d)) }
        }
        const wilds = [], placeds = [], said = []
        const addWild = (core, d, nx, ny, pair = false) => {
          const w = real(core, pair)
          if (!w) { said.push(`no wild well of core ${core}`); return }
          const s = spot(d, nx, ny)
          wilds.push({ ...ww.recentred(w, s.x, s.y, s.z, T), id: `near:${w.id}@${wilds.length}` })
          said.push(`wild core ${core}${pair ? ' pair' : ''} at ${Math.round(d)} (${(d / core).toFixed(0)} core radii)`)
        }
        const addPlaced = (cores, d, nx, ny) => {
          placeds.push({ owner: 'f'.repeat(64), id: `${cores}`.padStart(64, '0'), at: spot(d, nx, ny), plane: 0, cores, strength: '1', placed: 1 + placeds.length, createdAt: 1, out: false })
          said.push(`placed ${cores} cores at ${Math.round(d)} (${(d / cores).toFixed(0)} core radii)`)
        }
        const S = ww.SIGHT
        if (scene === 'sky') {
          addWild(256, 30 * 256, 0, 0.03)
          addWild(128, 0.9 * S[2], 0.55, 0.56)
          addWild(64, 0.5 * S[1], -0.5, 0.58)
          addWild(32, 0.9 * S[1], -0.62, 0.08)
          addWild(16, 22 * 16, 0.5, -0.14)
          addWild(8, 60 * 8, 0.1, -0.34)
          addWild(4, 0.9 * S[0], -0.45, -0.3)
          addWild(8, 0.5 * S[0], 0.55, -0.4, true)
        } else if (scene === 'sight') {
          const cores = [4, 8, 16, 32, 64, 128, 256]
          cores.forEach((c, i) => addWild(c, 0.9 * S[c <= 16 ? 0 : c <= 64 ? 1 : 2], i % 2 ? 0.42 : -0.42, -0.4 + i * 0.165))
        } else if (scene === 'close') {
          addWild(32, 8 * 32, 0.3, 0.12)
          addPlaced(8, 9 * 8, -0.35, -0.05)
        } else if (scene === 'placed') {
          const cores = [1, 2, 4, 8, 16, 32]
          cores.forEach((c, i) => addPlaced(c, 48 * c, i % 2 ? 0.42 : -0.42, -0.4 + i * 0.19))
        }
        wild.useWildWells.setState({ wells: wilds, blockAt: -Infinity })
        placed.useGravityWells.setState({ owners: placeds.length ? [{ owner: placeds[0].owner, wells: placeds }] : [] })
        // Shown at once, pulling nothing to speak of: you are outside every reach.
        wellField.set(placeds.map((p) => ({ key: wellKey(p), at: p.at, plane: 0, cores: p.cores, strength: 1 })), performance.now(), true)
        return said
      }, [scene])
      console.log(scene, S, JSON.stringify(set))
      for (const when of ['before', 'after']) {
        await page.evaluate(async (on) => { (await import('/src/lib/gravityWell/farSize.ts')).farSignSwitch.on = on }, when === 'after')
        await page.waitForTimeout(5000)
        await page.screenshot({ path: `${OUT}/${scene}-${w}x${h}-${when}.png` })
        console.log('shot', scene, S, when, JSON.stringify(await page.evaluate(async () => {
          const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
          const cs = C.getState(); const a = window.__far.at
          const rings = []
          window.__scene.traverse((o) => { if (o.isMesh && o.material?.uniforms?.uHalo && o.parent?.visible && o.visible) { const u = o.material.uniforms; rings.push({ far: +u.uFar.value.toFixed(2), rings: u.uRings.value, fade: +u.uFade.value.toFixed(2), scale: +o.scale.x.toFixed(1) }) } })
          return { moved: [Number(cs.cursor.x - a.x), Number(cs.cursor.y - a.y), Number(cs.cursor.z - a.z)], fov: window.__camera.fov, rings }
        })))
      }
    }
  } finally {
    await browser.close()
  }
  if (sent > 0) { console.log('EVENTS SENT (blocked):', sent); failed++ }
}
process.exit(failed ? 1 : 0)
