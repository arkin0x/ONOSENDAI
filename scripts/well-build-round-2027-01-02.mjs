/**
 * well-build-round-2027-01-02.mjs - the `?wellbuild=1` sandbox round of 2027-01-02, the owner's three bugs, in a real
 * browser with a recording (Playwright's video, <size>-video/*.webm) and frames.
 *
 * | Scene | What |
 * |---|---|
 * | walls | a wall two blocks high, then a tall shard wall, straight ahead on the well's top, a side and its underside: W held for ten seconds into each (and aslant on the top); the walker's middle against them measured every tenth of a second: how near, and whether it is ever inside. A frame strip each |
 * | beside | standing pressed against a wall of blocks a quarter of the way off a face's middle (top, side, underside), as in the owner's clip: VIEW behind you (3p) and MAIN (1p) frames; where the avatar is drawn against the eye and the walker, and whether the camera is inside a block |
 * | nudge | a tall crystal in hand on the top, in MAIN: PLACE lines it up, the cards' NUDGE, the pad's down arrow tapped six times (it stops where the crystal would no longer come out of the ground), the cards' main button places it; the page reloaded, the same view |
 *
 * Every build is set straight into this device's storage, as the sandbox keeps them; every placing step is a real tap
 * or key. LOCAL: a fresh key, every socket answered here, every other host blocked; nothing is sent (counted anyway).
 *
 * Usage: start the dev server, then
 *   ONLY=walls,beside,nudge node scripts/well-build-round-2027-01-02.mjs [http://127.0.0.1:5173/] [out dir] [412x915 1440x900 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL0 = 'http://127.0.0.1:5173/', OUT = 'well-build-round', ...SIZES] = process.argv
const URL = URL0 + (URL0.includes('?') ? '&' : '?') + 'wellbuild=1'
mkdirSync(OUT, { recursive: true })
const ONLY = (process.env.ONLY ?? 'walls,beside,nudge').split(',')
const FACES = (process.env.FACES ?? 'top,side,under').split(',')
const WALK_MS = Number(process.env.WALK_MS ?? 10000)
let sent = 0
let failed = false
const fail = (S, what, data) => { console.log(S, 'FAIL', what, JSON.stringify(data ?? null)); failed = true }

for (const S of SIZES.length ? SIZES : ['412x915', '1440x900']) {
  const [w, h] = S.split('x').map(Number)
  const touch = w < 1000
  const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  try {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, recordVideo: { dir: `${OUT}/${S}-video`, size: { width: Math.min(w, 720), height: Math.round(Math.min(w, 720) * h / w) } } })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => console.log('page error', e.message))
    page.on('console', (m) => { if ((m.type() === 'error') && (process.env.DEBUG || /shader|GLSL|THREE|WebGL|program|wellbuild|WellBuild/i.test(m.text()))) console.log('console', m.type(), m.text().slice(0, 800)) })
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(() => {
      try { performance.setResourceTimingBufferSize(100000) } catch {}
      window.__imp = (p) => {
        const seen = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => { try { return new URL(n).pathname === p } catch { return false } })
        return import(seen.length ? seen[seen.length - 1] : p)
      }
    })
    await page.addInitScript(() => { let last = 0; const tick = (t) => { if (last) (window.__dts ??= []).push(t - last); if ((window.__dts?.length ?? 0) > 2000) window.__dts.shift(); last = t; requestAnimationFrame(tick) }; requestAnimationFrame(tick) })
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])

    const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
    const arrive = async (extra = '') => {
      await page.goto(URL + extra, { waitUntil: 'load' })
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

    /** This round's shards in the workshop: a tall crystal, a shard wall and a cube. Model units of a gibson at unit 0. */
    const shards = () => page.evaluate(async () => {
      const W = (await window.__imp('/src/store/useWorkshop.ts')).useWorkshop
      const at = (q) => { const t = q.map((x) => Math.round(x * 120)); const p = t.map((x) => Math.floor(x / 120)); const r = t.map((x, n) => x - p[n] * 120); return r.some((x) => x) ? { p, t: r } : { p } }
      const c = [0.3, 0.95, 1], d = [0.1, 0.35, 0.6], e = [0.95, 0.45, 0.2]
      // A tall crystal: an eight-sided spire, 4 gibsons from its base to its point, its origin at its base.
      const cv = [], cf = []
      for (let q = 0; q < 8; q++) { const a = (q / 8) * Math.PI * 2; cv.push({ ...at([Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45]), c: d }) }
      for (let q = 0; q < 8; q++) { const a = ((q + 0.5) / 8) * Math.PI * 2; cv.push({ ...at([Math.cos(a) * 0.35, 3, Math.sin(a) * 0.35]), c: c }) }
      cv.push({ ...at([0, 4, 0]), c: c }, { ...at([0, 0, 0]), c: e })
      for (let q = 0; q < 8; q++) { const n = (q + 1) % 8; cf.push([q, 8 + q, n], [n, 8 + q, 8 + n], [8 + q, 16, 8 + n], [q, n, 17]) }
      const spire = { id: 'wellround2-spire', name: 'Spire', unit: 0, extent: 16, mode: 'solid', vertices: cv, faces: cf, up: false, spin: 0, extra: { constrain: 'opaque' } }
      // A closed box from lo to hi.
      const box = (id, name, lo, hi, col) => {
        const vertices = []
        for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ ...at([x, y, z]), c: col })
        const faces = []
        for (const [a, b, cc, dd] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, cc], [a, cc, dd])
        return { id, name, unit: 0, extent: 16, mode: 'solid', vertices, faces, up: false, spin: 0, extra: { constrain: 'opaque' } }
      }
      const wall = box('wellround2-wall', 'Shard wall', [-1.5, 0, -0.25], [1.5, 2.5, 0.25], c)
      const cube = box('wellround2-cube', 'Cube', [-0.5, 0, -0.5], [0.5, 1, 0.5], e)
      for (const m of [spire, wall, cube]) if (!W.getState().shards.some((x) => x.id === m.id)) W.getState().addShard(m, m.name, m.id)
      return W.getState().shards.filter((x) => x.id.startsWith('wellround2-')).length
    })
    console.log(S, 'shards', await shards())

    // The well planted so you come down onto its top, a side or its underside; `off` gibsons along the face from its
    // middle (where the well's up is well off the world's axis, as in the owner's clip).
    const FACE = { top: [0, 1, 0], side: [1, 0, 0], under: [0, -1, 0] }
    const ASIDE = { top: [1, 0, 0], side: [0, 0, 1], under: [0, 0, 1] }
    const plant = (n, aside, off) => page.evaluate(async ([n, aside, off]) => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const C = (await window.__imp('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const hh = C.position
      const R = wb.SANDBOX_CORES + 2
      const at = { x: hh.x - BigInt(n[0] * R + aside[0] * off), y: hh.y - BigInt(n[1] * R + aside[1] * off), z: hh.z - BigInt(n[2] * R + aside[2] * off) }
      const well = wb.placedWell(at, C.plane)
      localStorage.setItem(`onosendai:well-build:cells:${well.id}`, JSON.stringify({ v: 2, blocks: {}, shards: {} }))
      localStorage.setItem('onosendai:well-build:placed', JSON.stringify({ x: at.x.toString(), y: at.y.toString(), z: at.z.toString(), plane: C.plane }))
      wb.resetWellBuildForTest()
      wb.startWellBuild()
      const w = wb.useWellBuilds.getState().wells.find((x) => !x.wild)
      return { r: w?.grid.r, away: w ? Math.hypot(Number(w.at.x - hh.x), Number(w.at.y - hh.y), Number(w.at.z - hh.z)) : 0 }
    }, [n, aside, off])
    const float = () => page.evaluate(async () => { const w = (await window.__imp('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(false); w.getState().enter() })
    const fall = () => page.evaluate(async () => { (await window.__imp('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
    const look = (dx, dy) => page.evaluate(async ([dx, dy]) => { (await window.__imp('/src/lib/walkLook.ts')).walkLookBy(Math.round(dx * innerWidth / 390), Math.round(dy * innerWidth / 390)) }, [dx, dy])
    // Straight up (clamped), then down to the horizon and `down` (390ths of a turn) past it: the same pitch everywhere.
    const levelLook = async (down) => { await look(0, -300); await page.waitForTimeout(900); await look(0, 97.1 + down); await page.waitForTimeout(900) }
    /** Floating, the well planted under you, gravity on: down onto the face, looking a little down. */
    const setUp = async (face, off = 0) => {
      await float()
      await page.waitForTimeout(1500)
      console.log(S, 'planted', face, JSON.stringify(await plant(FACE[face], ASIDE[face], off)))
      await page.waitForTimeout(1000)
      await fall()
      await page.waitForTimeout(8000)
      await levelLook(14)
      await page.waitForTimeout(800)
    }
    /** Where the walker is in the well's frame, its up, the way it looks and its right (unit vectors, cyberspace axes). */
    const here = () => page.evaluate(async () => {
      const { wellWalker, wellField, wellHold } = await window.__imp('/src/store/wellHold.ts')
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
      const { walkFacing } = await window.__imp('/src/lib/walkEye.ts')
      const w = wb.useWellBuilds.getState().wells[0]
      if (!w) return null
      const Cc = new Float64Array(3)
      const slot = wellField.slotOf(w.key)
      if (slot < 0 || !wellField.centreOf(slot, Cc)) return null
      const d = [wellWalker.p[0] - Cc[0], wellWalker.p[1] - Cc[1], wellWalker.p[2] - Cc[2]]
      const L = Math.hypot(...d), u = d.map((x) => x / L)
      const flat = (v) => { const k = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]; const q = [v[0] - k * u[0], v[1] - k * u[1], v[2] - k * u[2]]; const l = Math.hypot(...q) || 1; return q.map((x) => x / l) }
      const f = flat([walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z])
      // Right of the way you look, as D walks (cyberspace axes: up cross forward).
      const rt = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]]
      return { d, u, f, rt, over: +(L - w.grid.r).toFixed(3), cell: g.cellOf(w.grid, d[0], d[1], d[2]), held: wellHold.active, grounded: wellWalker.grounded }
    })
    /** Builds set into the well now (cells by key), kept in this device's storage as the sandbox keeps them, drawn at once. */
    const setBuilds = (blocks, shardCells) => page.evaluate(async ([blocks, shardCells]) => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const w = wb.useWellBuilds.getState().wells[0]
      const b = wb.buildsOf(w.id)
      b.blocks.clear(); b.shards.clear(); b.spins.clear(); b.units.clear(); b.lifted.clear()
      for (const [k, v] of Object.entries(blocks)) b.blocks.set(k, v)
      for (const [k, v] of Object.entries(shardCells)) { b.shards.set(k, v.id); if (v.spin) b.spins.set(k, v.spin) }
      localStorage.setItem(`onosendai:well-build:cells:${w.id}`, JSON.stringify({ v: 2, blocks: Object.fromEntries(b.blocks), shards: Object.fromEntries(b.shards), spins: Object.fromEntries(b.spins) }))
      wb.useWellBuilds.setState((s) => ({ version: s.version + 1 }))
    }, [blocks, shardCells])
    /** The cell at `p` (well frame), and the spin whose +Z faces along `way` there (so a box's broad side faces the walker). */
    const cellAt = (p, way) => page.evaluate(async ([p, way]) => {
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
      const sp = await window.__imp('/src/lib/wellGrid/shardPose.ts')
      const w = wb.useWellBuilds.getState().wells[0]
      const c = { ...g.cellOf(w.grid, p[0], p[1], p[2]), k: 0 }
      return { c, key: `${c.f}:${c.i}:${c.j}:0`, spin: way ? sp.facingSpin(w.grid, c, way) : 0 }
    }, [p, way])
    const key = (code, down) => page.evaluate(async ([code, down]) => {
      const k = await window.__imp('/src/hooks/useKeyboard.ts')
      if (down) k.walkKeyDown({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
      else k.walkKeyUp(code)
    }, [code, down])
    const shot = async (name) => {
      if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
      return page.screenshot({ timeout: 120000, path: name ? `${OUT}/${S}-${name}.png` : undefined })
    }
    const strip = async (bufs, name, height = 300) => {
      const p2 = await ctx.newPage()
      const imgs = bufs.map((b) => `<img src="data:image/png;base64,${b.toString('base64')}" style="height:${height}px;margin-right:4px">`).join('')
      await p2.setContent(`<html><body style="margin:0;background:#000"><div id="strip" style="display:flex;width:max-content">${imgs}</div></body></html>`)
      await p2.waitForTimeout(500)
      await p2.locator('#strip').screenshot({ path: `${OUT}/${S}-${name}.png` })
      await p2.close()
    }
    // A press, as a hand does it: a tap, or the mouse onto the button and a click (a captured mouse freed first, as Esc does).
    const pressAt = async (el, label) => {
      await el.scrollIntoViewIfNeeded().catch(() => {})
      const box = await el.boundingBox()
      if (!box) { console.log('  no box', label); return false }
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      const said = await el.evaluate((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 60))
      if (touch) await page.touchscreen.tap(at.x, at.y)
      else {
        const freed = await page.evaluate(() => { if (!document.pointerLockElement) return false; document.exitPointerLock(); return true })
        if (freed) await page.waitForTimeout(400)
        await page.mouse.move(at.x, at.y, { steps: 4 })
        await page.waitForTimeout(300); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up()
      }
      console.log(S, '  tapped', label, JSON.stringify(said))
      await page.waitForTimeout(1000)
      return true
    }
    const tapSel = async (sel, label) => {
      const el = page.locator(sel).filter({ visible: true }).first()
      if (!(await el.count())) { console.log(S, '  missing', label ?? sel); return false }
      return pressAt(el, label ?? sel)
    }
    const ui = () => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent !== null).map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 28)).filter(Boolean).join(' | '))
    const place = async () => {
      if (!touch) { await page.keyboard.press('e'); console.log(S, '  key E'); await page.waitForTimeout(1200); return }
      if (!(await page.locator('button.terrain-act--place').filter({ visible: true }).count()) && await page.locator('.deploybar__deploy').filter({ visible: true }).count()) return tapSel('.deploybar__deploy', 'cards main button')
      if (!(await tapSel('button.terrain-act--place', 'PLACE'))) console.log(S, '  touch ui:', await ui())
    }
    const viewNow = () => page.evaluate(async () => (await window.__imp('/src/store/followView.ts')).useFollowView.getState().on ? '3p' : '1p')
    const toView = async (v) => {
      for (let i = 0; i < 3 && (await viewNow()) !== v; i++) {
        if (touch) { if (!(await tapSel('.terraindock__btn--view:not([aria-hidden="true"]), button.touchops__commit.is-view:not([aria-hidden="true"])', 'VIEW'))) console.log(S, '  touch ui:', await ui()) }
        else { await page.keyboard.press('v'); console.log(S, '  key V') }
        await page.waitForTimeout(2500)
      }
      if ((await viewNow()) !== v) console.log(S, '  view is', await viewNow(), 'not', v)
    }

    /** The walker against the builds now: its middle's nearest face (level, 72 ways at three heights), and whether its body is inside one. */
    const against = () => page.evaluate(async () => {
      const { wellWalker, wellField } = await window.__imp('/src/store/wellHold.ts')
      const wb = await window.__imp('/src/store/wellBuilds.ts')
      const g = await window.__imp('/src/lib/wellGrid/wellGrid.ts')
      const sw = await window.__imp('/src/lib/wellGrid/shardWalls.ts')
      const w = wb.useWellBuilds.getState().wells[0]
      const Cc = new Float64Array(3)
      wellField.centreOf(wellField.slotOf(w.key), Cc)
      const p = [wellWalker.p[0] - Cc[0], wellWalker.p[1] - Cc[1], wellWalker.p[2] - Cc[2]]
      const b = wb.buildsOf(w.id)
      const solid = (f, i, j, k) => b.blocks.has(`${f}:${i}:${j}:${k}`)
      const walls = wb.shardWallsOf(w)
      const L = Math.hypot(...p), u = p.map((x) => x / L)
      const e1 = (() => { const a = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; const c = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]]; const l = Math.hypot(...c); return c.map((x) => x / l) })()
      const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]]
      let near = 3, inside = false
      for (const hgt of [0.05, 0.5, 0.95]) {
        const o = [p[0] + u[0] * hgt, p[1] + u[1] * hgt, p[2] + u[2] * hgt]
        const c = g.cellOf(w.grid, o[0], o[1], o[2])
        if ((c.k >= 0 && solid(c.f, c.i, c.j, c.k)) || (walls.length && sw.inShardWalls(walls, o))) inside = true
        for (let s = 0; s < 72; s++) {
          const a = (s / 72) * Math.PI * 2
          const d = [e1[0] * Math.cos(a) + e2[0] * Math.sin(a), e1[1] * Math.cos(a) + e2[1] * Math.sin(a), e1[2] * Math.cos(a) + e2[2] * Math.sin(a)]
          if (b.blocks.size) { const hit = g.rayWalk(w.grid, o, d, 3, solid, false); if (hit) near = Math.min(near, hit.through === 'start' ? 0 : hit.t) }
          if (walls.length) { const hit = sw.firstShardWall(walls, o, [d[0] * 3, d[1] * 3, d[2] * 3]); if (hit) near = Math.min(near, hit.s * 3) }
        }
      }
      const dts = window.__dts ?? []; window.__dts = []
      return { near: +near.toFixed(3), inside, over: +(L - w.grid.r).toFixed(3), p: p.map((x) => +x.toFixed(2)), builds: b.blocks.size + b.shards.size, grounded: wellWalker.grounded, held: (await window.__imp('/src/store/wellHold.ts')).wellHold.active, maxDt: dts.length ? Math.round(Math.max(...dts)) : 0 }
    })
    /** W held `ms` (with `side`, D or A too), the walker measured every tenth of a second, a frame every `every` ms. */
    const holdWalk = async (ms, name, side = null, every = 2000) => {
      const bufs = [await shot(null)]
      let least = Infinity, inside = false, t0 = Date.now(), lastShot = t0, n = 0
      await key('KeyW', true)
      if (side) await key(side, true)
      while (Date.now() - t0 < ms) {
        await page.waitForTimeout(100)
        const a = await against()
        least = Math.min(least, a.near); inside ||= a.inside; n++
        if (process.env.TRACE) console.log(S, `  ${name} t=${Date.now() - t0}`, JSON.stringify(a))
        if (Date.now() - lastShot >= every) { lastShot = Date.now(); bufs.push(await shot(null)) }
      }
      await key('KeyW', false)
      if (side) await key(side, false)
      bufs.push(await shot(`${name}-end`))
      await strip(bufs, name)
      return { least: +least.toFixed(3), inside, samples: n }
    }

    const table = []
    if (ONLY.includes('walls')) {
      for (const face of FACES) {
        for (const kind of ['blocks', 'shard']) {
          for (const aslant of face === 'top' ? [false, true] : [false]) {
            await setUp(face)
            const at = await here()
            if (!at || !at.held) { fail(S, `walls ${face}: not on the well`, at); continue }
            // Straight ahead, or aslant: the same wall, walked into at 45 degrees (W and D held), so the walker slides along it.
            // (Aslant, the wall's middle is as far to the right as ahead, where a walk at 45 degrees meets it.)
            const ahead = at.d.map((x, i) => x + at.f[i] * 2.5 + (aslant ? at.rt[i] * 2.5 : 0))
            const cell = await cellAt(ahead, at.f.map((x) => -x))
            if (kind === 'blocks') {
              const blocks = {}
              for (let s = -10; s <= 14; s++) {
                const c = (await cellAt(ahead.map((x, i) => x + at.rt[i] * s * 0.35), null)).c
                for (let k = 0; k < 2; k++) blocks[`${c.f}:${c.i}:${c.j}:${k}`] = k ? 4 : 1
              }
              await setBuilds(blocks, {})
            } else await setBuilds({}, { [cell.key]: { id: 'wellround2-wall', spin: cell.spin } })
            await page.waitForTimeout(1500)
            const name = `walls-${face}-${kind}${aslant ? '-aslant' : ''}`
            // Aslant: W and D held together, the way between ahead and right.
            const r = await holdWalk(WALK_MS, name, aslant ? 'KeyD' : null)
            table.push({ size: S, face, kind, way: aslant ? 'aslant' : 'straight', ...r })
            console.log(S, name, JSON.stringify(r))
            if (r.inside) fail(S, `${name}: inside`, r)
            if (r.least < 0.18) fail(S, `${name}: nearer than the walker's room`, r)
          }
        }
      }
      console.log(S, 'WALLS TABLE')
      for (const t of table) console.log(`${t.size} ${t.face} ${t.kind} ${t.way} nearest=${t.least} inside=${t.inside} samples=${t.samples}`)
    }

    if (ONLY.includes('beside')) {
      for (const face of FACES) {
        await setUp(face, 17)
        const at = await here()
        if (!at || !at.held) { fail(S, `beside ${face}: not on the well`, at); continue }
        // A wall of blocks two high along the walker's right, the way it looks, as in the owner's clip.
        const blocks = {}
        for (let s = -6; s <= 48; s++) {
          const p = at.d.map((x, i) => x + at.f[i] * s * 0.35 + at.rt[i] * 1.0)
          const c = (await cellAt(p, null)).c
          for (let k = 0; k < 2; k++) blocks[`${c.f}:${c.i}:${c.j}:${k}`] = k ? 4 : 1
        }
        await setBuilds(blocks, {})
        // Pressed against it, walking on along it (W and D), then let go there.
        await key('KeyW', true); await key('KeyD', true)
        await page.waitForTimeout(1000)
        await key('KeyW', false); await key('KeyD', false)
        await page.waitForTimeout(1200)
        for (const view of ['3p', '1p']) {
          await toView(view)
          await page.waitForTimeout(2000)
          await shot(`beside-${face}-${view}`)
          // Render space: the avatar against the first-person eye (the camera in 1p, the eye VIEW's camera stands back
          // from in 3p), across the walker's up as the well turns the picture (scene/wellRoll.ts walkerUp).
          const m = await page.evaluate(async () => {
            const { walkerUp } = await window.__imp('/src/scene/wellRoll.ts')
            const { followCam } = await window.__imp('/src/scene/followCam.ts')
            const cam = window.__camera
            let avatar = null, rock = null
            window.__scene?.traverse?.((o) => { if (o.name === 'focus-avatar') avatar = o; if (o.name === 'follow-rock') rock = o })
            if (!cam || !avatar) return null
            const u = walkerUp(cam.position.clone())
            const eye = followCam.applied ? followCam.eye.clone() : cam.position.clone()
            const d = avatar.getWorldPosition(cam.position.clone()).sub(eye)
            const k = d.dot(u)
            const aside = d.clone().addScaledVector(u, -k).length()
            const back = cam.position.clone().sub(eye)
            // The avatar as drawn: its bounding sphere's radius in gibsons (render units at a gibson's zoom).
            const box = new window.__camera.position.constructor()
            let radius = 0
            avatar.traverse((o) => { if (!o.geometry || !o.visible) return; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); const sc = o.getWorldScale(box.clone()); radius = Math.max(radius, o.geometry.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z)) })
            return { avatarRadius: +radius.toFixed(3), third: followCam.applied, upTilt: +(Math.acos(Math.min(1, Math.abs(u.y))) * 180 / Math.PI).toFixed(1), avatarUnderEye: +k.toFixed(3), avatarAside: +aside.toFixed(3), cameraBack: +back.length().toFixed(2), camInBlock: !!rock?.visible }
          })
          const a = await against()
          console.log(S, `beside-${face}-${view}`, JSON.stringify({ ...m, walker: a }))
          if (!m) { fail(S, `beside ${face} ${view}: nothing measured`); continue }
          // On foot VIEW's camera never comes nearer than just past your avatar (owner, 2026-12-21; scene/followCam.ts): with
          // less room it stays there and the near plane cuts away what is between. Inside a block anywhere else is a fault.
          if (m.camInBlock && m.cameraBack > 2.1) fail(S, `beside ${face} ${view}: camera inside a block`, m)
          else if (m.camInBlock) console.log(S, `beside-${face}-${view} tight: the camera at its nearest, the block between cut away`)
          if (m.avatarAside > 0.03) fail(S, `beside ${face} ${view}: the avatar drawn beside the eye`, m)
          if (a.inside) fail(S, `beside ${face}: the walker inside the wall`, a)
        }
        await toView('1p')
      }
    }

    if (ONLY.includes('nudge')) {
      // In MAIN (first person), where a player builds; VIEW is for looking.
      for (const view of ['1p']) {
        await setUp('top')
        const at = await here()
        if (!at || !at.held) { fail(S, 'nudge: not on the well', at); continue }
        await toView(view)
        await levelLook(view === '3p' ? 20 : 45)
        await page.waitForTimeout(1500)
        // The spire in hand (slot 6), as a player keeps it there.
        await page.evaluate(async () => {
          const T = (await window.__imp('/src/store/useTerrain.ts')).useTerrain
          T.getState().toSlot({ kind: 'shard', id: 'wellround2-spire' }, 5)
        })
        await page.waitForTimeout(800)
        if (touch) await tapSel('[aria-label^="Spire"]', 'slot 6 (Spire)'); else { await page.keyboard.press('6'); console.log(S, '  key 6') }
        await page.waitForTimeout(1200)
        const aimed = () => page.evaluate(async () => { const wb = await window.__imp('/src/store/wellBuilds.ts'); const a = wb.wellShardAim(); return a?.target ?? null })
        await place()
        await page.waitForTimeout(1500)
        const first = await aimed()
        console.log(S, `nudge-${view} lined up at`, JSON.stringify(first))
        await shot(`nudge-${view}-1-lined-up`)
        if (!(await tapSel('.nudgebtn', 'NUDGE'))) console.log(S, '  touch ui:', await ui())
        const ks = []
        for (let n = 0; n < 6; n++) {
          await tapSel('.touchpad--nudge .touchpad__key--down, .touchpad.is-open .touchpad__key--down', 'nudge down')
          await page.waitForTimeout(600)
          ks.push((await aimed())?.k ?? null)
        }
        console.log(S, `nudge-${view} layers after each down`, JSON.stringify(ks))
        await shot(`nudge-${view}-2-nudged-down`)
        // Placed: the cards' main button.
        await tapSel('.deploybar__deploy', 'cards main button')
        await page.waitForTimeout(2000)
        const kept = () => page.evaluate(async () => { const wb = await window.__imp('/src/store/wellBuilds.ts'); const w = wb.useWellBuilds.getState().wells[0]; return w ? [...wb.buildsOf(w.id).shards.keys()] : null })
        const placed = await kept()
        console.log(S, `nudge-${view} kept`, JSON.stringify(placed))
        await page.evaluate(async () => { (await window.__imp('/src/store/useShards.ts')).useShards.getState().cancelDeploy() })
        await page.waitForTimeout(1000)
        await shot(`nudge-${view}-3-placed`)
        // Reloaded: the same well from this device's storage, the same view.
        await arrive()
        await shards()
        await float()
        await page.waitForTimeout(1500)
        await fall()
        await page.waitForTimeout(8000)
        await toView(view)
        await levelLook(view === '3p' ? 20 : 45)
        await page.waitForTimeout(2500)
        await shot(`nudge-${view}-4-reloaded`)
        const after = await kept()
        console.log(S, `nudge-${view} after the reload`, JSON.stringify(after))
        const low = Math.min(...ks.filter((k) => k !== null))
        if (!(low < 0)) fail(S, `nudge ${view}: never below the ground`, ks)
        if (!placed || placed.length !== 1 || Number(placed[0].split(':')[3]) !== low) fail(S, `nudge ${view}: not kept at the nudged layer`, { placed, low })
        if (!after || after.join() !== (placed ?? []).join()) fail(S, `nudge ${view}: not the same after the reload`, { placed, after })
        await toView('1p')
      }
    }

    // After the nudge: the off-well scene leaves surveyed ground round you.
    if (ONLY.includes('offwell')) {
      // The same framing off the well, for comparison: floating in the world, the well planted far away, the preview's
      // aiming wall (store/useTerrain.ts testWall, kept on this device, never published) three cells ahead; W and D
      // into it, then turned so it is on your right, as on the well. The stop measured from the eye to the wall's face.
      await float()
      await page.waitForTimeout(1500)
      console.log(S, 'offwell: the well', JSON.stringify(await plant([1, 0, 0], [0, 0, 1], 400)))
      await arrive('&swarm=1')
      await float()
      await page.waitForTimeout(2000)
      await levelLook(0)
      const surveyed = await page.evaluate(async () => {
        const t = await window.__imp('/src/store/useTerrain.ts')
        let n = 0
        for (let i = 0; i < 6; i++) { const k = t.surveyTarget(); if (!k) break; await t.useTerrain.getState().survey(k); n++ }
        return n
      })
      await page.waitForTimeout(2000)
      const set = await page.evaluate(async () => (await window.__imp('/src/store/useTerrain.ts')).useTerrain.getState().testWall(3))
      console.log(S, 'offwell surveyed', surveyed, 'wall blocks', set)
      await page.waitForTimeout(2500)
      const stopOff = () => page.evaluate(async () => {
        const t = await window.__imp('/src/store/useTerrain.ts')
        const { terrainCursor } = await window.__imp('/src/lib/terrain/terrainCursor.ts')
        const s = t.terrainSession, e = terrainCursor.eye
        if (!s || !e) return null
        // The nearest solid cell face from the eye, level, over 72 ways (a cell d spans d - 0.5 to d + 0.5 here).
        let near = 3
        for (let a = 0; a < 72; a++) {
          const d = [Math.cos((a / 72) * Math.PI * 2), 0, Math.sin((a / 72) * Math.PI * 2)]
          for (let r = 0; r < 3; r += 0.005) if (s.world.blockCs(Math.round(e[0] + d[0] * r), Math.round(e[1]), Math.round(e[2] + d[2] * r)) > 0) { near = Math.min(near, r); break }
        }
        return +near.toFixed(3)
      })
      const bufs = [await shot(null)]
      await key('KeyW', true); await key('KeyD', true)
      await page.waitForTimeout(2500)
      await key('KeyW', false); await key('KeyD', false)
      await page.waitForTimeout(1000)
      bufs.push(await shot(null))
      console.log(S, 'offwell stop after the walk', await stopOff())
      // Turned a quarter to the left: the wall on your right, as the well's beside scene.
      await look(-97.5, 0)
      await page.waitForTimeout(1500)
      for (const view of ['3p', '1p']) {
        await toView(view)
        await page.waitForTimeout(2000)
        await shot(`offwell-beside-${view}`)
        const m = await page.evaluate(async () => {
          const { followCam } = await window.__imp('/src/scene/followCam.ts')
          let avatar = null, rock = null
          window.__scene?.traverse?.((o) => { if (o.name === 'focus-avatar') avatar = o; if (o.name === 'follow-rock') rock = o })
          if (!avatar) return null
          const v = window.__camera.position.clone()
          let radius = 0
          avatar.traverse((o) => { if (!o.geometry || !o.visible) return; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); const sc = o.getWorldScale(v.clone()); radius = Math.max(radius, o.geometry.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z)) })
          return { avatarRadius: +radius.toFixed(3), third: followCam.applied, camInBlock: !!rock?.visible }
        })
        console.log(S, `offwell-beside-${view}`, JSON.stringify({ ...m, stop: await stopOff() }))
      }
      await strip(bufs, 'offwell-walk')
      await toView('1p')
      await arrive()
    }
  } finally {
    await browser.close()
  }
}
console.log('events sent', sent)
if (failed || sent) process.exit(1)
