/**
 * swarm-joystick-shots.mjs: pictures of the swarm pod's held stick (terrain/swarmJoystick.ts) in the real app, on a
 * held clock so each is at an exact moment of the launch timeline (lib/swarm/panelMotion.ts): at rest; LAUNCH held for
 * 600 ms (lifted, the lid up), 1.04 s (the lever on, the yellow light), 2.1 s (the red button in and lit), 2.99 s (the
 * bar all but full, the trigger still out) and 3.4 s (the trigger pulled, the salvo); and let go. At each of SIZES
 * (default 390x844t,884x925t,1440x900; t = with a finger). With STRIP=1 it also saves a close crop of the stick at
 * twelve moments of the sequence (strip-<size>-<nn>-<ms>.png). On a dev server with ?swarm=1 (the preview grant).
 * Nothing reaches a relay: every socket is answered here. It prints the stick's spots on the screen (PodHold's
 * window.__podSpots) and its triangles and draw calls (window.__joystick).
 *
 * Usage: start the dev server (npx vite --port 5385), then
 *   OUT=<dir> node scripts/swarm-joystick-shots.mjs [http://localhost:5385/]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const URL = (process.argv[2] ?? 'http://localhost:5385/').replace(/\/?$/, '/') + '?swarm=1'
const OUT = process.env.OUT ?? '/tmp/swarm-joystick-shots'
mkdirSync(OUT, { recursive: true })
const sizes = (process.env.SIZES || '390x844t,884x925t,1440x900').split(',').map((s) => { const t = s.endsWith('t'); const [w, h] = s.replace('t', '').split('x').map(Number); return { w, h, touch: t, name: `${w}x${h}` } })
const browser = await chromium.launch({ headless: false, args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const size of sizes) {
    const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1 })
    await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => console.error('pageerror', e.message))
    if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    await page.goto(URL, { waitUntil: 'load' })
    await page.waitForFunction(() => !!window.__terrainBlocks && !!window.__swarm, null, { timeout: 240_000 })
    await page.waitForTimeout(3000)
    for (let i = 0; i < 3; i++) { const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!got) break; await page.waitForTimeout(400) }
    if (!size.touch) { await page.keyboard.press('KeyM'); await page.waitForTimeout(800) }
    await page.waitForFunction(() => !!window.__terrainBlocks.session() && window.__terrainBlocks.state().active, null, { timeout: 120_000 }).catch(() => {})
    await page.evaluate(() => { const st = window.__terrainBlocks.state(); st.selectSlot(st.inventory.hotbar.findIndex((id) => id === 1002)) })
    await page.waitForTimeout(2500)
    // The world drawn and the stick in the hand (a loaded machine can take a while).
    await page.waitForFunction(() => !!window.__podSpots && !!document.querySelector('.terrain-held--pod canvas'), null, { timeout: 180_000 })
    await page.waitForTimeout(3000)
    const spots = () => page.evaluate(() => { const s = window.__podSpots; if (!s) return null; const o = {}; for (const [k, v] of Object.entries(s)) o[k] = Array.isArray(v) ? v.map(Math.round) : Math.round(v * 100) / 100; return o })
    // The held clock: each step runs the timers and one frame, then waits for the software renderer to draw it.
    await page.clock.install()
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 20_000)
    let at = 0
    // Two frames, 34 ms of the held clock, counted in `at`.
    const frame = async () => { await page.clock.runFor(17); await page.waitForTimeout(700); await page.clock.runFor(17); await page.waitForTimeout(500); at += 34 }
    /** Moves the hold on to `ms` from its start, in steps under a beat once the salvo is on, so every missile's timer fires. */
    const to = async (ms) => { ms -= 34; while (at < ms) { const step = at >= 2950 ? Math.min(25, ms - at) : Math.min(ms - at, 2950 - at); await page.clock.fastForward(step); at += step } await frame() }
    // A close crop round the stick: from its spots, with room for the lid and the wires.
    const crop = async () => {
      const s = await spots()
      const pts = Object.values(s ?? {}).filter(Array.isArray)
      if (!pts.length) return undefined
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length
      const side = Math.round(Math.min(size.w, size.h) * 0.46)
      const x = Math.max(0, Math.min(size.w - side, Math.round(cx - side / 2))), y = Math.max(0, Math.min(size.h - side, Math.round(cy - side * 0.45)))
      return { x, y, width: side, height: side }
    }
    const shot = async (name) => {
      await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 180_000 })
      const clip = await crop()
      if (clip) await page.screenshot({ path: `${OUT}/${size.name}-${name}-close.png`, clip, timeout: 180_000 })
      console.log(size.name, name, JSON.stringify(await spots()))
    }
    await frame()
    await shot('0-rest')
    console.log(size.name, 'stick', JSON.stringify(await page.evaluate(() => window.__joystick ?? null)))
    await page.evaluate(() => window.__swarm.holdLaunch())
    at = 0
    const strip = process.env.STRIP ? [40, 150, 600, 1040, 1600, 2100, 2350, 2600, 2990, 3060, 3400] : []
    const named = { 600: '1-lifted-600ms', 1040: '2-hold-1s', 2100: '3-hold-2s', 2990: '4-hold-3s', 3400: '5-trigger-pulled' }
    const times = [...new Set([...strip, 600, 1040, 2100, 2990, 3400])].sort((a, b) => a - b)
    let n = 0
    for (const ms of times) {
      await to(ms)
      if (named[ms]) await shot(named[ms])
      if (strip.includes(ms)) { const clip = await crop(); await page.screenshot({ path: `${OUT}/strip-${size.name}-${String(n++).padStart(2, '0')}-${ms}ms.png`, clip, timeout: 180_000 }) }
    }
    console.log(size.name, 'stick in the salvo', JSON.stringify(await page.evaluate(() => window.__joystick ?? null)))
    await page.evaluate(() => window.__swarm.releaseLaunch())
    await page.clock.fastForward(110); await frame()
    if (process.env.STRIP) { const clip = await crop(); await page.screenshot({ path: `${OUT}/strip-${size.name}-${String(n++).padStart(2, '0')}-release.png`, clip, timeout: 180_000 }) }
    await page.clock.fastForward(900); await frame()
    await shot('6-released')
    await ctx.close()
  }
} finally {
  await browser.close()
}
