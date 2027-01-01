/**
 * well-build-round-2027-01-01.mjs - the `?wellbuild=1` sandbox round of 2027-01-01 (src/store/wellBuilds.ts,
 * src/lib/wellGrid/collide.ts, src/lib/wellGrid/shardWalls.ts): three scenes on the sandbox well's +y face.
 *
 * | Scene | What |
 * |---|---|
 * | stair | a 5-step stair of blocks ahead; walked up and back down, a frame every few tenths of a second, put together as two strips (stair-up, stair-down) |
 * | origin | a shard whose body floats 2 gibsons over its origin, lined up (its ghost already settled: origin-ghost) and placed on the ground through the real press: it settles onto the ground, its origin under it (origin-placed); the page reloaded, the same view (origin-reloaded) |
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
      // Model units of one gibson at unit 0; a fraction is in ticks (120 a unit).
      const at = (q) => { const t = q.map((x) => Math.round(x * 120)); const p = t.map((x) => Math.floor(x / 120)); const r = t.map((x, n) => x - p[n] * 120); return r.some((x) => x) ? { p, t: r } : { p } }
      const fv = [[0, 2, 0], [0.5, 3.2, 0], [0, 3.2, 0.5], [-0.5, 3.2, 0], [0, 3.2, -0.5], [0, 5, 0]].map((q, i) => ({ ...at(q), c: i === 5 || i === 0 ? c : d }))
      const floating = { id: 'wellround-floating', name: 'Floating crystal', unit: 0, extent: 16, mode: 'solid', vertices: fv, faces: [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]], up: false, spin: 0, extra: { constrain: 'opaque' } }
      // A low six-sided platform, 1.5 gibsons tall, 2.5 from its middle to a corner, a flat side toward you: stood on after a jump.
      const pv = []
      for (const y of [0, 1.5]) for (let q = 0; q < 6; q++) { const a = ((q + 0.5) / 6) * Math.PI * 2; pv.push({ ...at([Math.cos(a) * 2.5, y, Math.sin(a) * 2.5]), c: y ? c : e }) }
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
      const { wellHold } = await window.__imp('/src/store/wellHold.ts')
      const { fluidState } = await window.__imp('/src/store/walkFluid.ts')
      const v = fluidState().v
      // The camera in the well's frame (the builds' group is drawn in it): where the picture is taken from.
      let cam = null
      window.__scene?.traverse?.((o) => {
        if (cam || o.name !== 'well-builds' || !window.__camera) return
        const q = window.__camera.position.clone().applyMatrix4(o.matrixWorld.clone().invert())
        cam = { at: [q.x, q.y, q.z].map((x) => +x.toFixed(3)), over: +(Math.hypot(q.x, q.y, q.z) - w.grid.r).toFixed(3) }
      })
      return { cam, walls: wb.shardWallsOf(w).length, hook: !!wellHold.builds, blocks: b.blocks.size, speed: +Math.hypot(v.x, v.y, v.z).toFixed(2), over: +(Math.hypot(...d) - w.grid.r).toFixed(3), cell: g.cellOf(w.grid, d[0], d[1], d[2]), d: d.map((x) => +x.toFixed(3)), grounded: wellWalker.grounded, onCore: wellWalker.onCore, shards: [...b.shards.keys()], sinks: Object.fromEntries(b.sinks) }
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
      await p2.setContent(`<html><body style="margin:0;background:#000"><div id="strip" style="display:flex;width:max-content">${imgs}</div></body></html>`)
      await p2.waitForTimeout(500)
      // The frames only, not the page round them.
      await p2.locator('#strip').screenshot({ path: `${OUT}/${S}-${name}.png` })
      await p2.close()
    }
    /**
     * Floating still, the well and its builds set into this device's storage under you, the page loaded again (as the
     * sandbox reads them), then gravity on: you come down onto its core.
     */
    const setUp = async (blocks, shardCells) => {
      await walk(false)
      await page.waitForTimeout(2500)
      console.log(S, 'planted', JSON.stringify(await plant(blocks, shardCells)))
      await arrive()
      await shards()
      await walk(true)
      await page.waitForTimeout(8000)
    }
    /**
     * Short presses of W until the walker has gone `far` gibsons (or `polls` presses), then settled: one stretch of the
     * walk. By distance, not time: a software-drawn page runs its frames slowly, and a short press can fall between two.
     */
    const stride = async (far = 0.9, polls = 20) => {
      const from = await where()
      for (let n = 0; n < polls; n++) {
        await key('KeyW', true); await page.waitForTimeout(60); await key('KeyW', false)
        await page.waitForTimeout(300)
        const at = await where()
        if (!from || !at || Math.hypot(at.d[0] - from.d[0], at.d[1] - from.d[1], at.d[2] - from.d[2]) >= far) break
      }
      await page.waitForTimeout(400)
    }
    /**
     * Side steps (A or D, short presses) until the walker is within `near` of z = 0, the line each scene is laid out
     * along: where the page puts you on load can be a few cells off it. Which key goes which way is found by trying.
     */
    const toLine = async (near = 0.4) => {
      let keyFor = null
      for (let n = 0; n < 30; n++) {
        const at = await where()
        if (!at || Math.abs(at.d[2]) <= near) return
        const code = keyFor ? (at.d[2] > 0 ? keyFor.minus : keyFor.plus) : 'KeyD'
        await key(code, true); await page.waitForTimeout(60); await key(code, false)
        await page.waitForTimeout(350)
        const after = await where()
        if (!keyFor && after && Math.abs(after.d[2] - at.d[2]) > 0.02) keyFor = after.d[2] > at.d[2] ? { plus: 'KeyD', minus: 'KeyA' } : { plus: 'KeyA', minus: 'KeyD' }
      }
      console.log(S, 'toLine: still off the line', JSON.stringify(await where()))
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
      await toLine()
      const up = [await shot('stair-start')]
      for (let n = 0; n < 12; n++) { await stride(0.7); up.push(await shot(null)); const at = await where(); if (at && at.d[0] > 9) break }
      await page.waitForTimeout(800)
      up.push(await shot('stair-top'))
      await strip(up, 'stair-up')
      const top = await where()
      if (!top || top.over < 3.5) { console.log(S, 'FAIL stair: not at the top', JSON.stringify(top)); failed = true }
      // Turned round, and down again.
      await look([-1, -0.12, 0])
      await page.waitForTimeout(2000)
      const down = [await shot(null)]
      for (let n = 0; n < 14; n++) { await stride(0.7); down.push(await shot(null)); const at = await where(); if (at && at.d[0] < 1.5 && at.over < 0.01) break }
      await page.waitForTimeout(800)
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
        // The first press lines it up (the cards, its ghost where it will stand), the second places it.
        terrainInput.action = { kind: 'place', at: null }
        await new Promise((r) => setTimeout(r, 2500))
        return { target: aim?.target ?? null, ghost: wb.wellShardAim()?.target ?? null }
      })
      await shot('origin-ghost')
      Object.assign(placed, await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
        const { terrainInput } = await window.__imp('/src/terrain/terrainInput.ts')
        terrainInput.action = { kind: 'place', at: null }
        await new Promise((r) => setTimeout(r, 1500))
        // The cards closed and empty hands, for the picture.
        ;(await window.__imp('/src/store/useShards.ts')).useShards.getState().cancelDeploy()
        T.setState({ inventory: { ...T.getState().inventory, slot: 8 } })
        await new Promise((r) => setTimeout(r, 800))
        const w = wb.useWellBuilds.getState().wells[0]
        return { shards: [...wb.buildsOf(w.id).shards.keys()], sinks: Object.fromEntries(wb.buildsOf(w.id).sinks) }
      }))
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
      const still = { shards: { [`${F}:40:32:0`]: 'wellround-platform' }, sinks: { [`${F}:40:32:0`]: 0 } }
      await setUp({}, still)
      await look([1, -0.1, 0])
      await page.waitForTimeout(2500)
      await toLine()
      // Up to its side in strides, until a stride moves you no further (held there; W held long against a face you
      // slide along it, as anywhere, and round its corner).
      const toSide = async () => {
        let last = -1
        for (let n = 0; n < 30; n++) {
          await stride(0.5, 4)
          const at = await where()
          if (at && at.d[0] > 4 && Math.abs(at.d[0] - last) < 0.02) break
          last = at ? at.d[0] : -1
        }
      }
      await toSide()
      // Looked along the face (at it square on, it fills the picture), then back at it for the jump.
      await look([0.55, -0.35, 0.75])
      await page.waitForTimeout(1500)
      await shot('still-side')
      const side = await where()
      await look([1, -0.1, 0])
      await page.waitForTimeout(800)
      // Up against its side: JUMP, W once over its top's height, let go over its top, and you come down standing on it.
      // JUMP's own action on a well (store/useWalk.ts press 'up'; the page here has no chain head to press from). Watched
      // in the page each frame: a walk covers most of a gibson in one of a slow runner's round trips. Again from its side
      // if it came down elsewhere.
      for (let tries = 0; tries < 3; tries++) {
        const jumped = await page.evaluate(async () => {
          const { wellWalker, wellField, wellHold } = await window.__imp('/src/store/wellHold.ts')
          const k = await window.__imp('/src/hooks/useKeyboard.ts')
          const wb = await window.__imp('/src/store/wellBuilds.ts')
          const w = wb.useWellBuilds.getState().wells[0]
          const C = new Float64Array(3)
          const at = () => { wellField.centreOf(wellField.slotOf(w.key), C); const q = [wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2]]; return { x: q[0], over: Math.hypot(...q) - w.grid.r } }
          const until = async (done, ms) => { const t0 = performance.now(); while (!done() && performance.now() - t0 < ms) await new Promise((r) => requestAnimationFrame(r)) }
          const before = { active: wellHold.active, grounded: wellWalker.grounded, set: !!wellHold.jump }
          wellHold.jump?.()
          const after = { grounded: wellWalker.grounded, v: [...wellWalker.v].map((q) => +q.toFixed(2)) }
          let top = 0
          const path = []
          let tp = 0
          const trace = () => { const n = performance.now(); if (n - tp > 80) { tp = n; const e = at(); path.push([+e.x.toFixed(2), +e.over.toFixed(2), wellWalker.grounded ? 1 : 0]) } }
          await until(() => { trace(); top = Math.max(top, at().over); return at().over > 1.7 }, 3000)
          const down = (code) => k.walkKeyDown({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
          down('KeyW')
          // Let go over its near half, allowing for the next frame's move (a slow runner's frames are long).
          let t = performance.now(), dt = 0.016
          await until(() => { const n = performance.now(); dt = Math.min(0.25, (n - t) / 1000); t = n; trace(); return at().x + Math.max(0, wellWalker.v[0]) * dt > 5.6 || (wellWalker.grounded && at().over < 0.05) }, 3000)
          k.walkKeyUp('KeyW')
          const let_go = +at().x.toFixed(3)
          await until(() => { trace(); return wellWalker.grounded }, 5000)
          await new Promise((r) => setTimeout(r, 800))
          const e = at()
          return { path, before, after, let_go, top: +top.toFixed(3), x: +e.x.toFixed(3), over: +e.over.toFixed(3) }
        })
        console.log(S, 'jump', tries, JSON.stringify(jumped))
        if (jumped.over > 1) break
        // From the start again, and up to its side.
        await setUp({}, still)
        await look([1, -0.1, 0])
        await page.waitForTimeout(2500)
        await toLine()
        await toSide()
      }
      await page.waitForTimeout(1000)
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
