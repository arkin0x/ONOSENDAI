/**
 * well-build-round-2027-01-01.mjs - the `?wellbuild=1` sandbox round of 2027-01-01 (src/store/wellBuilds.ts,
 * src/lib/wellGrid/collide.ts, src/lib/wellGrid/shardWalls.ts): three scenes on the sandbox well's +y face.
 *
 * | Scene | What |
 * |---|---|
 * | stair | a 5-step stair of blocks ahead; walked up and back down, a frame every few tenths of a second, put together as two strips (stair-up, stair-down) |
 * | origin | a shard whose body floats 2 gibsons over its origin, placed on the ground through the real press: it settles onto the ground, its origin under it (origin-placed); the page reloaded, the same view (origin-reloaded) |
 * | still | a still shard (a low six-sided platform) ahead: walked into and held at its side (still-side), then a jump onto it and standing on its top (still-top) |
 *
 * Every build is set straight into this device's storage, as the sandbox keeps them. LOCAL: a fresh key, every socket
 * answered here, every other host blocked; the origin is a sandbox (nothing is sent) and the stub counts any event anyway.
 *
 * Usage: start the dev server, then
 *   node scripts/well-build-round-2027-01-01.mjs [http://127.0.0.1:5173/] [out dir] [412x915 1440x900 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL0 = 'http://127.0.0.1:5173/', OUT = 'well-build-round', ...SIZES] = process.argv
const URL = URL0 + (URL0.includes('?') ? '&' : '?') + 'wellbuild=1'
mkdirSync(OUT, { recursive: true })
const ONLY = (process.env.ONLY ?? 'stair,origin,still').split(',')
let sent = 0
let failed = false

for (const S of SIZES.length ? SIZES : ['412x915', '1440x900']) {
  const [w, h] = S.split('x').map(Number)
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  try {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 1000, hasTouch: w < 1000, deviceScaleFactor: 1 })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => console.log('page error', e.message))
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && (process.env.DEBUG || /shader|GLSL|THREE|WebGL|program|wellbuild|WellBuild/i.test(m.text()))) console.log('console', m.type(), m.text().slice(0, 1500)) })
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(() => {
      try { performance.setResourceTimingBufferSize(100000) } catch {}
      window.__imp = (p) => {
        const seen = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => { try { return new URL(n).pathname === p } catch { return false } })
        return import(seen.length ? seen[seen.length - 1] : p)
      }
    })
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])

    const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
    /** The page loaded and into TERRAIN, as a player arrives. */
    const arrive = async () => {
      await page.goto(URL, { waitUntil: 'load' })
      await page.waitForTimeout(9000)
      await page.keyboard.press('Escape')
      await page.evaluate(async () => {
        const tu = (await window.__imp('/src/store/useTutorial.ts')).useTutorial
        if (tu.getState().active) tu.getState().end('skipped')
        const nc = (await window.__imp('/src/newcomer/useNewcomer.ts')).useNewcomer
        nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      })
      await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
      await page.waitForTimeout(800)
      if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
      await page.evaluate(async () => { (await window.__imp('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false }) })
      await page.evaluate(async () => (await window.__imp('/src/store/padMode.ts')).enterTerrainMode())
      await page.waitForTimeout(4000)
    }
    await arrive()

    /** The shards of this round saved in the workshop, as your own are: a floating crystal and a low platform. */
    const shards = () => page.evaluate(async () => {
      const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
      const c = [0.3, 0.95, 1], d = [0.1, 0.35, 0.6], e = [0.95, 0.45, 0.2]
      // A crystal whose whole body is 2 to 5 gibsons over its origin: placed, it settles down onto the ground.
      const fv = [[0, 2, 0], [0.5, 3.2, 0], [0, 3.2, 0.5], [-0.5, 3.2, 0], [0, 3.2, -0.5], [0, 5, 0]].map((p, i) => ({ p: p.map((x) => Math.round(x * 4)), c: i === 5 || i === 0 ? c : d }))
      const floating = { id: 'wellround-floating', name: 'Floating crystal', unit: 0, extent: 16, mode: 'solid', vertices: fv, faces: [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]], up: false, spin: 0, extra: { constrain: 'opaque' } }
      // A low six-sided platform, 1.5 gibsons tall, 2.5 across from its middle: stood on after a jump.
      const pv = []
      for (const y of [0, 1.5]) for (let q = 0; q < 6; q++) { const a = (q / 6) * Math.PI * 2; pv.push({ p: [Math.round(Math.cos(a) * 10), Math.round(y * 4), Math.round(Math.sin(a) * 10)], c: y ? c : e }) }
      const pf = []
      for (let q = 0; q < 6; q++) { const n = (q + 1) % 6; pf.push([q, n, 6 + n], [q, 6 + n, 6 + q]) }
      for (let q = 1; q < 5; q++) { pf.push([0, q + 1, q], [6, 6 + q, 6 + q + 1]) }
      const platform = { id: 'wellround-platform', name: 'Platform', unit: 0, extent: 16, mode: 'solid', vertices: pv, faces: pf, up: false, spin: 0, extra: { constrain: 'opaque' } }
      for (const m of [floating, platform]) if (!W.getState().shards.some((x) => x.id === m.id)) W.getState().addShard(m, m.name, m.id)
      return W.getState().shards.filter((x) => x.id.startsWith('wellround-')).length
    })
    console.log(S, 'shards', await shards())

    /** The sandbox well planted with the top of its +y face 3 gibsons under your feet, its builds as given (cells by key). */
    const plant = (blocks, shardCells) => page.evaluate(async ([blocks, shardCells]) => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const C = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const h = C.cursor ?? C.position
      const at = { x: h.x, y: h.y - BigInt(wb.SANDBOX_CORES + 3), z: h.z }
      const well = wb.placedWell(at, C.plane)
      localStorage.setItem(`onosendai:well-build:cells:${well.id}`, JSON.stringify({ v: 1, blocks, shards: shardCells.shards ?? {}, sinks: shardCells.sinks ?? {} }))
      localStorage.setItem('onosendai:well-build:placed', JSON.stringify({ x: at.x.toString(), y: at.y.toString(), z: at.z.toString(), plane: C.plane }))
      wb.resetWellBuildForTest()
      wb.startWellBuild()
      return { r: well.grid.r, id: well.id.slice(0, 16) }
    }, [blocks, shardCells])
    const where = () => page.evaluate(async () => {
      const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
      const w = wb.useWellBuilds.getState().wells[0]
      if (!w) return null
      const Cc = new Float64Array(3)
      const slot = wellField.slotOf(w.key)
      if (slot < 0 || !wellField.centreOf(slot, Cc)) return null
      const d = [wellWalker.p[0] - Cc[0], wellWalker.p[1] - Cc[1], wellWalker.p[2] - Cc[2]]
      const b = wb.buildsOf(w.id)
      return { over: +(Math.hypot(...d) - w.grid.r).toFixed(3), cell: g.cellOf(w.grid, d[0], d[1], d[2]), d: d.map((x) => +x.toFixed(3)), grounded: wellWalker.grounded, onCore: wellWalker.onCore, shards: [...b.shards.keys()], sinks: Object.fromEntries(b.sinks) }
    })
    const shot = async (name) => {
      if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
      const buf = await page.screenshot({ timeout: 120000, path: name ? `${OUT}/${S}-${name}.png` : undefined })
      console.log(S, name ?? 'frame', JSON.stringify(await where()))
      return buf
    }
    const look = (d) => page.evaluate(async (d) => { (await window.__imp('/src/lib/walkLook.ts')).faceWalkToward({ x: d[0], y: d[1], z: d[2] }) }, d)
    const walk = (gravity) => page.evaluate(async (gravity) => { const w = (await window.__imp('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(gravity); w.getState().enter() }, gravity)
    const key = (code, down) => page.evaluate(async ([code, down]) => {
      const k = await window.__imp('/src/hooks/useKeyboard.ts')
      if (down) k.walkKeyDown({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
      else k.walkKeyUp(code)
    }, [code, down])
    /** Frames side by side, scaled to `height` pixels, as one picture. */
    const strip = async (bufs, name, height = 360) => {
      const p2 = await ctx.newPage()
      const imgs = bufs.map((b) => `<img src="data:image/png;base64,${b.toString('base64')}" style="height:${height}px;margin-right:4px">`).join('')
      await p2.setContent(`<html><body style="margin:0;background:#000;display:flex;width:max-content">${imgs}</body></html>`)
      await p2.waitForTimeout(500)
      await p2.screenshot({ path: `${OUT}/${S}-${name}.png`, fullPage: true })
      await p2.close()
    }
    /** Floating still, the well planted under you, then gravity on: you come down onto its core. */
    const setUp = async (blocks, shardCells) => {
      await walk(false)
      await page.waitForTimeout(2500)
      console.log(S, 'planted', JSON.stringify(await plant(blocks, shardCells)))
      await page.waitForTimeout(1000)
      await walk(true)
      await page.waitForTimeout(8000)
    }
    // The +y face's middle: cell (2, 32, 32) is under the spawn; i runs along +x there, j along +z.
    const F = 2

    if (ONLY.includes('stair')) {
      // Five steps up along +x from i 35 (step n is layers 0 to n), the top running on, 9 cells wide.
      const blocks = {}
      for (let i = 35; i <= 48; i++) for (let j = 28; j <= 36; j++) for (let k = 0; k <= Math.min(i - 35, 4); k++) blocks[`${F}:${i}:${j}:${k}`] = k % 2 ? 4 : 1
      await setUp(blocks, {})
      await look([1, -0.12, 0])
      await page.waitForTimeout(2500)
      const up = [await shot('stair-start')]
      await key('KeyW', true)
      for (let n = 0; n < 9; n++) { await page.waitForTimeout(350); up.push(await shot(null)) }
      await key('KeyW', false)
      await page.waitForTimeout(1500)
      up.push(await shot('stair-top'))
      await strip(up, 'stair-up')
      const top = await where()
      if (!top || top.over < 3.5) { console.log(S, 'FAIL stair: not at the top', JSON.stringify(top)); failed = true }
      // Turned round, and down again.
      await look([-1, -0.12, 0])
      await page.waitForTimeout(2000)
      const down = [await shot(null)]
      await key('KeyW', true)
      for (let n = 0; n < 9; n++) { await page.waitForTimeout(350); down.push(await shot(null)) }
      await key('KeyW', false)
      await page.waitForTimeout(1500)
      down.push(await shot('stair-bottom'))
      await strip(down, 'stair-down')
      const end = await where()
      if (!end || end.over > 0.05) { console.log(S, 'FAIL stair: not back on the core', JSON.stringify(end)); failed = true }
    }

    if (ONLY.includes('origin')) {
      await setUp({}, {})
      await look([1, -0.35, 0])
      await page.waitForTimeout(2500)
      // The floating crystal in hand, placed through the real press where the cross meets the ground.
      const placed = await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
        const { terrainInput } = await window.__imp('/src/terrain/terrainInput.ts')
        T.getState().toSlot({ kind: 'shard', id: 'wellround-floating' }, 5)
        T.setState({ inventory: { ...T.getState().inventory, slot: 5 } })
        await new Promise((r) => setTimeout(r, 1500))
        const aim = wb.wellAim.now
        terrainInput.action = { kind: 'place', at: null }
        await new Promise((r) => setTimeout(r, 1500))
        // Empty hands for the picture.
        T.setState({ inventory: { ...T.getState().inventory, slot: 8 } })
        const w = wb.useWellBuilds.getState().wells[0]
        return { target: aim?.target ?? null, shards: [...wb.buildsOf(w.id).shards.keys()] }
      })
      console.log(S, 'origin press', JSON.stringify(placed))
      if (!placed.shards.some((k) => Number(k.split(':')[3]) < 0)) { console.log(S, 'FAIL origin: not kept under the ground'); failed = true }
      await look([1, -0.15, 0])
      await page.waitForTimeout(2500)
      await shot('origin-placed')
      // Reloaded: the same well from this device's storage, the same view.
      await arrive()
      await shards()
      await walk(true)
      await page.waitForTimeout(8000)
      await look([1, -0.15, 0])
      await page.waitForTimeout(3000)
      await shot('origin-reloaded')
      const kept = await where()
      if (!kept || !kept.shards.some((k) => Number(k.split(':')[3]) < 0)) { console.log(S, 'FAIL origin: gone after the reload', JSON.stringify(kept)); failed = true }
    }

    if (ONLY.includes('still')) {
      // The platform 7 cells ahead along +x, its origin on the ground.
      await setUp({}, { shards: { [`${F}:40:32:0`]: 'wellround-platform' }, sinks: { [`${F}:40:32:0`]: 0 } })
      await look([1, -0.1, 0])
      await page.waitForTimeout(2500)
      await key('KeyW', true)
      await page.waitForTimeout(3500)
      await shot('still-side')
      const side = await where()
      // Up against its side: a jump, W let go over its top, and you come down standing on it.
      await key('Space', true); await page.waitForTimeout(80); await key('Space', false)
      await page.waitForTimeout(450)
      await key('KeyW', false)
      await page.waitForTimeout(2500)
      await look([1, -0.35, 0.2])
      await page.waitForTimeout(1500)
      await shot('still-top')
      const top = await where()
      if (!side || side.over > 0.05 || side.d[0] > 5.5) { console.log(S, 'FAIL still: not held at its side', JSON.stringify(side)); failed = true }
      if (!top || Math.abs(top.over - 1.5) > 0.2 || !top.grounded) { console.log(S, 'FAIL still: not standing on its top', JSON.stringify(top)); failed = true }
    }
  } finally {
    await browser.close()
  }
}
console.log('events sent', sent)
if (failed || sent) process.exit(1)
