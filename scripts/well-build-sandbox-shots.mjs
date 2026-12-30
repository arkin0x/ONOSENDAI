/**
 * well-build-sandbox-shots.mjs - the `?wellbuild=1` sandbox (src/store/wellBuilds.ts, src/scene/WellBuilds.tsx):
 * building on a gravity well's curved surface.
 *
 * | Scene | What |
 * |---|---|
 * | space | from about 40 gibsons out, a small build on the well: a floor over a face seam, one round a cube corner, a few posts |
 * | side | standing on the bare core of the +x face (the well's side), shards standing on it each on its local up; then one more placed through the real press with a shard in hand (side-placed) |
 * | seam | standing on the build over the seam of the +y and +x faces |
 * | carry | on the moving copy of a wild well (step 2): a floor and a post on its top, the walker set down over them, falling in to its core, then carried and standing on the build; two pictures a few seconds apart, the well moved, the walker still on the same cell |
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
const ONLY = (process.env.ONLY ?? 'space,side,seam,carry,corner,room').split(',')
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
      // A signpost, to read a shard's turn by: a blue post up its +Y, an orange flag out along its +Z (its facing), a red
      // knob out along its +X (to the right of its facing). Seen from behind its facing, the knob is on your right.
      const B = [0.15, 0.45, 1], O = [1, 0.55, 0.1], R = [1, 0.15, 0.2]
      const sv = [
        [[-0.3, 0, -0.3], B], [[0.3, 0, -0.3], B], [[0.3, 0, 0.3], B], [[-0.3, 0, 0.3], B], [[0, 3, 0], B],
        [[0, 2.9, 0], O], [[0, 1.9, 0], O], [[0, 2.4, 1.8], O], [[0.25, 2.4, 0.1], O],
        [[0.2, 1.0, 0], R], [[0.2, 0.6, 0], R], [[1.0, 0.8, 0], R], [[0.2, 0.8, 0.25], R],
      ].map(([q, col]) => ({ p: q.map((x) => Math.round(x * 4)), c: col }))
      const tet = (a) => [[a, a + 1, a + 2], [a, a + 2, a + 3], [a, a + 3, a + 1], [a + 1, a + 3, a + 2]]
      const sign = { id: 'wellbuild-sign', name: 'Signpost', unit: 0, extent: 16, mode: 'solid', vertices: sv, faces: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2], ...tet(5), ...tet(9)], up: false, spin: 0 }
      const crystal = { id: 'wellbuild-crystal', name: 'Crystal', unit: 0, extent: 16, mode: 'solid', vertices: v, faces: [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]], up: false, spin: 0 }
      // Saved in the workshop as your own shards are, so a reload of the workshop keeps them.
      for (const m of [crystal, sign]) if (!W.getState().shards.some((x) => x.id === m.id)) W.getState().addShard(m, m.name, m.id)
      if (!W.getState().shards.some((x) => x.id === 'wellbuild-sign')) W.setState({ shards: [...W.getState().shards.filter((x) => x.id !== crystal.id && x.id !== sign.id), crystal, sign] })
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
    if (ONLY.includes('carry')) {
      // The placed well far under you, out of the way; the moving copy brought to you, its top 3 gibsons under your
      // feet now, a floor and a post on that top. Gravity on: you fall in, onto its core, are carried, and stand on its floor.
      await float()
      await page.waitForTimeout(2500)
      const seeded = await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const { wellField, wellWalker } = await window.__imp('/src/store/wellHold.ts')
        const { wildClock } = await window.__imp('/src/store/wildClock.ts')
        const wild = wb.useWellBuilds.getState().wells.find((w) => w.wild)
        if (!wild) return null
        const r = wild.grid.r, t = wildClock.now()
        // Its centre r + 3 gibsons under the walker's feet now. The walker's point is gibsons from the middle of the
        // field's anchor gibson; a wild centre is its region base plus where its orbit has it now.
        const ww = await window.__imp('/src/lib/wildWells/wildWells.ts')
        const cs = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState()
        const h = cs.cursor ?? cs.position
        const P = new Float64Array(6), V = new Float64Array(6)
        ww.stateAt(wild.wild, t, P, V)
        const want = [0.5, 0.5 - r - 3, 0.5]
        const base = [h.x, h.y, h.z].map((hx, j) => hx + BigInt(Math.round(want[j] - P[j])))
        const moved = { ...wild, wild: { ...wild.wild, bx: base[0], by: base[1], bz: base[2] } }
        moved.at = { x: moved.wild.bx, y: moved.wild.by, z: moved.wild.bz }
        moved.key = wb.copyKey(wild.id, moved.wild)
        // The copy alone (the placed well out of the way), out of the field and in again: a slot kept by its key keeps its old orbit.
        wb.useWellBuilds.setState((s) => ({ wells: [moved], version: s.version + 1 }))
        wellField.setSandbox([], performance.now())
        wellField.setSandbox(wb.appliedOf([moved]), performance.now())
        wellField.tick(t)
        const C2 = new Float64Array(3)
        wellField.centreOf(wellField.slotOf(moved.key), C2)
        return { W: wild.id.slice(0, 30), r, off: [0, 1, 2].map((j) => +(wellWalker.p[j] - C2[j]).toFixed(2)) }
      })
      console.log(S, 'carry seeded', JSON.stringify(seeded))
      const carried = async () => page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
        const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
        const { wildCarryKey } = await window.__imp('/src/store/walkFluid.ts')
        const wild = wb.useWellBuilds.getState().wells.find((w) => w.wild)
        const i = wellField.slotOf(wild.key), C = new Float64Array(3)
        wellField.centreOf(i, C)
        const d = [wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2]]
        return { centre: Array.from(C).map((x) => +x.toFixed(2)), r: +Math.hypot(...d).toFixed(3), cell: g.cellOf(wild.grid, d[0], d[1], d[2]), carriedBy: wildCarryKey() === wild.key, onCore: wellWalker.onCore }
      })
      await fall()
      // Pulled in, it lands on the copy's core and is carried from there.
      for (let q = 0; q < 30; q++) { const c = await carried(); if (c.carriedBy && c.onCore) break; await page.waitForTimeout(1000) }
      console.log(S, 'carry landed', JSON.stringify(await carried()))
      // A floor round where it stands and a post: it is lifted onto the floor, still carried.
      await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
        const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
        const wild = wb.useWellBuilds.getState().wells.find((w) => w.wild)
        const i = wellField.slotOf(wild.key), C = new Float64Array(3)
        wellField.centreOf(i, C)
        const me = g.cellOf(wild.grid, wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2])
        const key = (c) => `${c.f}:${c.i}:${c.j}`
        const seen = new Map([[key(me), { ...me, k: 0, s: 0 }]]), todo = [...seen.values()]
        while (todo.length) {
          const c = todo.shift()
          if (c.s >= 18) continue
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const o = g.neighbour(wild.grid, c, di, dj)
            if (seen.has(key(o))) continue
            const e = { ...o, s: c.s + 1 }; seen.set(key(e), e); todo.push(e)
          }
        }
        const b = wb.buildsOf(wild.id)
        b.blocks.clear()
        for (const c of seen.values()) b.blocks.set(`${c.f}:${c.i}:${c.j}:0`, (c.i + c.j) % 4 === 0 ? 8 : 1)
        const post = [...seen.values()].find((c) => c.s === 4)
        for (const k of [1, 2, 3]) b.blocks.set(`${post.f}:${post.i}:${post.j}:${k}`, k === 3 ? 8 : 10)
        wb.useWellBuilds.setState((s) => ({ version: s.version + 1 }))
      })
      await page.waitForTimeout(2500)
      // Facing the post, a little down.
      await look(await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
        const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
        const wild = wb.useWellBuilds.getState().wells.find((w) => w.wild)
        const C = new Float64Array(3)
        wellField.centreOf(wellField.slotOf(wild.key), C)
        const post = [...wb.buildsOf(wild.id).blocks.keys()].find((k) => k.endsWith(':2'))
        const [f, i, j, k] = post.split(':').map(Number)
        const q = g.pointAt(wild.grid, f, i + 0.5, j + 0.5, k)
        return [q[0] + C[0] - wellWalker.p[0], q[1] + C[1] - wellWalker.p[1], q[2] + C[2] - wellWalker.p[2]]
      }))
      await page.waitForTimeout(2500)
      console.log(S, 'carry 1', JSON.stringify(await carried()))
      await shot('carry')
      await page.waitForTimeout(4000)
      console.log(S, 'carry 2', JSON.stringify(await carried()))
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(5000)
      console.log(S, 'carry 3', JSON.stringify(await carried()))
      await shot('carry-view')
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(3000)
    }
    if (ONLY.includes('room')) {
      // A closed room round you on the +y top: a ring of walls 2 layers tall, 4 steps out across the grid, so its walls run
      // diagonally (cells touching at a corner only). Walked into in 8 directions, you stay inside; the chip says the wells pull you.
      await setUp([0, 1, 0], 2)
      await fall()
      await page.waitForTimeout(3500)
      const ring = await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
        const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
        const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
        const C = new Float64Array(3)
        wellField.centreOf(wellField.slotOf(w.key), C)
        const me = g.cellOf(w.grid, wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2])
        const key = (c) => `${c.f}:${c.i}:${c.j}`
        const seen = new Map([[key(me), 0]]), todo = [[me, 0]], wall = [], inside = []
        while (todo.length) {
          const [c, d] = todo.shift()
          if (d === 4) { wall.push(c); continue }
          inside.push(key(c))
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const o = g.neighbour(w.grid, c, di, dj)
            if (seen.has(key(o))) continue
            seen.set(key(o), d + 1); todo.push([o, d + 1])
          }
        }
        const b = wb.buildsOf(w.id)
        b.blocks.clear(); b.shards.clear()
        for (const c of wall) { b.blocks.set(`${c.f}:${c.i}:${c.j}:0`, 1); b.blocks.set(`${c.f}:${c.i}:${c.j}:1`, (c.i + c.j) % 3 === 0 ? 8 : 1) }
        wb.useWellBuilds.setState((s) => ({ version: s.version + 1 }))
        window.__ringInside = new Set(inside)
        return { me, wall: wall.length, inside: inside.length, onCore: wellWalker.onCore }
      })
      console.log(S, 'room built', JSON.stringify(ring))
      const inRoom = () => page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
        const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
        const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
        const C = new Float64Array(3)
        wellField.centreOf(wellField.slotOf(w.key), C)
        const d = [wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2]]
        const c = g.cellOf(w.grid, d[0], d[1], d[2])
        return { inside: window.__ringInside.has(`${c.f}:${c.i}:${c.j}`), cell: c, over: +(Math.hypot(...d) - w.grid.r).toFixed(3) }
      })
      let held = 0, most = 0
      for (let q = 0; q < 8; q++) {
        const th = (q * Math.PI) / 4 + 0.2
        await look([Math.cos(th), -0.15, Math.sin(th)])
        await page.waitForTimeout(300)
        await page.keyboard.down('w')
        for (let t = 0; t < 6; t++) {
          await page.waitForTimeout(500)
          const r = await inRoom()
          most = Math.max(most, r.over)
          if (r.inside) held++
          else console.log(S, 'room OUT', q, JSON.stringify(r))
        }
        await page.keyboard.up('w')
      }
      console.log(S, 'room held', held, 'of 48 looks, highest over the core', most)
      await look([0.6, -0.55, 0.3])
      await page.waitForTimeout(1500)
      await shot('room')
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(4000)
      await shot('room-view')
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(2000)
      await page.evaluate(async () => (await window.__imp('/src/hud/statusPanels.ts')).setStatusPanel('auroras', true))
      await page.waitForTimeout(1200)
      console.log(S, 'chip', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.statchip--aurora')].map((e) => e.getAttribute('aria-label')))))
      await shot('room-chip')
      await page.evaluate(async () => (await window.__imp('/src/hud/statusPanels.ts')).setStatusPanel('auroras', false))
    }
    if (ONLY.includes('press')) {
      // Pressed into a wall 3 layers high, then into a corner: first person facing it, then VIEW with your back to it, so
      // the camera behind you would be in the blocks. TAG names the run (before, after).
      const tag = process.env.TAG ? `${process.env.TAG}-` : ''
      await setUp([0, 1, 0], 2)
      await fall()
      await page.waitForTimeout(3500)
      const built = await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
        const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
        const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
        const C = new Float64Array(3)
        wellField.centreOf(wellField.slotOf(w.key), C)
        const me = g.cellOf(w.grid, wellWalker.p[0] - C[0], wellWalker.p[1] - C[1], wellWalker.p[2] - C[2])
        const b = wb.buildsOf(w.id)
        b.blocks.clear(); b.shards.clear()
        // +y face: i runs along +x, j along +z. A wall at i + 2, and one at j + 2 meeting it.
        for (let d = -24; d <= 2; d++) for (const k of [0, 1, 2]) {
          b.blocks.set(`${me.f}:${me.i + 2}:${me.j + d}:${k}`, k === 2 ? 8 : 1)
          b.blocks.set(`${me.f}:${me.i + d}:${me.j + 2}:${k}`, k === 2 ? 8 : 4)
        }
        wb.useWellBuilds.setState((s) => ({ version: s.version + 1 }))
        return { me, blocks: b.blocks.size }
      })
      console.log(S, 'press built', JSON.stringify(built))
      const press = async (dir, ms) => {
        await look(dir)
        await page.waitForTimeout(300)
        await page.keyboard.down('w')
        await page.waitForTimeout(ms)
        await page.keyboard.up('w')
        await page.waitForTimeout(600)
      }
      const view = () => page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      // The wall: walked into along +x, looking a little down at it.
      await press([1, -0.05, -0.6], 2600)
      await press([1, -0.05, 0], 1200)
      await shot(`${tag}press-wall-1p`)
      await look([-1, -0.25, 0])
      await page.waitForTimeout(400)
      await view()
      await page.waitForTimeout(3000)
      await shot(`${tag}press-wall-3p`)
      await view()
      await page.waitForTimeout(1500)
      // The corner: walked into along +x +z.
      await press([1, -0.05, 1], 2600)
      await shot(`${tag}press-corner-1p`)
      await look([-1, -0.25, -1])
      await page.waitForTimeout(400)
      await view()
      await page.waitForTimeout(3000)
      await shot(`${tag}press-corner-3p`)
      await view()
      await page.waitForTimeout(1000)
    }
    if (ONLY.includes('air')) {
      // Open-air PLACE on the well grid: standing on the core, looking level, nothing met; the ghost is the well's cell at
      // arm's length, bent to the curve. Then PLACE puts a block there, and a second beside it, floating in the shell.
      await setUp([0, 1, 0], 2)
      await fall()
      await page.waitForTimeout(3500)
      await page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        for (const w of wb.useWellBuilds.getState().wells) { const b = wb.buildsOf(w.id); b.blocks.clear(); b.shards.clear() }
        wb.useWellBuilds.setState((s) => ({ version: s.version + 1 }))
      })
      const airNow = () => page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const a = wb.wellAim.now
        const { useAirPlace } = await window.__imp('/src/store/useAirPlace.ts')
        return a ? { air: !!a.air, target: a.target, refused: a.air ? wb.wellAirRefusal(a) : null, ghost: useAirPlace.getState().ghost, distance: useAirPlace.getState().distance } : null
      })
      await look([1, 0.05, 0.35])
      await page.waitForTimeout(1500)
      console.log(S, 'air aim', JSON.stringify(await airNow()))
      await shot('air-1p')
      const place = () => page.evaluate(async () => { (await window.__imp('/src/terrain/terrainInput.ts')).terrainInput.action = { kind: 'place', at: null } })
      await place()
      await page.waitForTimeout(500)
      await look([1, 0.05, 0.05])
      await page.waitForTimeout(800)
      await place()
      await page.waitForTimeout(500)
      await look([1, 0.05, 0.65])
      await page.waitForTimeout(1500)
      console.log(S, 'air after', JSON.stringify(await airNow()), JSON.stringify(await page.evaluate(async () => { const wb = await window.__imp('/src/store/wellBuilds.ts'); return wb.useWellBuilds.getState().wells.map((w) => [...wb.buildsOf(w.id).blocks.keys()]) })))
      await shot('air-placed-1p')
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(3500)
      console.log(S, 'air 3p', JSON.stringify(await airNow()))
      await shot('air-3p')
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(1500)
    }
    if (ONLY.includes('shards')) {
      // Shards round the well, a plus of five at each spot: the top, a side, the underside, a cube corner and a face seam,
      // each seen from 3 gibsons over the surface nearby, looking at them. Each must stand on the well's local up at its
      // cell. TAG names the run (before, after).
      const tag = process.env.TAG ? `${process.env.TAG}-` : ''
      for (const [name, spot] of [['top', [0, 1, 0]], ['side', [1, 0, 0]], ['under', [0, -1, 0]], ['corner', [1, 1, 1]], ['seam', [1, 1, 0.3]]]) {
        // Stand a little off the spot, over the surface: the shards ahead and below.
        const l = Math.hypot(...spot)
        const u = spot.map((v) => v / l)
        const side = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
        const t = [u[1] * side[2] - u[2] * side[1], u[2] * side[0] - u[0] * side[2], u[0] * side[1] - u[1] * side[0]]
        const tl = Math.hypot(...t)
        const stand = u.map((v, j) => v - (t[j] / tl) * 0.12)
        await setUp(stand, 2.2)
        await page.evaluate(async () => {
          const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
          T.setState({ inventory: { ...T.getState().inventory, slot: 8 } })
        })
        const toward = await page.evaluate(async (spot) => {
          const wb = await window.__imp('/src/store/wellBuilds.ts')
          const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
          const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
          const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
          const b = wb.buildsOf(w.id)
          b.blocks.clear(); b.shards.clear()
          const l = Math.hypot(...spot)
          const q = spot.map((v) => (v / l) * (w.grid.r + 0.1) + 0.013)
          const c = g.cellOf(w.grid, q[0], q[1], q[2])
          b.spins.clear()
          const put = (o, spin) => { const k = `${o.f}:${o.i}:${o.j}:0`; b.shards.set(k, 'wellbuild-sign'); b.spins.set(k, spin) }
          put(c, 0)
          // Round it, each a quarter on: the flags read 0, 90, 180, 270 from the face's north.
          ;[[2, 0], [-2, 0], [0, 2], [0, -2]].forEach(([di, dj], n) => put(g.neighbour(w.grid, g.neighbour(w.grid, c, di / 2, dj / 2), di / 2, dj / 2), 90 * n))
          wb.useWellBuilds.setState((s) => ({ version: s.version + 1 }))
          const C = new Float64Array(3)
          wellField.centreOf(wellField.slotOf(w.key), C)
          const foot = g.pointAt(w.grid, c.f, c.i + 0.5, c.j + 0.5, 0.4)
          return [foot[0] + C[0] - wellWalker.p[0], foot[1] + C[1] - wellWalker.p[1], foot[2] + C[2] - wellWalker.p[2]]
        }, spot)
        await look(toward)
        await page.waitForTimeout(4000)
        await shot(`${tag}shards-${name}`)
      }
    }
    if (ONLY.includes('sideplace')) {
      // The owner's own steps on the side of the well: standing on the +x face with gravity, the crystal in hand, PLACE
      // on the ground ahead and into the air ahead, through the real press. Logs what took each press.
      const tag = process.env.TAG ? `${process.env.TAG}-` : ''
      await setUp([1, 0.05, 0.05], 2)
      await fall()
      await page.waitForTimeout(4000)
      const press = (dx, dy) => page.evaluate(async ([dx, dy]) => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
        const { terrainInput } = await window.__imp('/src/terrain/terrainInput.ts')
        const mp = await window.__imp('/src/store/mainPlace.ts')
        const sh = (await window.__imp('/src/store/useShards.ts')).useShards
        T.getState().toSlot({ kind: 'shard', id: 'wellbuild-crystal' }, 5)
        T.setState({ inventory: { ...T.getState().inventory, slot: 5 } })
        const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
        for (const ww of wb.useWellBuilds.getState().wells) { wb.buildsOf(ww.id).blocks.clear() }
        const before = wb.buildsOf(w.id).shards.size
        ;(await window.__imp('/src/lib/walkLook.ts')).walkLookBy(dx, dy)
        await new Promise((r) => setTimeout(r, 1500))
        const aim = wb.wellAim.now
        terrainInput.action = { kind: 'place', at: null }
        await new Promise((r) => setTimeout(r, 1500))
        return { before, after: wb.buildsOf(w.id).shards.size, aim: aim && { air: !!aim.air, target: aim.target }, mainPlacing: mp.mainPlacing(), pending: sh.getState().pending !== null }
      }, [dx, dy])
      console.log(S, 'sideplace ground', JSON.stringify(await press(0, Math.round(40 * 1))))
      await shot(`${tag}sideplace-ground`)
      console.log(S, 'sideplace air', JSON.stringify(await press(Math.round(25), -Math.round(40))))
      await shot(`${tag}sideplace-air`)
      console.log(S, 'sideplace shards', JSON.stringify(await page.evaluate(async () => {
        const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const out = []
        window.__scene?.traverse?.((o) => {
          if (o.name !== 'well-builds') return
          o.traverse((m) => {
            if (m.name !== 'shard-faces') return
            const e = m.matrixWorld.elements, f = o.matrixWorld.elements
            // Its up (model Y) and its way from the well's centre, in the scene.
            const up = [e[4], e[5], e[6]], l = Math.hypot(...up)
            const out2 = [e[12] - f[12], e[13] - f[13], e[14] - f[14]], l2 = Math.hypot(...out2)
            out.push({ dot: +((up[0] * out2[0] + up[1] * out2[1] + up[2] * out2[2]) / l / l2).toFixed(3), visible: m.visible })
          })
        })
        return { workshop: W.getState().shards.map((x) => x.id), stored: wb.useWellBuilds.getState().wells.map((w) => [...wb.buildsOf(w.id).shards.entries()]), drawn: out }
      })))
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(3500)
      await shot(`${tag}sideplace-3p`)
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
    }
    if (ONLY.includes('signplace')) {
      // The signpost through the real presses on the side of the well: PLACE lines it up (its cards), the ghost stands in
      // the well's cell facing you (red knob on your right), PLACE puts it there; then from round the other side.
      const tag = process.env.TAG ? `${process.env.TAG}-` : ''
      await setUp([1, 0.05, 0.05], 2)
      await fall()
      await page.waitForTimeout(4000)
      const state = () => page.evaluate(async () => {
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        const mp = await window.__imp('/src/store/mainPlace.ts')
        const sh = (await window.__imp('/src/store/useShards.ts')).useShards
        const t = await window.__imp('/src/store/wellShardTurn.ts')
        const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
        const a = wb.wellAim.now
        const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
        const Wk = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
        return { workshop: Wk.getState().shards.length, message: T.getState().message, lined: mp.mainPlacing(), pending: sh.getState().pending?.type ?? null, takes: t.wellTakesPlacing(), target: a?.target ?? null, spin: a ? wb.aimSpin(a, t.wellQuarters()) : null, stored: [...wb.buildsOf(w.id).spins.entries()], shards: wb.buildsOf(w.id).shards.size }
      })
      const press = () => page.evaluate(async () => {
        const { terrainInput } = await window.__imp('/src/terrain/terrainInput.ts')
        terrainInput.action = { kind: 'place', at: null }
        await new Promise((r) => setTimeout(r, 1500))
      })
      await hand()
      await page.evaluate(async () => {
        const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
        const wb = await window.__imp('/src/store/wellBuilds.ts')
        for (const ww of wb.useWellBuilds.getState().wells) { wb.buildsOf(ww.id).blocks.clear(); wb.buildsOf(ww.id).shards.clear(); wb.buildsOf(ww.id).spins.clear() }
        T.getState().toSlot({ kind: 'shard', id: 'wellbuild-sign' }, 5)
        T.setState({ inventory: { ...T.getState().inventory, slot: 5 } })
        ;(await window.__imp('/src/lib/walkLook.ts')).walkLookBy(0, Math.round(40 * innerWidth / 390))
      })
      await page.waitForTimeout(1500)
      await press()
      console.log(S, 'signplace lined up', JSON.stringify(await state()))
      await page.waitForTimeout(1500)
      await shot(`${tag}signplace-ghost`)
      await press()
      console.log(S, 'signplace placed', JSON.stringify(await state()))
      await page.waitForTimeout(1500)
      await shot(`${tag}signplace-placed`)
      // A quarter turn from the TURN card's Y, and the ghost beside it.
      await page.evaluate(async () => {
        const sh = (await window.__imp('/src/store/useShards.ts')).useShards
        sh.getState().turnDeploy(1)
        ;(await window.__imp('/src/lib/walkLook.ts')).walkLookBy(Math.round(30 * innerWidth / 390), 0)
      })
      await page.waitForTimeout(2000)
      console.log(S, 'signplace turned', JSON.stringify(await state()))
      await shot(`${tag}signplace-turned`)
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
      await page.waitForTimeout(3500)
      await shot(`${tag}signplace-3p`)
      // The cards' own PLACE in VIEW, the cross off the well: no world-aligned shard beside a well.
      await page.evaluate(() => document.querySelector('.deploybar__deploy')?.click())
      await page.waitForTimeout(800)
      console.log(S, 'signplace view press', JSON.stringify(await state()))
      await page.evaluate(async () => (await window.__imp('/src/store/viewToggle.ts')).pressView())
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
