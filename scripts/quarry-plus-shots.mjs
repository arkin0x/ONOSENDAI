/**
 * quarry-plus-shots.mjs: Quarry Charge+ on screen (owner, 2026-12-24), at 412x915, 915x412 and 1440x900: its toast as
 * the hundredth Quarry Charge is placed, its blueprint's sheet from end to end, the hotbar and the bag with both charges,
 * one placed, and its crater beside a Quarry Charge's. With `measure`, on a slowed phone: what a blast of 2,744 cells
 * costs beside one of 343, and its drops as they are drawn against one drop a block.
 *
 * Nothing reaches a relay: every request but localhost's is refused, every socket is answered here, LOCAL is set before load.
 *
 * Usage: start the dev server, then node scripts/quarry-plus-shots.mjs [http://localhost:5297/] [out dir] [measure]
 * ONLY=412,1440 in the environment for some of the sizes. Exit 1 if a step did not happen.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5297/', OUT = process.argv[3] ?? '/tmp/quarry-plus-shots', MEASURE = process.argv[4] === 'measure'
mkdirSync(OUT, { recursive: true })
const SIZES = MEASURE ? [[412, 915, true]] : [[412, 915, true], [915, 412, true], [1440, 900, false]].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(s[0])))
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

for (const [w, h, touch] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket((u) => !/localhost|127\.0\.0\.1/.test(u.toString()), (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: local'])) }) })
  const page = await ctx.newPage(), sk = generateSecretKey(), pk = getPublicKey(sk)
  page.on('pageerror', (e) => { console.log(`${w} page error: ${e.message}`); problems.push(`${w}: ${e.message}`) })
  await page.addInitScript(([pk, ns]) => { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) }, [pk, nip19.nsecEncode(sk)])
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 180_000 })
  await page.waitForFunction(() => !!window.__store, null, { timeout: 180_000 })
  await page.waitForTimeout(9000)
  const shot = (n) => page.screenshot({ timeout: 150_000, path: `${OUT}/${w}x${h}-${n}.png` })
  const need = (ok, what) => { if (!ok) problems.push(`${w}: ${what}`) }
  /** Run in the page with the app's own modules: `m.name` by the paths below. */
  await page.evaluate(async () => {
    const at = {
      terrain: '/src/store/useTerrain.ts', quarry: '/src/store/useQuarry.ts', q: '/src/lib/terrain/quarry.ts', db: '/src/lib/terrain/terrainDb.ts', blocks: '/src/lib/terrain/blocks.ts', layer: '/src/lib/terrain/blockLayer.ts',
      look: '/src/lib/walkLook.ts', cyber: '/src/store/useCyberspace.ts', mining: '/src/store/miningStats.ts', bag: '/src/terrain/bagOpen.ts', pad: '/src/store/padMode.ts', nc: '/src/newcomer/useNewcomer.ts', bp: '/src/store/useBlueprints.ts', unlock: '/src/store/blueprintUnlock.ts', share: '/src/lib/shardCrypto.ts',
    }
    window.m = Object.fromEntries(await Promise.all(Object.entries(at).map(async ([k, p]) => [k, await import(p)])))
    const nc = window.m.nc.useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    window.m.pad.enterTerrainMode()
  })
  await page.waitForTimeout(3500)
  await page.evaluate(async () => { for (let i = 0; i < 4; i++) { const k = m.terrain.surveyTarget(); if (!k) break; await m.terrain.useTerrain.getState().survey(k) } })
  await page.waitForTimeout(2500)
  await page.evaluate(() => { m.terrain.useTerrain.setState({ hint: 3, message: null }); [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? ''))?.click() })
  // Places in the chunk stood in, by their cells from its corner.
  await page.evaluate(() => {
    const s = m.terrain.terrainSession, C = m.cyber.useCyberspace, o = s.world.origin, p = m.terrain.offsetOf(s, m.terrain.headNow())
    const base = p.map((v) => Math.floor(v / 32) * 32)
    window.base = base
    const go = (x, y, z) => { const at = { x: o.x + BigInt(base[0] + x), y: o.y + BigInt(base[1] + y), z: o.z + BigInt(base[2] + z) }; C.setState({ cursor: at, position: { ...C.getState().position, ...at } }) }
    window.go = go
    window.cell = (x, y, z) => [base[0] + x, base[1] + y, base[2] + z]
  })
  if (!MEASURE) {
    // 1. The toast, as the hundredth is placed.
    await page.evaluate((pk) => { for (let i = 0; i < 100; i++) m.mining.noteMining({ type: 'charge' }, pk) }, pk)
    const came = await page.waitForFunction((pk) => m.bp.useBlueprints.getState().cards.some((c) => c.rowKey === `${pk}/game:quarry-charge-plus`), pk, { timeout: 60_000 }).then(() => true, () => false)
    need(came, 'the blueprint did not come at 100')
    await page.waitForTimeout(1200)
    await shot('1-toast')
    // 2. The sheet, end to end.
    await page.evaluate(() => { m.unlock.useBlueprintUnlock.setState({ queue: [] }); m.terrain.useTerrain.setState({ sheet: true }) }); await page.waitForTimeout(500)
    await page.evaluate(() => m.bag.useBagOpen.setState({ tab: 'blueprints', blueprintsList: 'held' })); await page.waitForTimeout(900)
    const row = page.locator('.bp-row', { hasText: 'Quarry Charge+' }).first()
    if (await row.locator('[id$=toggle]').count()) { await row.locator('[id$=toggle]').click(); await page.waitForTimeout(700) }
    await shot('2-blueprints')
    await row.locator('button', { hasText: 'EXAMINE' }).click()
    await page.waitForSelector('.bp-ex'); await page.waitForTimeout(2500)
    for (let i = 0; i < 9; i++) {
      await shot(`3-sheet-${i}`)
      const more = await page.evaluate(() => { const e = document.querySelector('.bp-ex__wrap'), l = e.scrollLeft, t = e.scrollTop; e.scrollBy({ left: e.clientWidth * 0.9, top: e.scrollWidth > e.clientWidth + 4 ? 0 : e.clientHeight * 0.9, behavior: 'instant' }); return e.scrollLeft !== l || e.scrollTop !== t })
      if (!more) break
      await page.waitForTimeout(700)
    }
    await page.keyboard.press('Escape'); await page.waitForTimeout(400)
  }
  // 3. Both kinds held.
  await page.evaluate(() => { const T = m.terrain.useTerrain; T.setState({ sheet: false }); T.getState().gainCharges(7); T.getState().gainChargesPlus(7); T.getState().selectSlot(T.getState().inventory.hotbar.indexOf(m.db.QUARRY_PLUS_ID)) })
  await page.evaluate(() => {
    const T = m.terrain.useTerrain, cells = []
    // Air over a floor at 17, all of the chunk but a rim.
    for (let y = 18; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) cells.push(window.cell(x, y, z))
    window.go(16, 22, 3)
    T.getState().blast(cells)
  })
  await page.waitForTimeout(2500)
  const top = await page.evaluate(() => { const s = m.terrain.terrainSession; let y = 31; while (y > 0 && s.world.blockCs(...window.cell(20, y, 14)) === m.blocks.EMPTY) y--; return y })
  console.log(w, 'ground top', top)
  const face = async (dy, dx = 0) => { await page.evaluate(([dx, dy]) => m.look.walkLookBy(dx, dy), [dx, dy]); await page.waitForTimeout(1500) }
  if (!MEASURE) {
    await shot('4-hotbar')
    await page.evaluate(() => m.terrain.useTerrain.setState({ sheet: true })); await page.evaluate(() => m.bag.useBagOpen.setState({ tab: 'resources' })); await page.waitForTimeout(1200)
    await shot('5-bag')
    await page.evaluate(() => m.terrain.useTerrain.setState({ sheet: false })); await page.waitForTimeout(500)
    // 4. One of each placed on the ground ahead, their fuses held for the picture.
    const placed = await page.evaluate((top) => {
      window.go(10, top + 3, 8)
      const Q = m.quarry.useQuarry, n = Q.getState().charges.length
      const ok = [Q.getState().arm(window.cell(8, top + 1, 13), 'plus'), Q.getState().arm(window.cell(12, top + 1, 13), 'charge')]
      return { ok, n: Q.getState().charges.length - n, far: Q.getState().charges.map((c) => [c.kind, c.far]) }
    }, top)
    console.log(w, 'placed', JSON.stringify(placed)); need(placed.n === 2, 'the charges were not placed')
    await page.evaluate(() => m.look.faceWalkToward({ x: 0, y: -0.35, z: 1 })); await page.waitForTimeout(900)
    await shot('6-placed')
    await page.waitForFunction(() => m.quarry.useQuarry.getState().charges.length === 0, null, { timeout: 60_000 }).catch(() => problems.push(`${w}: they never went off`))
    await shot('7-just-after')
    const left = await page.evaluate(() => ({ drops: m.quarry.useQuarry.getState().drops.length, blocks: m.quarry.useQuarry.getState().drops.reduce((n, d) => n + m.q.dropBlocks(d), 0) }))
    console.log(w, 'after', JSON.stringify(left))
    // 5. The two craters side by side: fresh ground, one charge of each kind set off far enough apart, seen from above.
    // On ground not yet dug: the next chunk along X, surveyed as this one was.
    await page.evaluate(async () => {
      const s = m.terrain.terrainSession, C = m.cyber.useCyberspace, o = s.world.origin
      window.base = [window.base[0] + 32, window.base[1], window.base[2]]
      const b = window.base
      window.cell = (x, y, z) => [b[0] + x, b[1] + y, b[2] + z]
      window.go = (x, y, z) => { const at = { x: o.x + BigInt(b[0] + x), y: o.y + BigInt(b[1] + y), z: o.z + BigInt(b[2] + z) }; C.setState({ cursor: at, position: { ...C.getState().position, ...at } }) }
      window.go(16, 22, 6)
    })
    await page.waitForTimeout(4000)
    await page.evaluate(async () => { for (let i = 0; i < 4; i++) { const k = m.terrain.surveyTarget(); if (!k) break; await m.terrain.useTerrain.getState().survey(k) } }); await page.waitForTimeout(3000)
    const dug = await page.evaluate(async () => {
      const Q = m.quarry.useQuarry, T = m.terrain.useTerrain, s = m.terrain.terrainSession, cells = []
      for (let y = 18; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) cells.push(window.cell(x, y, z))
      T.getState().blast(cells)
      let y = 31; while (y > 0 && s.world.blockCs(...window.cell(12, y, 16)) === m.blocks.EMPTY) y--
      window.go(16, y + 3, 14)
      const out = []
      for (const [x, kind] of [[9, 'plus'], [24, 'charge']]) { const n = Q.getState().drops.length; Q.getState().arm(window.cell(x, y, 17), kind); const c = Q.getState().charges.at(-1); await Q.getState().detonate(c.id); out.push([kind, c.far, Q.getState().drops.length - n]) }
      window.go(16, y + 13, 5)
      return { y, out }
    })
    console.log(w, 'craters', JSON.stringify(dug))
    await page.evaluate(() => m.look.faceWalkToward({ x: 0, y: -0.9, z: 0.75 })); await page.waitForTimeout(2500)
    await shot('8-craters-with-drops')
    await page.evaluate(() => { const Q = m.quarry.useQuarry; Q.setState({ drops: [], version: Q.getState().version + 1 }) }); await page.waitForTimeout(1200)
    await shot('9-craters')
  } else {
    await page.evaluate((top) => window.go(16, top + 2, 4), top)
    await face(120)
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.evaluate(() => { const f = (window.frames_ = []); let last = performance.now(); const loop = (t) => { f.push(t - last); last = t; requestAnimationFrame(loop) }; requestAnimationFrame(loop); window.long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.long.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ entryTypes: ['longtask'] }) })
    const res = []
    /** What the page holds once its garbage is gone, MB: scripts' heap, and everything it keeps outside it (typed arrays). */
    const memory = async () => { await cdp.send('HeapProfiler.collectGarbage'); const u = await cdp.send('Runtime.getHeapUsage'); return { heap: Math.round(u.usedSize / 1e6), buffers: Math.round((u.backingStorageSize ?? 0) / 1e6) } }
    const note = async (what) => { const r = { memory: what, ...(await memory()) }; console.log(JSON.stringify(r)); res.push(r) }
    await note('before')
    const AT = [12, top - 6, 16]
    for (const [kind, at] of [['charge', [27, top - 3, 27]], ['plus', AT], ['refill', AT], ['plus', AT]]) {
      if (kind === 'refill') {
        // The crater filled again by hand, every block placed by you, so the second blast takes blocks of your own.
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
        const r = await page.evaluate(async (at) => {
          const T = m.terrain.useTerrain, s = m.terrain.terrainSession
          m.quarry.useQuarry.setState({ drops: [], version: m.quarry.useQuarry.getState().version + 1 })
          T.setState({ inventory: { ...T.getState().inventory, counts: { ...T.getState().inventory.counts, 1: 4000 } } })
          if (!T.getState().inventory.hotbar.includes(1)) T.getState().assignSlot(1, 8)
          T.getState().selectSlot(T.getState().inventory.hotbar.indexOf(1))
          const cells = m.q.blastCells(window.cell(...at), { side: 14, far: [-1, -1, -1] }).concat(m.q.blastCells(window.cell(...at), { side: 14, far: [1, 1, 1] })).sort((a, b) => a[1] - b[1])
          const t0 = performance.now()
          let placed = 0, i = 0
          for (const c of cells) { if (s.world.blockCs(...c) === m.blocks.EMPTY && T.getState().place(null, { cell: c, eye: null })) placed++; if (++i % 100 === 0) await new Promise((ok) => setTimeout(ok, 0)) }
          const word = T.getState().message
          while ([...s.pending.values()].flat().some((p) => p.state)) await new Promise((ok) => setTimeout(ok, 50))
          return { kind: 'refill', placed, ms: Math.round(performance.now() - t0), word }
        }, at)
        console.log(JSON.stringify(r)); res.push(r); await note('refilled')
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
        continue
      }
      await page.waitForTimeout(4000)
      const r = await page.evaluate(async ([kind, at]) => {
        const Q = m.quarry.useQuarry, s = m.terrain.terrainSession
        const calm = window.frames_.slice(-20).reduce((a, b) => a + b, 0) / 20
        window.frames_.length = 0
        Q.getState().arm(window.cell(...at), kind)
        const c = Q.getState().charges.at(-1), n0 = Q.getState().drops.length
        window.long.length = 0
        const box = m.q.boxOf(c), centre = window.cell(...at)
        const t0 = performance.now()
        m.quarry.blastAt(s, centre, box, c.from)
        const blast = performance.now() - t0
        Q.setState({ charges: Q.getState().charges.filter((x) => x !== c) })
        while ([...s.pending.values()].flat().some((p) => p.state)) await new Promise((ok) => setTimeout(ok, 5))
        const stored = performance.now() - t0
        await new Promise((ok) => setTimeout(ok, 5000))
        const drops = Q.getState().drops.slice(n0)
        return { kind, blastMs: Math.round(blast), storedMs: Math.round(stored), took: s.world.blockCs(...centre) === m.blocks.EMPTY, drops: Q.getState().drops.length - n0, blocks: drops.reduce((n, d) => n + m.q.dropBlocks(d), 0), calmFrame: Math.round(calm), worstFrame: Math.round(Math.max(...window.frames_)), frames: window.frames_.slice(-10).map(Math.round), long: window.long.slice(0, 12) }
      }, [kind, at])
      console.log(JSON.stringify(r)); res.push(r); await note(`after ${kind}`)
    }
    // The same blocks, one a drop, against the merged ones.
    for (const most of ['merged', 'one a block']) {
      const r = await page.evaluate(async (most) => {
        const Q = m.quarry.useQuarry, s = m.terrain.terrainSession, taken = m.q.blastCells(window.cell(12, 9, 16), { side: 14, far: [1, 1, 1] }).map((at, i) => ({ at, carry: 1 + ((at[0] + at[1]) % 3 + 3) % 3, i }))
        const { drops } = m.q.blastDrops(taken, s.world.origin, s.plane, Date.now(), most === 'merged' ? undefined : 1e9)
        window.go(16, 60, 16)
        const t0 = performance.now()
        Q.setState({ drops, version: Q.getState().version + 1 })
        const set = performance.now() - t0
        await new Promise((ok) => setTimeout(ok, 1500)); window.frames_.length = 0
        await new Promise((ok) => setTimeout(ok, 6000))
        const f = [...window.frames_].sort((a, b) => a - b)
        const t1 = performance.now(), db = await m.db.openTerrainDb(); await m.db.writeDrops(db, 'f'.repeat(64), drops); const write = performance.now() - t1; const t2 = performance.now(); await m.db.readDrops(db, 'f'.repeat(64)); const read = performance.now() - t2; db.close()
        return { most, drops: drops.length, setMs: Math.round(set), frame: Math.round(f[f.length >> 1]), slowest: Math.round(f.at(-1)), writeMs: Math.round(write), readMs: Math.round(read) }
      }, most)
      console.log(JSON.stringify(r)); res.push(r)
    }
    // What one chunk's layer grows by: the holes alone, as they are published (before sealing).
    const size = await page.evaluate(async () => {
      const s = m.terrain.terrainSession, slot = s.world.slots.find((x) => x.surveyed && x.blocks) ?? null
      if (!slot) return null
      const ground = Uint8Array.from(slot.blocks), out = {}
      for (const [name, side] of [['none', 0], ['charge', 7], ['plus', 14]]) {
        const v = Uint8Array.from(ground)
        for (let y = 0; y < side; y++) for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) v[9 + x + 32 * (9 + z + 32 * (2 + y))] = 0
        const t0 = performance.now(), text = JSON.stringify(m.layer.encodePlane(0, true, v, ground, { revision: 2, surveyed: 1_798_000_000 })), sealed = await m.share.encryptForRegion(new Uint8Array(32).fill(7), text)
        out[name] = { bytes: text.length, sealed: sealed.length, ms: Math.round(performance.now() - t0) }
      }
      return out
    })
    console.log('layer bytes', JSON.stringify(size)); res.push({ size })
    writeFileSync(`${OUT}/measure.json`, JSON.stringify(res, null, 2))
  }
  await ctx.close()
}
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('all steps shown')
