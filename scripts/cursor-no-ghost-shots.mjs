/**
 * cursor-no-ghost-shots.mjs: VIEW's cursor with a sprite in it (owner, 2026-12-22, of the avatar's wire ball there: "it
 * hinders looking at things like sprites"), photographed at 390x844 with a finger and 1440x900 with a mouse: a hop that
 * lands on the cursor; the same with the terrain's dots off, to tell what the dot in the middle is; and a hop that lands
 * short of the cursor, where the ball stays. The place and the sprite are made up.
 *
 * Nothing reaches a relay: every request that is not local is refused, every socket is answered here.
 *   node scripts/cursor-no-ghost-shots.mjs [http://localhost:5317/] [out dir] [after|before]
 * `before` photographs a build with the ball in the cursor. Exits 1 when a check fails.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [URL_ = 'http://localhost:5317/', OUT = '/tmp/cursor-no-ghost', TAG = 'after'] = process.argv.slice(2)
const after = TAG === 'after'
mkdirSync(OUT, { recursive: true })
let bad = 0, last = null
const say = (ok, w) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} [${TAG}] ${w}`) }
const SIZES = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
]
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const { name, ...opts } of SIZES) {
    const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: local'])) }) })
    const page = last = await ctx.newPage()
    page.on('pageerror', (e) => say(false, `${name} page error: ${e.message}`))
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    const S = (fn, a) => page.evaluate(fn, a)
    await page.goto(URL_)
    await page.waitForFunction(() => !!window.__store && !!window.__scene && !!window.__camera, null, { timeout: 120000 })
    await page.waitForTimeout(9000)
    // A quiet place in a hop of height 6 (its 64 ends 54 to the right), then VIEW from MAIN.
    await S(async () => {
      window.__store.setState({ signEvent: () => new Promise(() => {}) })
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const low = (n) => ((n >> 6n) << 6n) + 10n, p = { x: low(10436878108191043394657328n), y: low(6482171450978586118748672n), z: low(26980298092821694634498936n) }
      window.__store.setState({ position: { ...p }, cursor: { ...p }, anchor: { ...p }, plane: 1, headPlane: 1, anchorPlane: 1, exploreIndex: null, focus: null, spectate: null, scaleExp: 0 })
      ;(await import('/src/store/padMode.ts')).enterTerrainMode()
    })
    await page.waitForTimeout(4000)
    await S(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
    await page.waitForTimeout(3000)
    // The sprite: five lights round the cursor's cube, held there.
    await S(async () => {
      await import('/src/scene/Sprites.tsx')
      const sprite = { id: 'made-up', idBytes: Uint8Array.from({ length: 33 }, (_, i) => (i * 37 + 55) & 255), lights: 5, reachQ: 200, boidSeed: Uint8Array.from([1, 2, 3, 5]), side: 'blue', hardness: 7, hue: 128 }
      const frame = { state: 'glide', block: 1, count: 0, sprites: [sprite], centre: new Float64Array(3), units: new Float64Array(3), rho: new Float32Array([0.42]), cls: new Uint8Array([4]) }
      const A = ['x', 'y', 'z']
      window.__sprites.source = () => {
        const mesh = window.__scene.getObjectByName('sprite-lights'), cube = window.__scene.getObjectByName('cursor-cell')
        frame.count = mesh && cube ? 1 : 0
        if (!frame.count) return frame
        const s = window.__store.getState(), axes = s.axes(), cell = 2 ** s.scaleExp
        mesh.updateWorldMatrix(true, false); cube.updateWorldMatrix(true, false)
        const inv = mesh.matrixWorld.clone().invert().elements, w = cube.matrixWorld.elements.slice(12, 15)
        const l = [0, 1, 2].map((r) => inv[r] * w[0] + inv[4 + r] * w[1] + inv[8 + r] * w[2] + inv[12 + r])
        ;[axes.right, axes.up, axes.out].forEach((a, i) => { const k = A.indexOf(a.axis); frame.centre[k] = (l[i] * a.dir + 0.5) * cell; frame.units[k] = (w[i] * a.dir * cell + 5000) * 65536 })
        return frame
      }
    })
    // The app's own calibration may have run since: the low hop limit is set each time.
    const aim = (dx) => S((dx) => { window.__calibration.setState({ hopHeight: 6, sidestepHeight: 4 }); const { position: p } = window.__store.getState(); window.__store.setState({ cursor: { ...p, x: p.x + BigInt(dx), y: p.y - 4n } }) }, dx)
    // Close up and from an angle, as the owner's picture is; from further off where the ball is short of the cursor.
    const look = (far) => S((far) => {
      const st = window.__scene.__r3f.root.getState(), c = st.controls, cube = window.__scene.getObjectByName('cursor-cell')
      if (!c) return 'no controls'
      cube.updateWorldMatrix(true, false)
      const n = Math.hypot(0.55, 0.5, 1)
      c.target.setFromMatrixPosition(cube.matrixWorld)
      st.camera.position.set(c.target.x + 0.55 / n * far, c.target.y + 0.5 / n * far, c.target.z + far / n)
      c.update()
      return 'ok'
    }, far)
    const read = () => S(() => {
      const of = (n) => { const o = window.__scene.getObjectByName(n); if (!o) return null; o.updateWorldMatrix(true, false); return o.matrixWorld.elements.slice(12, 15).map((v) => Math.round(v * 100) / 100) }
      const s = window.__store.getState()
      return { view: s.viewing(), ball: of('landing-ghost'), cube: of('cursor-cell'), sprite: window.__scene.getObjectByName('sprite-lights')?.geometry.instanceCount ?? 0 }
    })
    const dots = (on) => S(async (on) => { (await import('/src/store/useLayers.ts')).useLayers.setState({ dots: on }) }, on)
    for (const [state, dx, dotsOn] of [['on-cursor', 7, true], ['on-cursor-dots-off', 7, false], ['lands-short', 58, true]]) {
      await dots(dotsOn); await aim(dx)
      await page.waitForTimeout(2500)
      const looked = await look(state === 'lands-short' ? 14 : 5)
      if (looked !== 'ok') console.log(looked)
      await page.waitForTimeout(3000)
      const r = await read(), inside = !!r.ball && !!r.cube && r.ball.every((v, i) => Math.abs(v - r.cube[i]) < 0.92)
      const right = state === 'lands-short' ? !!r.ball && !inside : after ? !r.ball : inside
      say(r.view && !!r.cube && r.sprite > 0 && right, `${name} ${state}: ${JSON.stringify(r)}`)
      await page.screenshot({ path: `${OUT}/${TAG}-${state}-${name}.png`, timeout: 120000 })
    }
    await ctx.close()
  }
} catch (e) { say(false, `stopped: ${e.stack}`); await last?.screenshot({ path: `${OUT}/${TAG}-stopped.png` }).catch(() => {}) } finally { await browser.close() }
process.exit(bad ? 1 : 0)
