/**
 * well-build-sandbox-shots.mjs - the `?wellbuild=1` sandbox (src/store/wellBuilds.ts, src/scene/WellBuilds.tsx):
 * building on a gravity well's curved surface.
 *
 * | Scene | What |
 * |---|---|
 * | space | from about 40 gibsons out, a small build on the well: a floor over a face seam, one round a cube corner, a few posts |
 * | side | standing on the bare core of the +x face (the well's side), shards standing on it each on its local up; then one more placed through the real press with a shard in hand (side-placed) |
 * | seam | standing on the build over the seam of the +y and +x faces |
 * | corner | standing on the build round the corner where +x, +y and +z meet; then the same in VIEW, third person (corner-view) |
 * | ghost | at the seam, a block in hand, looking down: the cell aimed at outlined, the ghost where PLACE would go, bent to the curve |
 *
 * Every build is set straight into this device's storage, as the sandbox keeps them. One block is then placed and
 * mined through the real press (terrainInput.action), and the count logged. LOCAL: a fresh key, every socket answered
 * here, every other host blocked; the origin is a sandbox (nothing is sent) and the stub counts any event anyway.
 *
 * Usage: start the dev server, then
 *   node scripts/well-build-sandbox-shots.mjs [http://127.0.0.1:5173/] [out dir] [390x844 1440x900 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL0 = 'http://127.0.0.1:5173/', OUT = 'well-build-sandbox-shots', ...SIZES] = process.argv
const URL = URL0 + (URL0.includes('?') ? '&' : '?') + 'wellbuild=1'
mkdirSync(OUT, { recursive: true })
const ONLY = (process.env.ONLY ?? 'space,side,seam,corner').split(',')
let sent = 0

for (const S of SIZES.length ? SIZES : ['390x844', '1440x900']) {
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
    // The dev server can load a module again under a new ?t= (its dependency pass reloading the page): this page's
    // own copy of each module is imported here, never a second one beside it.
    await page.addInitScript(() => {
      try { performance.setResourceTimingBufferSize(100000) } catch {}
      window.__imp = (p) => {
        const seen = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => { try { return new URL(n).pathname === p } catch { return false } })
        return import(seen.length ? seen[seen.length - 1] : p)
      }
    })
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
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
    const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
    if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
    await page.evaluate(async () => { (await window.__imp('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false }) })

    // Where the page's own chain has you (a fresh key's spawn): the walk keeps you there, so the well is planted round that.
    const here = await page.evaluate(async () => { const c = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState(); return `${c.position.x},${c.position.y},${c.position.z} plane ${c.plane}` })
    console.log('here', S, here)
    if (!here) continue
    await page.evaluate(async () => (await window.__imp('/src/store/padMode.ts')).enterTerrainMode())
    await page.waitForTimeout(4000)
    // Blocks in hand: Gridstone, Mossveil, Rimeglass, Prismite.
    const hand = () => page.evaluate(async () => {
      const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
      const inv = T.getState().inventory
      const hotbar = [...inv.hotbar]; hotbar[0] = 1; hotbar[1] = 4; hotbar[2] = 10; hotbar[3] = 8
      T.setState({ inventory: { ...inv, counts: { ...inv.counts, 1: 64, 4: 64, 10: 64, 8: 64 }, hotbar, slot: 0, held: inv.held ? inv.held.map(() => null) : inv.held } })
      // A shard: a long pointy crystal, for the side.
      const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
      const c = [0.3, 0.95, 1], d = [0.1, 0.35, 0.6]
      const v = [[0, 0, 0], [0.5, 1.2, 0], [0, 1.2, 0.5], [-0.5, 1.2, 0], [0, 1.2, -0.5], [0, 4, 0]].map((p, i) => ({ p: p.map((x) => Math.round(x * 4)), c: i === 5 || i === 0 ? c : d }))
      W.setState({ shards: [{ id: 'wellbuild-crystal', name: 'Crystal', unit: 0, extent: 16, mode: 'solid', vertices: v, faces: [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]], up: false, spin: 0 }] })
    })
    await hand()

    /**
     * Plant the sandbox well with the point of its surface in direction `dir` `lift` gibsons under your feet, the
     * build round it set into storage: floors and posts over the seam and the corner, shards on the +x face.
     */
    const plantAt = (dir, lift) => page.evaluate(async ([dir, lift]) => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
      const C = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const h = C.cursor ?? C.position
      const l = Math.hypot(...dir), u = dir.map((x) => x / l)
      const R = wb.SANDBOX_CORES + lift
      const at = { x: h.x - BigInt(Math.round(u[0] * R)), y: h.y - BigInt(Math.round(u[1] * R)), z: h.z - BigInt(Math.round(u[2] * R)) }
      const well = wb.placedWell(at, C.plane)
      const grid = well.grid
      const blocks = {}, shards = {}
      const key = (c) => `${c.f}:${c.i}:${c.j}:${c.k}`
      const near = (d, steps) => {
        const n = Math.hypot(...d); const p = d.map((x) => (x / n) * (grid.r + 0.1))
        const start = g.cellOf(grid, p[0], p[1], p[2])
        const seen = new Map([[key(start), { ...start, s: 0 }]]); const todo = [{ ...start, s: 0 }]
        while (todo.length) {
          const c = todo.shift()
          if (c.s >= steps) continue
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const o = g.neighbour(grid, c, di, dj, { f: 0, i: 0, j: 0, k: 0 })
            if (!o || seen.has(key(o))) continue
            const e = { ...o, s: c.s + 1 }; seen.set(key(e), e); todo.push(e)
          }
        }
        return [...seen.values()]
      }
      // Over the seam of +y and +x: a floor, a low wall and posts of glass.
      for (const c of near([1, 1, 0], 6)) { blocks[key({ ...c, k: 0 })] = c.s % 5 === 0 ? 8 : 1 }
      for (const c of near([1, 1, 0.12], 2)) { blocks[key({ ...c, k: 1 })] = 10; if (c.s === 0) { blocks[key({ ...c, k: 2 })] = 10; blocks[key({ ...c, k: 3 })] = 8 } }
      // Round the corner of +x, +y and +z.
      for (const c of near([1, 1, 1], 5)) { blocks[key({ ...c, k: 0 })] = c.s === 0 ? 8 : 4 }
      for (const c of near([1, 1, 1], 0)) { blocks[key({ ...c, k: 1 })] = 10; blocks[key({ ...c, k: 2 })] = 10 }
      // On the +x face, by the equator: shards, each standing on the local up.
      for (const d of [[1, 0.12, -0.05], [1, -0.05, 0.12], [1, 0.25, 0.2]]) { const c = near(d, 0)[0]; shards[key({ ...c, k: 0 })] = 'wellbuild-crystal' }
      localStorage.setItem(`onosendai:well-build:cells:${well.id}`, JSON.stringify({ v: 1, blocks, shards }))
      localStorage.setItem('onosendai:well-build:placed', JSON.stringify({ x: at.x.toString(), y: at.y.toString(), z: at.z.toString(), plane: C.plane }))
      wb.resetWellBuildForTest()
      wb.startWellBuild()
      if (!window.__wbLog) {
        window.__wbLog = []
        const Cy = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace
        wb.useWellBuilds.subscribe((s, b) => { if (s.wells !== b.wells) { const c = Cy.getState(); window.__wbLog.push({ id: s.wells[0]?.id.slice(0, 24), cursor: c.cursor && `${c.cursor.x},${c.cursor.y},${c.cursor.z}`, pos: `${c.position.x},${c.position.y},${c.position.z}`, plane: c.plane, kept: localStorage.getItem('onosendai:well-build:placed'), stack: new Error().stack.split('\n').slice(2, 7).join(' | ') }) } })
      }
      const wells = wb.useWellBuilds.getState().wells
      return { W: well.id.slice(0, 20), planted: wells.map((w) => `${w.wild ? 'wild' : 'placed'} r${w.grid.r}`), blocks: Object.keys(blocks).length, shards: Object.keys(shards).length, same: wells[0]?.id === well.id }
    }, [dir, lift])
    const where = () => page.evaluate(async () => {
      const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const cs = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const a = wb.wellAim.now
      const w = wb.useWellBuilds.getState().wells[0]
      const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
      const slot = w ? wellField.slotOf(w.key) : -1
      const Cc = new Float64Array(3)
      let rel = null
      if (slot >= 0 && wellField.centreOf(slot, Cc)) {
        const d = [wellWalker.p[0] - Cc[0], wellWalker.p[1] - Cc[1], wellWalker.p[2] - Cc[2]]
        rel = { r: +Math.hypot(...d).toFixed(3), cell: g.cellOf(w.grid, d[0], d[1], d[2]) }
      }
      const { terrainCursor } = await window.__imp('/src/lib/terrain/terrainCursor.ts')
      const { terrainSession } = await window.__imp('/src/store/useTerrain.ts')
      let eye = null
      if (w && terrainCursor.eye && terrainCursor.look && terrainSession) {
        const c = wb.centreInField(w, terrainSession.world.origin, [0, 0, 0])
        const e = [terrainCursor.eye[0] + 0.5 - c[0], terrainCursor.eye[1] + 0.5 - c[1], terrainCursor.eye[2] + 0.5 - c[2]]
        const n = Math.hypot(...e)
        const L = terrainCursor.look
        const dAim = wb.wellAimAt(terrainSession.world.origin, terrainSession.plane, { x: terrainCursor.eye[0] + 0.5, y: terrainCursor.eye[1] + 0.5, z: terrainCursor.eye[2] + 0.5 }, { x: L[0], y: L[1], z: L[2] })
        eye = { direct: dAim ? { hit: dAim.hit.cell, t: +dAim.hit.t.toFixed(2), through: dAim.hit.through } : null, wells: wb.useWellBuilds.getState().wells.map((x) => x.plane), sessionPlane: terrainSession.plane, csPlane: cs.plane, r: +n.toFixed(2), lookDotUp: +((e[0] * terrainCursor.look[0] + e[1] * terrainCursor.look[1] + e[2] * terrainCursor.look[2]) / n).toFixed(2), hit: terrainCursor.hit ? terrainCursor.hit.distance : null, air: !!terrainCursor.air }
      }
      const blocks = w ? wb.buildsOf(w.id).blocks.size : 0
      let meshes = 0, cam = null
      window.__scene?.traverse?.((o) => {
        if (o.name !== 'well-builds' || !o.children.length) return
        meshes += o.children.length
        const c = window.__camera, e = o.matrixWorld.elements
        const to = [e[12] - c.position.x, e[13] - c.position.y, e[14] - c.position.z]
        const dir = c.getWorldDirection(c.position.clone())
        const sc = Math.hypot(e[0], e[1], e[2])
        const n = Math.hypot(...to)
        cam = { dist: +(n / sc).toFixed(2), angleToCentre: +(Math.acos((to[0] * dir.x + to[1] * dir.y + to[2] * dir.z) / n) * 180 / Math.PI).toFixed(1), dir: [dir.x, dir.y, dir.z].map((v) => +v.toFixed(2)), toC: to.map((v) => +(v / n).toFixed(2)) }
      })
      return { rel, eye, blocks, meshes, held: wb.placeableOnWell(), walking: cs.walking, onCore: wellWalker.onCore, grounded: wellWalker.grounded, core: wellWalker.core, sandboxSlot: w ? wellField.slotOf(w.key) : null, aim: a ? { hit: a.hit.cell, through: a.hit.through, target: a.target } : null }
    })
    const shot = async (name) => {
      if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
      await page.screenshot({ timeout: 120000, path: `${OUT}/${S}-${name}.png` })
      console.log(S, name, JSON.stringify(await where()))
    }
    const look = (d) => page.evaluate(async (d) => { (await window.__imp('/src/lib/walkLook.ts')).faceWalkToward({ x: d[0], y: d[1], z: d[2] }) }, d)
    const float = () => page.evaluate(async () => { const w = (await window.__imp('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(false); w.getState().enter() })
    const fall = () => page.evaluate(async () => { (await window.__imp('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
    // Floating, still, then the well planted under you where you are now (the page's own reads can move you before).
    const setUp = async (dir, lift) => {
      await float()
      await page.waitForTimeout(2500)
      await hand()
      const p = await plantAt(dir, lift)
      await page.waitForTimeout(1000)
      console.log(S, 'planted', JSON.stringify(p), JSON.stringify(await where()))
    }

    if (ONLY.includes('space')) {
      await setUp([0.55, 0.75, 0.45], 40)
      await look([-0.55, -0.75, -0.45])
      await page.waitForTimeout(8000)
      await shot('space')
    }
    if (ONLY.includes('side')) {
      // Standing on the bare core of the +x face, by the shards, looking along the face; then one more shard placed
      // through the real press, the shard in hand.
      await setUp([1, 0.02, -0.02], 3)
      await fall()
      await page.waitForTimeout(10000)
      await look([0, 0.15, 1])
      await page.waitForTimeout(2500)
      // Shards a few gibsons ahead along the look, each in the cell of the surface there.
      console.log(S, 'shards ahead', JSON.stringify(await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
        const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
        const { terrainCursor } = await window.__imp('/src/lib/terrain/terrainCursor.ts')
        const w = wb.useWellBuilds.getState().wells[0]
        const C = new Float64Array(3)
        wellField.centreOf(wellField.slotOf(w.key), C)
        const me = [wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2]]
        const n = Math.hypot(...me), up = me.map((x) => x / n)
        const L = terrainCursor.look ?? [0, 0, 1]
        const dl = L[0] * up[0] + L[1] * up[1] + L[2] * up[2]
        const ahead = [L[0] - dl * up[0], L[1] - dl * up[1], L[2] - dl * up[2]]
        const al = Math.hypot(...ahead) || 1
        const side = [up[1] * ahead[2] - up[2] * ahead[1], up[2] * ahead[0] - up[0] * ahead[2], up[0] * ahead[1] - up[1] * ahead[0]].map((x) => x / al)
        const put = []
        for (const [fwd, lat] of [[2.6, -0.9], [3.6, 1.1], [5.2, 0]]) {
          const q = me.map((x, i) => x + (ahead[i] / al) * fwd + side[i] * lat)
          const qn = Math.hypot(...q)
          const c = g.cellOf(w.grid, (q[0] / qn) * (w.grid.r + 0.1), (q[1] / qn) * (w.grid.r + 0.1), (q[2] / qn) * (w.grid.r + 0.1))
          wb.buildsOf(w.id).shards.set(`${c.f}:${c.i}:${c.j}:${c.k}`, 'wellbuild-crystal')
          put.push(c)
        }
        wb.useWellBuilds.setState((s) => ({ version: s.version + 1 }))
        return put
      })))
      await page.waitForTimeout(3000)
      await shot('side')
      const placed = await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
        const { terrainInput } = await window.__imp('/src/terrain/terrainInput.ts')
        const took = T.getState().toSlot({ kind: 'shard', id: 'wellbuild-crystal' }, 5)
        T.setState({ inventory: { ...T.getState().inventory, slot: 5 } })
        const w = wb.useWellBuilds.getState().wells[0]
        const before = wb.buildsOf(w.id).shards.size
        ;(await window.__imp('/src/lib/walkLook.ts')).walkLookBy(0, Math.round(45 * innerWidth / 390))
        await new Promise((r) => setTimeout(r, 1500))
        const aim = wb.wellAim.now
        terrainInput.action = { kind: 'place', at: null }
        await new Promise((r) => setTimeout(r, 1500))
        return { took, held: wb.placeableOnWell(), before, after: wb.buildsOf(w.id).shards.size, aim: aim && { hit: aim.hit.cell, target: aim.target } }
      })
      console.log(S, 'shard press', JSON.stringify(placed))
      await page.evaluate(async () => { (await window.__imp('/src/lib/walkLook.ts')).walkLookBy(0, -Math.round(45 * innerWidth / 390)) })
      await page.waitForTimeout(2500)
      await shot('side-placed')
    }
    if (ONLY.includes('seam')) {
      await setUp([1, 1, -0.06], 3)
      await fall()
      await page.waitForTimeout(12000)
      await look([0, -0.15, 1])
      await page.waitForTimeout(3000)
      await shot('seam')
      // Looking down a little, a block in hand: the ghost.
      await page.evaluate(async (px) => { (await window.__imp('/src/lib/walkLook.ts')).walkLookBy(0, px) }, Math.round(45 * w / 390))
      await hand()
      await page.waitForTimeout(3000)
      await shot('ghost')
      // One block placed and one mined through the real press.
      const pressed = await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const { terrainInput } = await window.__imp('/src/terrain/terrainInput.ts')
        const w = wb.useWellBuilds.getState().wells[0]
        const count = () => wb.buildsOf(w.id).blocks.size
        const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
        const before = count(), bag = T.getState().inventory.counts[1]
        terrainInput.action = { kind: 'place', at: null }
        await new Promise((r) => setTimeout(r, 1500))
        const placed = count(), bagAfter = T.getState().inventory.counts[1]
        terrainInput.action = { kind: 'mine', at: null }
        await new Promise((r) => setTimeout(r, 1500))
        return { before, placed, mined: count(), bag, bagAfter, bagEnd: T.getState().inventory.counts[1] }
      })
      console.log(S, 'press', JSON.stringify(pressed))
      console.log('log', JSON.stringify(await page.evaluate(() => window.__wbLog), null, 1))
      await shot('ghost-after-press')
    }
    if (ONLY.includes('corner')) {
      await setUp([1, 1, 1], 3)
      await fall()
      await page.waitForTimeout(12000)
      await look([1, -0.2, -1])
      await page.waitForTimeout(3000)
      await shot('corner')
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(6000)
      await shot('corner-view')
    }
    console.log('events refused by the stub:', sent)
  } finally { await browser.close() }
}
