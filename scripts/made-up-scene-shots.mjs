/**
 * made-up-scene-shots.mjs: a scene of made-up shapes as this app draws it, the reference the scene tool of
 * cyberspace-mcp is compared with (arkin0x/cyberspace-mcp, src/scene). Offline and LOCAL with a throwaway key:
 * nothing is published, and nothing in it is a real place or a kit piece.
 *
 * Usage: node scripts/made-up-scene-shots.mjs <address> <folder>. The scene and its views are made-up-scene.json.
 */
import fs from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
const [BASE = 'http://localhost:5173/', OUT = 'shots'] = process.argv.slice(2)
fs.mkdirSync(OUT, { recursive: true })
const { shapes, things, shots } = JSON.parse(fs.readFileSync(new URL('./made-up-scene.json', import.meta.url)))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now(); const log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4), ...a)
const SIZES = { wide: { width: 1440, height: 900, dsf: 1 }, phone: { width: 390, height: 844, dsf: 1.5 } }
let browser
try {
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  for (const size of (process.env.SIZES ?? 'wide,phone').split(',')) {
    const V = SIZES[size]
    const ctx = await browser.newContext({ viewport: { width: V.width, height: V.height }, deviceScaleFactor: V.dsf, serviceWorkers: 'block', ...(size === 'phone' ? { isMobile: true, hasTouch: true } : {}) })
    const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/
    await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => {
      if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
      ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return }
        if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
        else if (m[0] === 'EVENT' || m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) })
    })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => log('PAGE ERROR', e.message.slice(0, 200)))
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) }, [pk, ns])
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 240000 })
    await page.waitForFunction(() => !!window.__store && !!window.__camera && !!window.__shards, null, { timeout: 240000 })
    log(size, 'app up')
    await page.evaluate(async () => {
      if (window.__store.getState().live !== false) throw new Error('not LOCAL')
      window.__store.setState({ signEvent: () => new Promise(() => {}) })
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer; nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    }).catch((e) => log('setup', String(e).slice(0, 200)))
    await page.addStyleTag({ content: 'body *{visibility:hidden!important} .scene-view, .scene-view *{visibility:visible!important}' })
    await sleep(3000)
    for (const { name, from, dir, pin, set, looks = ['clean'] } of shots) {
      await page.evaluate(async ({ shapes, things: all, set, from }) => {
        const { fromPayload } = await import('/node_modules/sno-core/dist/shards.js')
        const s = window.__store.getState(), p = s.position
        window.__shards.setState({ discovered: [] })
        // Everything the app draws of its own, seen with no shard about, stays out of the picture: the grid's lines, room boxes, your spawn.
        const bare = async () => { for (let k = 0; k < 6; k++) { await new Promise((r) => setTimeout(r, 700)); window.__scene.traverse((o) => { if (o.isMesh || o.isLine || o.isPoints || o.isSprite) o.layers.disableAll() }) } }
        if (!window.__store.getState().walking) (await import('/src/store/padMode.ts')).enterWalk({ noFall: true })
        await bare()
        const models = shapes.map((q, i) => fromPayload(q, 'x' + i))
        const things = all.filter((t) => (t.set ?? null) === set).map((t) => ({ ...t, model: models[t.shape] }))
        window.__n = (window.__n ?? 0) + 1
        const items = things.map((t, i) => ({ eventId: (0x7000 + window.__n * 1000 + i).toString(16).padStart(64, '0'), bagId: 'made-up', lookupId: 'made-up' + window.__n, author: s.identity.pubkey, at: { x: p.x + BigInt(t.at[0] - from[0]), y: p.y + BigInt(t.at[1] - from[1]), z: p.z + BigInt(t.at[2] - from[2]) }, plane: s.plane, height: t.height, createdAt: 1792700000, type: 'shard', shard: t.model }))
        window.__shards.getState().addDiscovered(items)
      }, { shapes, things, set: set ?? null, from })
      await page.evaluate(async ({ dir, pin }) => {
        const cam = window.__camera
        delete cam.updateMatrixWorld; delete cam.updateWorldMatrix; for (const k of ['x', 'y', 'z']) Object.defineProperty(cam.position, k, { value: 0, writable: true, enumerable: true, configurable: true }); window.__fogFixed = undefined
        const m = await import('/src/store/padMode.ts')
        if (!window.__store.getState().walking) m.enterWalk({ noFall: true })
        if (dir) (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: dir[0], y: dir[1], z: dir[2] })
        window.__pin = pin ?? null
      }, { dir: dir ?? null, pin })
      await sleep(6000)
      if (dir) { await page.evaluate(async (dir) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: dir[0], y: dir[1], z: dir[2] }), dir); await sleep(2500) }
      if (pin) await page.evaluate((pin) => {
        const cam = window.__camera, g = cam.position.clone().set(0, 0, 0)
        // The walker's own gibson is the render origin, its middle at 0: pin.at is measured from the scene's origin.
        const at = cam.position.clone().set(pin.at[0] - pin.from[0] - 0.5, pin.at[1] - pin.from[1] - 0.5, -(pin.at[2] - pin.from[2] - 0.5))
        const f = pin.ahead, m = cam.matrix.clone().lookAt(g, g.clone().set(f[0], f[1], -f[2]), g.clone().set(0, 1, 0)).setPosition(at)
        const inv = m.clone().invert()
        // The rig moves the camera every frame; what is drawn is this.
        cam.updateMatrixWorld = cam.updateWorldMatrix = function () { this.matrixWorld.copy(m); this.matrixWorldInverse.copy(inv) }
        for (const k of ['x', 'y', 'z']) { const v = at[k]; Object.defineProperty(cam.position, k, { get: () => v, set() {}, enumerable: true, configurable: true }) }
        window.__fogFixed = pin.fog
      }, { ...pin, from })
      for (const look of looks) {
        await page.evaluate(async (look) => { const L = (await import('/src/store/useLayers.ts')).useLayers; const on = look === 'full'; for (const k of ['dots', 'boxes', 'nebulas', 'sprites', 'hxWalls']) L.getState().setLayer(k, on) }, look)
        await sleep(3500)
        const info = await page.evaluate(() => { const c = window.__camera; const e = c.matrixWorld.elements; return { at: [e[12], e[13], e[14]].map((n) => +n.toFixed(3)), ahead: [-e[8], -e[9], -e[10]].map((n) => +n.toFixed(4)), fov: +c.fov.toFixed(2), fog: [window.__fog?.near, window.__fog?.far], walking: window.__store.getState().walking, dpr: window.__gl.getPixelRatio(), kinds: window.__scene.children.length } })
        await page.screenshot({ path: `${OUT}/${name}-${size}-app-${look}.png`, timeout: 60000 })
        log(name, size, look, 'time', Date.now() / 1000, JSON.stringify(info))
      }
    }
    await ctx.close()
  }
} catch (e) { log('FAILED', String(e.stack).slice(0, 800)); process.exitCode = 1 } finally { await browser?.close().catch(() => {}) }
