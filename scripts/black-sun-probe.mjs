/**
 * black-sun-probe.mjs: where the black sun's centre lands against MAIN's reticle just after load (owner, 2026-12-11:
 * "the reticle is centered within the survey ring but not within the black sun when I load the app").
 *
 * For each screen it loads the app as a returning player in LOCAL mode, opens MAIN, waits for the WALK eye to settle,
 * then projects the sun's centre with the real camera (its offset from the camera through the camera's turn and
 * projection, as lib/bearing.ts draws it) onto the scene canvas's box, and prints it against the reticle's own centre
 * (the box's left/top plus RETICLE_CENTRE), with a screenshot into the out dir.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket answered here (EOSE only).
 *
 * It also records the orbit from the first frames (the camera's offset from its target, normalised, and the fluid
 * walker's eye offset, lib/walkEye.ts walkGlide), each time it changes, so a tip of the look shows where it came from.
 *
 * Usage: start the dev server (npx vite --port 5461), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/black-sun-probe.mjs out-dir tag=url [tag=url ...]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const OUT = process.argv[2] ?? '/tmp/black-sun-probe'
const RUNS = (process.argv.length > 3 ? process.argv.slice(3) : ['shot=http://localhost:5461/']).map((a) => { const i = a.indexOf('='); return { tag: a.slice(0, i), url: a.slice(i + 1) } })
mkdirSync(OUT, { recursive: true })

const SCREENS = [
  { name: 'phone-412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 },
  { name: 'phone-390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 },
  { name: 'desktop-1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

for (const { tag: TAG, url: URL } of RUNS) for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })); localStorage.setItem('onosendai:menu-open', 'closed') } catch {} }, [pk, ns])
  // The orbit from the first frames: each change of its direction, with the walker's eye offset then.
  await page.addInitScript(() => {
    const log = window.__orbitTrace = []
    let walkEye = null
    let last = null
    let frame = 0
    const tick = () => {
      frame++
      if (window.__rig && !walkEye) import('/src/lib/walkEye.ts').then((m) => { walkEye = m }).catch(() => {})
      const r = window.__rig?.()
      if (r && log.length < 40) {
        const o = [0, 1, 2].map((i) => r.position[i] - r.target[i])
        const n = Math.hypot(...o) || 1
        const d = o.map((v) => +(v / n).toFixed(5))
        const key = d.join(',')
        if (key !== last) { last = key; log.push({ frame, dir: d, dist: +n.toFixed(3), target: r.target.map((v) => +v.toFixed(3)), glide: walkEye ? { ...walkEye.walkGlide } : null, fall: walkEye ? { ...walkEye.walkFall } : null }) }
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.goto(URL)
  await page.waitForFunction(() => !!window.__camera && !!window.__scene, null, { timeout: 120_000 })
  await page.waitForTimeout(8000)
  const boot = await page.evaluate(async () => (await import('/src/store/padMode.ts')).currentPadMode())
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active
  })
  const clearCards = () => page.evaluate(async () => {
    const wc = (await import('/src/store/whatChanged.ts')).useWhatChanged
    if (wc.getState().open) wc.getState().dismiss()
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  })
  await page.waitForTimeout(6000)
  await clearCards(); await page.waitForTimeout(1500); await clearCards(); await page.waitForTimeout(1500)

  const read = await page.evaluate(async () => {
    const m = await import('/src/hooks/virtualCursor.ts')
    const cam = window.__camera
    let group = null
    window.__scene.traverse((o) => { if (!group && o.isMesh && o.geometry?.type === 'RingGeometry' && o.geometry.parameters?.innerRadius === 372) group = o.parent?.parent ?? null })
    if (!group) return { error: 'no sun' }
    const off = group.position.clone().sub(cam.position)
    const inv = cam.quaternion.clone().invert()
    const view = off.clone().applyQuaternion(inv)
    const ndc = view.clone().applyMatrix4(cam.projectionMatrix)
    const canvas = document.querySelector('canvas[data-scene="main"]')
    const cr = canvas.getBoundingClientRect()
    const sun = { x: cr.left + (ndc.x + 1) / 2 * cr.width, y: cr.top + (1 - ndc.y) / 2 * cr.height }
    const r = document.querySelector('.terrain-crosshair')
    const b = r?.getBoundingClientRect()
    const ret = b ? { x: b.left + m.RETICLE_CENTRE.x, y: b.top + m.RETICLE_CENTRE.y } : null
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    // The camera's look as pitch (above the horizon, degrees) and its forward in render space.
    const fwd = cam.getWorldDirection(cam.position.clone())
    return {
      mode: (await import('/src/store/padMode.ts')).currentPadMode(),
      walking: cs.walking,
      inner: { w: innerWidth, h: innerHeight },
      canvas: { left: cr.left, top: cr.top, w: cr.width, h: cr.height },
      sun, reticle: ret,
      dx: ret ? sun.x - ret.x : null, dy: ret ? sun.y - ret.y : null,
      fwd: [fwd.x, fwd.y, fwd.z].map((v) => +v.toFixed(5)),
      sunDir: off.clone().normalize().toArray().map((v) => +v.toFixed(5)),
      projOffset: [cam.projectionMatrix.elements[8], cam.projectionMatrix.elements[9]].map((v) => +v.toFixed(5)),
      view: cam.view ? { ...cam.view } : null,
      fov: cam.fov,
      trace: window.__orbitTrace,
    }
  })
  console.log(JSON.stringify({ screen: name, tag: TAG, boot, entered, ...read }))
  await page.screenshot({ path: `${OUT}/${TAG}-${name}.png` })
  await ctx.close()
}
await browser.close()
