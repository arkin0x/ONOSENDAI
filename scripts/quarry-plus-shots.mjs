/**
 * quarry-plus-shots.mjs: Quarry Charge+ on screen (owner, 2026-12-24), at 412x915, 915x412 and 1440x900: its toast as
 * the hundredth Quarry Charge is placed, its blueprint's sheet from end to end, the hotbar and the bag with both charges,
 * one placed, and its crater beside a Quarry Charge's. With `measure`, on a slowed phone: what a blast of 3,375 cells
 * costs beside one of 343, and its drops as they are drawn against one drop a block.
 *
 * Nothing reaches a relay: every request but localhost's is refused, every socket is answered here, LOCAL is set before load.
 *
 * With `close`: the page closed at moments round a blast and while its blocks are picked up, and all of them counted when it
 * opens again; then the crater walked until nothing floats. With `glow`: both charges
 * close by, at rest, burning and in the hand, with the bloom as it is and at BLOOM=1 (drawn in software it comes out about
 * three times as strong as on a real screen). With `icon`: the hotbar's picture (src/assets/quarry-charge-plus.png) from the model, from a few sides to choose from.
 *
 * With `centre`: the box centred on the charge, seen in section: ground on one side of a straight face, the charge set in
 * the face, then the hole it leaves with the charge's own cell marked by a Glowcore (1440x900 and 915x412).
 *
 * Usage: start the dev server, then node scripts/quarry-plus-shots.mjs [http://localhost:5297/] [out dir] [measure | icon | close | glow | charge | tabs | centre]
 * `charge`: one placed, the page closed and opened again, where the charge is, and every block
 * standing, floating or carried (KIND=charge for the original). `tabs`: the same with a second tab open that takes some of its
 * blocks first, all its drops picked up at once.
 * TOAST=1: only the toast, three times as it comes up. ONLY=412,1440 in the environment for some of the sizes. Exit 1 if a step did not happen.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5297/', OUT = process.argv[3] ?? '/tmp/quarry-plus-shots', MEASURE = process.argv[4] === 'measure'
mkdirSync(OUT, { recursive: true })
const CLOSE = process.argv[4] === 'close', GLOW = process.argv[4] === 'glow', CHARGE = process.argv[4] === 'charge', TABS = process.argv[4] === 'tabs', CENTRE = process.argv[4] === 'centre'
const SIZES = CENTRE ? [[1440, 900, false], [915, 412, true]] : MEASURE || CLOSE || GLOW || CHARGE || TABS ? [[412, 915, true]] : [[412, 915, true], [915, 412, true], [1440, 900, false]].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(s[0])))
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

if (process.argv[4] === 'icon') {
  const base = URL.replace(/\/$/, ''), page = await (await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 })).newPage()
  page.on('pageerror', (e) => console.log('page error', e.message))
  await page.route(`${base}/__icon?*`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><script type="module">import R from "/@react-refresh"; R.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t; window.__vite_plugin_react_preamble_installed__ = true</script><script type="module" src="/scripts/swarm-pod-icon.entry.tsx"></script></body></html>' }))
  for (const [model, dir, k] of [['quarry-charge-plus', '0.35,0.4,1', 0.95], ['quarry-charge-plus', '0.6,0.55,1', 0.95], ['quarry-charge', '0.35,0.4,1', 0.8]]) {
    await page.goto(`${base}/__icon?model=${model}&dir=${dir}&k=${k}&size=160`)
    await page.waitForFunction(() => typeof window.__icon === 'string' || window.__err, null, { timeout: 120_000 })
    const url = await page.evaluate(() => { if (window.__err) throw new Error(window.__err); return window.__icon })
    writeFileSync(`${OUT}/${model}_${dir.replaceAll(',', '_')}.png`, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  }
  await browser.close()
  process.exit(0)
}

for (const [w, h, touch] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: GLOW ? 2 : 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  if (process.env.BLOOM) await ctx.route(/worldBloom\.tsx/, async (r) => { const res = await r.fetch(), was = await res.text(), now = was.replace(/intensity:\s*2\.6/, `intensity: ${process.env.BLOOM}`); if (now === was) problems.push('the bloom was not found'); await r.fulfill({ response: res, body: now }) })
  await ctx.routeWebSocket((u) => !/localhost|127\.0\.0\.1/.test(u.toString()), (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: local'])) }) })
  const sk = new Uint8Array(32).fill(7), pk = getPublicKey(sk) // one identity, so every size stands on the same ground
  let page = null
  const start = async () => {
  page = await ctx.newPage()
  page.on('pageerror', (e) => { console.log(`${w} page error: ${e.message}`); problems.push(`${w}: ${e.message}`) })
  await page.addInitScript(([pk, ns]) => { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) }, [pk, nip19.nsecEncode(sk)])
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 180_000 })
  await page.waitForFunction(() => !!window.__store, null, { timeout: 180_000 })
  await page.waitForTimeout(9000)
  /** Run in the page with the app's own modules: `m.name` by the paths below. */
  await page.evaluate(async () => {
    const at = {
      terrain: '/src/store/useTerrain.ts', quarry: '/src/store/useQuarry.ts', q: '/src/lib/terrain/quarry.ts', db: '/src/lib/terrain/terrainDb.ts', blocks: '/src/lib/terrain/blocks.ts', layer: '/src/lib/terrain/blockLayer.ts',
      look: '/src/lib/walkLook.ts', cyber: '/src/store/useCyberspace.ts', mining: '/src/store/miningStats.ts', bag: '/src/terrain/bagOpen.ts', walk: '/src/store/useWalk.ts', pad: '/src/store/padMode.ts', nc: '/src/newcomer/useNewcomer.ts', bp: '/src/store/useBlueprints.ts', unlock: '/src/store/blueprintUnlock.ts', share: '/src/lib/shardCrypto.ts',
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
    const s = m.terrain.terrainSession, C = m.cyber.useCyberspace
    window.base = m.terrain.offsetOf(s, m.terrain.headNow()).map((v) => Math.floor(v / 32) * 32)
    window.cell = (x, y, z) => [window.base[0] + x, window.base[1] + y, window.base[2] + z]
    window.go = (x, y, z) => { const o = m.terrain.terrainSession.world.origin, c = window.cell(x, y, z), at = { x: o.x + BigInt(c[0]), y: o.y + BigInt(c[1]), z: o.z + BigInt(c[2]) }; C.setState({ cursor: at, position: { ...C.getState().position, ...at } }) }
  })
  }
  const shot = (n) => page.screenshot({ timeout: 150_000, path: `${OUT}/${w}x${h}-${n}.png` })
  const need = (ok, what) => { if (!ok) problems.push(`${w}: ${what}`) }
  await start()
  if (!MEASURE && !CLOSE && !GLOW && !CHARGE && !TABS && !CENTRE) {
    // 1. The toast, as the hundredth is placed.
    await page.evaluate((pk) => { for (let i = 0; i < 100; i++) m.mining.noteMining({ type: 'charge' }, pk) }, pk)
    const came = await page.waitForFunction((pk) => m.bp.useBlueprints.getState().cards.some((c) => c.rowKey === `${pk}/game:quarry-charge-plus`), pk, { timeout: 60_000 }).then(() => true, () => false)
    need(came, 'the blueprint did not come at 100')
    await page.waitForTimeout(1200)
    if (process.env.TOAST) {
      for (const ms of [0, 3000, 6000]) {
        await page.waitForTimeout(ms)
        console.log(`${w} toast`, JSON.stringify(await page.evaluate(() => { const e = document.querySelector('.bp-unlock'), p = e?.querySelector('.bp-unlock__plate'), r = e?.getBoundingClientRect(); return { line: !!document.querySelector('.bpunlock-line'), box: r && [r.left, r.top, r.width, r.height].map(Math.round), opacity: p && getComputedStyle(p).opacity, waiting: m.unlock.useBlueprintUnlock.getState().queue.length } })))
        await shot(`1-toast-${ms}`)
      }
      await page.close(); continue
    }
    await shot('1-toast')
    // 2. The sheet, end to end.
    await page.evaluate(() => { m.unlock.useBlueprintUnlock.setState({ queue: [] }); m.terrain.useTerrain.setState({ sheet: true }) }); await page.waitForTimeout(500)
    await page.evaluate(() => m.bag.useBagOpen.setState({ tab: 'blueprints', blueprintsList: 'held' })); await page.waitForTimeout(900)
    const row = page.locator('.bp-row', { hasText: 'Quarry Charge+' }).first()
    if (await row.locator('[id$=toggle]').count()) { await row.locator('[id$=toggle]').click(); await page.waitForTimeout(700) }
    await shot('2-blueprints')
    await row.locator('button', { hasText: 'EXAMINE' }).click()
    await page.waitForSelector('.bp-ex'); await page.waitForTimeout(2500)
    // The whole sheet in strips that fit together, then as its arrow steps through it.
    const wrap = page.locator('.bp-ex__wrap')
    for (let i = 0; i < 24; i++) {
      const at = await page.evaluate((i) => { const e = document.querySelector('.bp-ex__wrap'); e.style.scrollBehavior = 'auto'; e.scrollLeft = i * e.clientWidth; return [Math.round(e.scrollLeft), e.clientWidth, e.scrollWidth] }, i)
      await page.waitForTimeout(500)
      await wrap.screenshot({ path: `${OUT}/${w}x${h}-strip-${String(i).padStart(2, '0')}.png`, timeout: 150_000 })
      console.log('strip', i, at.join(' '))
      if (at[0] + at[1] >= at[2] - 1) break
    }
    await page.evaluate(() => { document.querySelector('.bp-ex__wrap').scrollLeft = 0 }); await page.waitForTimeout(800)
    for (let i = 0; i < 18; i++) {
      await shot(`3-sheet-${String(i).padStart(2, '0')}`)
      const next = page.locator('.bp-ex__next button')
      if (await next.count()) { const was = await page.evaluate(() => document.querySelector('.bp-ex__wrap').scrollLeft); await next.first().click(); await page.waitForTimeout(1800); if (await page.evaluate((l) => document.querySelector('.bp-ex__wrap').scrollLeft > l + 2, was)) continue; break }
      const more = await page.evaluate(() => { const e = document.querySelector('.bp-ex__wrap'), l = e.scrollLeft, t = e.scrollTop; e.scrollBy({ left: e.clientWidth * 0.9, top: e.scrollWidth > e.clientWidth + 4 ? 0 : e.clientHeight * 0.9, behavior: 'instant' }); return e.scrollLeft !== l || e.scrollTop !== t })
      if (!more) break
      await page.waitForTimeout(700)
    }
    await page.keyboard.press('Escape'); await page.waitForTimeout(400)
  }
  // 3. A level floor to stand on: the first layer with nothing but ground for thirteen under it, all over it cleared.
  const top = await page.evaluate(async () => {
    const T = m.terrain.useTerrain, wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
    // Of every chunk loaded round you, the one with the fullest fourteen layers; deeper is looked at too.
    const look = () => {
      const s = m.terrain.terrainSession
      let best = null
      for (const sl of s.world.slots) {
        if (!sl.blocks) continue
        const at = sl.off.map((v) => 32 * v), full = []
        for (let y = 0; y < 32; y++) { let n = 0; for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (s.world.blockCs(at[0] + x, at[1] + y, at[2] + z) !== m.blocks.EMPTY) n++; full[y] = n / 1024 }
        for (let y = 19; y >= 13; y--) { const worst = Math.min(...full.slice(y - 13, y + 1)); if (!best || worst > best.worst + 0.02) best = { at, y, worst } }
      }
      return best
    }
    let best = look()
    // Thin ground here: some other places, always the same ones, until one is full.
    for (let i = 1; i <= 16 && (!best || best.worst < 0.97); i++) {
      window.base = m.terrain.offsetOf(m.terrain.terrainSession, m.terrain.headNow()).map((v, k) => Math.floor(v / 32) * 32 + (k === 0 ? 320 : 0))
      window.go(16, 16, 16)
      await wait(3500)
      const next = look()
      if (next) best = next
    }
    window.base = best.at
    window.go(16, best.y + 3, 3)
    await wait(2500)
    // What stands over it goes too, a chunk up.
    for (const up of [0, 32]) { const slot = m.terrain.terrainSession.world.slotAtCs(...window.cell(1, 1 + up, 1)); if (slot && !slot.surveyed) { await T.getState().survey(slot.key); for (let i = 0; i < 40 && !(slot.surveyed && slot.blocks); i++) await wait(250) } }
    const cells = []
    for (let y = best.y + 1; y < 50; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) cells.push(window.cell(x, y, z))
    T.getState().blast(cells)
    m.walk.useWalk.getState().setGravity(false)
    window.go(16, best.y + 3, 3)
    T.getState().gainCharges(7); T.getState().gainChargesPlus(7)
    console.log(JSON.stringify(best))
    window.best = best
    return best.y
  })
  console.log(w, 'floor', JSON.stringify(await page.evaluate(() => window.best)))
  const choose = (id) => page.evaluate((id) => { const T = m.terrain.useTerrain, bar = T.getState().inventory.hotbar; T.getState().selectSlot(id === null ? bar.lastIndexOf(0) : bar.indexOf(m.db[id])) }, id)
  const face = (x, y, z) => page.evaluate((d) => m.look.faceWalkToward({ x: d[0], y: d[1], z: d[2] }), [x, y, z])
  const quiet = () => page.evaluate(() => { m.terrain.useTerrain.setState({ sheet: false }); m.unlock.useBlueprintUnlock.setState({ queue: [] }); m.terrain.useTerrain.setState({ message: null }) })
  await page.waitForTimeout(2500)
  /** A compile's prize of each kind, side by side on the floor. */
  const toys = (x1, x2, z) => page.evaluate(([top, pk, x1, x2, z]) => {
    const o = m.terrain.terrainSession.world.origin, plane = m.terrain.terrainSession.plane
    const toy = (x, tool, name) => { const c = window.cell(x, top + 1, z); return { rowKey: `${pk}/shot/${tool}`, owner: pk, prize: { type: 'tool', tool, count: 7 }, name, maker: 'game', lookup: tool, at: { x: String(o.x + BigInt(c[0])), y: String(o.y + BigInt(c[1])), z: String(o.z + BigInt(c[2])), plane }, made: Date.now() } }
    m.bp.useBlueprints.setState({ toys: [toy(x1, 'quarry-charge-plus', 'Quarry Charge+'), toy(x2, 'quarry-charge', 'The Quarry Charge')] })
  }, [top, pk, x1, x2, z])
  /** One of each burning, held `ms` into the fuse (no fuse runs, so neither goes off); null: gone. */
  const burning = (x1, x2, z, ms) => page.evaluate(([top, x1, x2, z, ms]) => {
    clearInterval(window.hold)
    const Q = m.quarry.useQuarry, s = m.terrain.terrainSession, o = s.world.origin
    if (ms === null) { Q.setState({ charges: [] }); return }
    const one = (id, x, kind) => { const c = window.cell(x, top + 1, z), at = { x: o.x + BigInt(c[0]), y: o.y + BigInt(c[1]), z: o.z + BigInt(c[2]) }; return { id, kind, key: `shot${id}`, owner: s.owner, plane: s.plane, ...at, armedWall: Date.now(), from: at, armedAt: performance.now() - ms } }
    const list = [one(90001, x1, 'plus'), one(90002, x2, 'charge')]
    Q.setState({ owner: s.owner, charges: list })
    // Its moment held: the same objects, their start moved on with the clock.
    window.hold = setInterval(() => { for (const c of list) c.armedAt = performance.now() - ms }, 8)
  }, [top, x1, x2, z, ms])
  if (CENTRE) {
    // The next chunk along: solid ground in bands behind a straight face at z = 16, air in front of it. Kept in memory alone.
    const AT = [16, 15, 16]
    const ready = await page.evaluate(async ([AT]) => {
      const T = m.terrain.useTerrain, s = m.terrain.terrainSession, wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
      window.base = [window.base[0] + 32, window.base[1], window.base[2]]
      window.go(16, AT[1], 2)
      await wait(3000)
      for (const up of [0, 32]) { const slot = s.world.slotAtCs(...window.cell(1, 1 + up, 1)); if (slot && !slot.surveyed) { await T.getState().survey(slot.key); for (let i = 0; i < 40 && !(slot.surveyed && slot.blocks); i++) await wait(250) } }
      const above = []
      for (let y = 32; y < 50; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) above.push(window.cell(x, y, z))
      T.getState().blast(above)
      while ([...s.pending.values()].flat().some((p) => p.state)) await wait(50)
      s.db = null
      const band = (y) => (y % 9 < 3 ? 1 : y % 9 < 6 ? 2 : 3)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const c = window.cell(x, y, z), { slot, cell } = s.world.locate(...c), id = z >= 16 && y <= 29 && String([x, y, z]) !== String(AT) ? band(y) : m.blocks.EMPTY
        s.world.setCs(...c, id); if (slot?.own) slot.own[cell] = id
      }
      T.getState().blast([window.cell(0, 31, 0)])
      await wait(1500)
      m.walk.useWalk.getState().setGravity(false)
      window.go(16, AT[1], 2)
      return s.world.blockCs(...window.cell(16, 15, 20)) !== m.blocks.EMPTY
    }, [AT])
    need(ready, 'the ground was not set')
    const bare = async (on) => { await page.evaluate((on) => { document.getElementById('bare')?.remove(); if (on) { const s = document.createElement('style'); s.id = 'bare'; s.textContent = 'body * { visibility: hidden !important } canvas { visibility: visible !important }'; document.head.append(s) } }, on); await page.waitForTimeout(500) }
    const look = async (n) => { await face(0, 0, 1); await choose(null); await bare(true); await page.waitForTimeout(3000); await quiet(); await page.waitForTimeout(400); await shot(n); await bare(false) }
    // Set in the face, burning: held in the middle of its fuse.
    await page.evaluate(([AT]) => {
      const Q = m.quarry.useQuarry
      Q.getState().arm(window.cell(...AT), undefined, 'plus')
      const c = Q.getState().charges.at(-1)
      window.hold = setInterval(() => { c.armedAt = performance.now() - 4000 }, 8)
    }, [AT])
    await look('centre-1-set-in-the-face')
    const dug = await page.evaluate(async ([AT]) => {
      clearInterval(window.hold)
      const Q = m.quarry.useQuarry, s = m.terrain.terrainSession, T = m.terrain.useTerrain
      await Q.getState().detonate(Q.getState().charges.at(-1).id)
      Q.setState({ drops: [], version: Q.getState().version + 1 })
      // Where the charge was: a Glowcore in its own cell, alone in the hole.
      const c = window.cell(...AT), { slot, cell } = s.world.locate(...c)
      s.world.setCs(...c, 42); if (slot?.own) slot.own[cell] = 42
      T.getState().blast([window.cell(0, 31, 0)])
      const gone = (dx, dy, dz) => s.world.blockCs(c[0] + dx, c[1] + dy, c[2] + dz) === m.blocks.EMPTY
      // Seven gone on each side of it on every axis (the face is its own layer), and the eighth still there.
      return { x: [gone(-7, 0, 1), gone(7, 0, 1), !gone(-8, 0, 1), !gone(8, 0, 1)], y: [gone(0, -7, 1), gone(0, 7, 1), !gone(0, -8, 1), !gone(0, 8, 1)], z: [gone(0, 0, 7), !gone(0, 0, 8)] }
    }, [AT])
    console.log(w, 'centred', JSON.stringify(dug))
    need(Object.values(dug).flat().every(Boolean), `not centred: ${JSON.stringify(dug)}`)
    await page.waitForTimeout(1500)
    await look('centre-2-the-hole')
  } else if (GLOW) {
    await quiet(); await choose('QUARRY_PLUS_ID'); await face(0, 0.25, 1); await page.waitForTimeout(3000); await quiet(); await shot('hand-plus')
    await choose('QUARRY_ID'); await page.waitForTimeout(1500); await shot('hand-charge')
    await choose(null); await page.evaluate((top) => window.go(15, top + 1, 8), top); await toys(15, 16, 10); await face(0.2, -0.25, 1); await page.waitForTimeout(3500); await quiet(); await shot('rest')
    await page.evaluate(() => m.bp.useBlueprints.setState({ toys: [] }))
    // Between two beeps, on a beep, and near the end.
    for (const ms of [600, 1060, 9300]) { await burning(15, 16, 10, ms); await page.waitForTimeout(1500); await shot(`armed-${ms}`) }
    await burning(0, 0, 0, null)
  } else if (CHARGE || TABS) {
    // A real one placed from the bag, the page closed at some moment and opened again: it is in the bag, burning or gone off,
    // one of these and once. KIND=charge for the original. Each time over ground of its own.
    const kind = process.env.KIND === 'charge' ? 'charge' : 'plus', slot = kind === 'plus' ? 'QUARRY_PLUS_ID' : 'QUARRY_ID'
    const where = await page.evaluate(() => { const o = m.terrain.terrainSession.world.origin; return window.base.map((v, i) => String([o.x, o.y, o.z][i] + BigInt(v))) })
    const again = async () => { await page.close(); await start(); await page.evaluate(([b, top]) => { window.base = m.terrain.offsetOf(m.terrain.terrainSession, { x: BigInt(b[0]), y: BigInt(b[1]), z: BigInt(b[2]) }); m.walk.useWalk.getState().setGravity(false); window.go(16, top + 14, 16) }, [where, top]) }
    const settle = () => page.evaluate(async () => { const s = m.terrain.terrainSession; while ([...s.pending.values()].flat().some((p) => p.state)) await new Promise((ok) => setTimeout(ok, 20)) })
    const look = (at) => page.evaluate(async ([at, id, kind]) => {
      const s = m.terrain.terrainSession, Q = m.quarry.useQuarry.getState(), box = m.q.blastCells(window.cell(...at), { side: kind === 'plus' ? 15 : 7 })
      const kept = s.db ? m.q.tidyKeptCharges(await m.db.readCharges(s.db, s.owner), Date.now()).length : null
      const inv = m.terrain.useTerrain.getState().inventory
      const stands = new Set(box.filter((c) => s.world.blockCs(...c) !== m.blocks.EMPTY).map(String)).size, floats = [...Q.drops, ...Q.landing].reduce((n, d) => n + m.q.dropBlocks(d), 0), carried = Object.values(inv.counts).reduce((a, b) => a + b, 0)
      return { bag: m.db.chargesOf(inv, m.db[id]), burning: Q.charges.length, kept, stands, floats, carried, all: stands + floats + carried }
    }, [at, slot, kind])
    for (const [x, z] of TABS ? [[8, 8], [24, 8], [8, 24], [24, 24]] : []) {
      const name = `${kind} at ${x},${z}, two tabs`, at = [x, top + 1, z]
      await page.evaluate(([x, top, z]) => window.go(x, top + 4, z - 4), [x, top, z]); await choose(slot); await page.waitForTimeout(1500); await settle()
      const one = page
      await start(); const two = page; page = one
      await two.evaluate(([b, top, x, z]) => { window.base = m.terrain.offsetOf(m.terrain.terrainSession, { x: BigInt(b[0]), y: BigInt(b[1]), z: BigInt(b[2]) }); m.walk.useWalk.getState().setGravity(false); window.go(x, top + 4, z - 4) }, [where, top, x, z]); await two.waitForTimeout(3000)
      const before = await look(at)
      // Picked up the moment they float, while the blast is on its way into storage.
      const placed = await one.evaluate((at) => {
        const Q = m.quarry.useQuarry, had = new Set(Q.getState().drops)
        window.took = null
        const un = Q.subscribe((q) => {
          const made = q.drops.filter((d) => !had.has(d))
          if (q.charges.length || !made.length) return
          un()
          queueMicrotask(() => { window.took = { drops: made.length, several: made.filter((d) => m.q.dropBlocks(d) > 1).length, blocks: made.reduce((n, d) => n + m.q.dropBlocks(d), 0), waiting: [...m.terrain.terrainSession.pending.values()].flat().filter((p) => p.state).length }; Q.getState().collectDrops(made) })
        })
        return m.terrain.useTerrain.getState().place({ cell: window.cell(at[0], at[1] - 1, at[2]), normal: [0, 1, 0] })
      }, at)
      if (!placed) { need(false, `${name}: not placed`); await two.close(); continue }
      const left = await one.evaluate(() => m.q.FUSE_MS - (performance.now() - m.quarry.useQuarry.getState().charges[0].armedAt))
      await two.waitForTimeout(Math.max(0, left - 2500))
      // The second tab keeps storage busy past the fuse's end, its own blocks next in line.
      const mined = await two.evaluate(([at, side]) => {
        const s = m.terrain.terrainSession, tx = s.db.transaction(['ops', 'layers', 'meta'], 'readwrite'), st = tx.objectStore('meta'), end = performance.now() + 6000
        const more = () => { if (performance.now() < end) st.get('nothing').onsuccess = more }
        more()
        const box = m.q.blastCells(window.cell(...at), { side }).filter((c) => s.world.blockCs(...c) !== m.blocks.EMPTY)
        let n = 0
        for (let i = 0; i < box.length && n < 40; i += side === 15 ? 7 : 3) if (m.terrain.useTerrain.getState().mine({ cell: box[i], normal: [0, 1, 0], distance: 1 })) n++
        return n
      }, [at, kind === 'plus' ? 15 : 7])
      await one.waitForFunction(() => window.took, null, { timeout: 60_000 }).catch(() => need(false, `${name}: no drops`))
      await one.waitForTimeout(14_000); await settle()
      const took = await one.evaluate(() => window.took), after = await look(at)
      page = two; const other = await look(at); await two.close()
      page = one; await again()
      const opened = await look(at), first = page
      await start(); await page.waitForTimeout(3000)
      await page.evaluate(([b, top]) => { window.base = m.terrain.offsetOf(m.terrain.terrainSession, { x: BigInt(b[0]), y: BigInt(b[1]), z: BigInt(b[2]) }); window.go(16, top + 14, 16) }, [where, top]); await page.waitForTimeout(3000)
      const last = await look(at)
      await page.close(); page = first
      console.log(name, JSON.stringify({ mined, took, before, after, other, opened, last }))
      need(mined > 0 && took?.waiting > 0, `${name}: the two did not meet`)
      for (const [when, now] of Object.entries({ opened, last })) { need(now.all === before.all, `${name}, ${when}: ${now.all} blocks of ${before.all}`); need(now.bag === before.bag - 1 && !now.burning && !now.kept, `${name}, ${when}: ${now.bag} charges of ${before.bag}, ${now.burning} burning, ${now.kept} kept`) }
    }
    // `gone`: that long after it left the ground, which is when its blast begins. Else: that long after it was placed.
    for (const [x, z, gone, ms] of TABS ? [] : [[8, 8, false, 0], [24, 8, false, 4000], [8, 24, true, 0], [24, 24, true, 1500]]) {
      const name = `${kind}, closed ${ms} ms after it ${gone ? 'went off' : 'was placed'}`, at = [x, top + 1, z]
      await page.evaluate(([x, top, z]) => window.go(x, top + 4, z - 4), [x, top, z]); await choose(slot); await page.waitForTimeout(1500); await settle()
      const before = await look(at)
      const placed = await page.evaluate(([at, gone, ms]) => new Promise((ok) => {
        const T = m.terrain.useTerrain.getState(), Q = m.quarry.useQuarry, did = T.place({ cell: window.cell(at[0], at[1] - 1, at[2]), normal: [0, 1, 0] })
        const end = () => (ms ? setTimeout(() => ok(did), ms) : ok(did))
        if (!did || !gone) { end(); return }
        const un = Q.subscribe((q) => { if (!q.charges.length) { un(); end() } })
      }), [at, gone, ms])
      if (!placed) { need(false, `${name}: not placed: ${await page.evaluate(() => m.terrain.useTerrain.getState().message)}`); continue }
      await again()
      const opened = await look(at)
      await page.waitForFunction(() => !m.quarry.useQuarry.getState().charges.length, null, { timeout: 60_000 }).catch(() => need(false, `${name}: still burning`))
      await page.waitForTimeout(2000); await settle()
      const after = await look(at)
      await again(); await page.waitForTimeout(14_000); await settle()
      const last = await look(at)
      const went = after.stands < before.stands, used = before.bag - last.bag
      console.log(name, JSON.stringify({ before, opened, after, last, wentOff: went, used }))
      need(used === (went ? 1 : 0), `${name}: ${used} used, ${went ? 'gone off' : 'not gone off'}`)
      need(last.stands === after.stands, `${name}: went off again`)
      for (const [when, now] of Object.entries({ opened, after, last })) need(now.all === before.all, `${name}, ${when}: ${now.all} blocks of ${before.all}`)
    }
  } else if (CLOSE) {
    // Every block counted: standing in the box, floating, or carried.
    const AT = [12, top - 6, 16], where = await page.evaluate(() => { const o = m.terrain.terrainSession.world.origin; return [o.x + BigInt(window.base[0]), o.y + BigInt(window.base[1]), o.z + BigInt(window.base[2])].map(String) })
    const count = () => page.evaluate((at) => {
      const s = m.terrain.terrainSession, box = m.q.blastCells(window.cell(...at), { side: 15 })
      const stands = new Set(box.filter((c) => s.world.blockCs(...c) !== m.blocks.EMPTY).map(String)).size, floats = m.quarry.useQuarry.getState().drops.reduce((n, d) => n + m.q.dropBlocks(d), 0)
      const bag = Object.values(m.terrain.useTerrain.getState().inventory.counts).reduce((a, b) => a + b, 0)
      return { stands, floats, bag, all: stands + floats + bag, drops: m.quarry.useQuarry.getState().drops.length }
    }, AT)
    const settle = () => page.evaluate(async () => { const s = m.terrain.terrainSession; while ([...s.pending.values()].flat().some((p) => p.state)) await new Promise((ok) => setTimeout(ok, 20)) })
    const again = async () => { await page.close(); await start(); await page.evaluate(([b, top]) => { window.base = m.terrain.offsetOf(m.terrain.terrainSession, { x: BigInt(b[0]), y: BigInt(b[1]), z: BigInt(b[2]) }); m.walk.useWalk.getState().setGravity(false); window.go(16, top + 3, -3) }, [where, top]); await page.waitForTimeout(4000) }
    await settle()
    const first = await count()
    console.log('before', JSON.stringify(first))
    // Closed `ms` after the blast, later each time, until one is stored (ms null: the store waited for); then, while it floats,
    // closed at rest and after picking up a part.
    const step = async (what, ms, act) => {
      await page.evaluate(act, [AT, ms]); if (ms === null) await settle(); else if (ms) await page.waitForTimeout(ms)
      await again()
      const now = await count(), name = `${what}, closed ${ms === null ? 'once stored' : `after ${ms} ms`}`
      console.log(name, JSON.stringify(now)); need(now.all === first.all, `${name}: ${now.all} blocks of ${first.all}`)
      return now
    }
    for (const ms of [0, 30, 300, 800, 1500, 2500, 4000, null]) {
      const now = await step('a blast', ms, ([at]) => { m.quarry.blastAt(m.terrain.terrainSession, window.cell(...at), { side: 15 }, m.terrain.headNow()) })
      if (now.floats) break
    }
    need((await count()).floats > 0, 'no blast was stored')
    await step('floating', 0, () => {})
    for (const ms of [0, 0, 5, 30, 200, 1000, null]) await step('40 picked up', ms, () => { const Q = m.quarry.useQuarry; Q.getState().collectDrops(Q.getState().drops.slice(0, 40)) })
    // Walked: across the crater and back, a layer at a time, until nothing floats.
    console.log('to walk', JSON.stringify(await count()))
    for (const y of [top + 1, top - 4, top - 9, top - 13]) for (const z of [9, 13, 17, 21]) for (const x of [5, 10, 15, 20]) { await page.evaluate((c) => window.go(...c), [x, y, z]); await page.waitForTimeout(350) }
    await page.waitForTimeout(4000)
    const walked = await count()
    console.log('walked', JSON.stringify(walked)); need(walked.floats === 0, `${walked.floats} blocks still float after the walk`); need(walked.all === first.all, `walked: ${walked.all} blocks of ${first.all}`)
    await again()
    const last = await count()
    console.log('opened again', JSON.stringify(last)); need(last.all === first.all && last.floats === 0, 'the walk was not kept')
  } else if (!MEASURE) {
    /** The scene alone, without the buttons over it. */
    const bare = async (on) => { await page.evaluate((on) => { document.getElementById('bare')?.remove(); if (on) { const s = document.createElement('style'); s.id = 'bare'; s.textContent = 'body * { visibility: hidden !important } canvas { visibility: visible !important }'; document.head.append(s) } }, on); await page.waitForTimeout(500) }
    // The hand with each kind, looking a little up so no ghost stands in the way.
    await face(0, 0.25, 1); await choose('QUARRY_PLUS_ID'); await quiet(); await page.waitForTimeout(3000); await quiet(); await page.waitForTimeout(400)
    await shot('4-hotbar-and-hand')
    await bare(true); await shot('4-in-the-hand'); await bare(false)
    await choose('QUARRY_ID'); await page.waitForTimeout(1500); await shot('4-hand-of-a-quarry-charge')
    await choose('QUARRY_PLUS_ID')
    await page.evaluate(() => { m.terrain.useTerrain.setState({ sheet: true }); m.bag.useBagOpen.setState({ tab: 'resources' }) }); await page.waitForTimeout(1200)
    await shot('5-bag')
    await page.evaluate(() => m.terrain.useTerrain.setState({ sheet: false })); await choose(null); await page.waitForTimeout(500)
    // At rest: a compile's prize of each, side by side on the floor.
    await toys(15, 17, 9); await page.evaluate((top) => window.go(16, top + 1, 6), top)
    await face(0, -0.3, 1); await page.waitForTimeout(3500); await quiet(); await page.waitForTimeout(400)
    await shot('6-at-rest')
    await page.evaluate(() => m.bp.useBlueprints.setState({ toys: [] }))
    for (const ms of [600, 9300]) { await burning(15, 17, 9, ms); await page.waitForTimeout(1500); await shot(`7-burning-${ms}`) }
    await burning(0, 0, 0, null)
    // 4. One of each placed ahead, and their fuses run.
    const placed = await page.evaluate((top) => {
      const Q = m.quarry.useQuarry
      return { ok: [Q.getState().arm(window.cell(15, top + 1, 9), undefined, 'plus'), Q.getState().arm(window.cell(17, top + 1, 9), undefined, 'charge')], kinds: Q.getState().charges.map((c) => c.kind) }
    }, top)
    console.log(w, 'placed', JSON.stringify(placed)); need(placed.kinds.length === 2, 'the charges were not placed')
    await page.waitForFunction(() => m.quarry.useQuarry.getState().charges.length === 0, null, { timeout: 60_000 }).catch(() => problems.push(`${w}: they never went off`))
    await shot('8-just-after')
    const left = await page.evaluate(() => ({ drops: m.quarry.useQuarry.getState().drops.length, blocks: m.quarry.useQuarry.getState().drops.reduce((n, d) => n + m.q.dropBlocks(d), 0) }))
    console.log(w, 'after', JSON.stringify(left))
    // 5. The two craters side by side: the next chunk's floor the same way, one of each set off apart, seen from above.
    const above = async (n) => { await page.evaluate(([top, tall]) => window.go(16, top + (tall ? 28 : 22), tall ? 13 : 14), [top, h > w]); await face(0, -1, 0.06); await choose(null); await bare(true); await page.waitForTimeout(3000); await quiet(); await page.waitForTimeout(400); await shot(n); await bare(false) }
    const aside = async (n) => { await page.evaluate(([top, tall]) => window.go(tall ? 27 : 16, top + 12, tall ? 16 : -3), [top, h > w]); await face(h > w ? -1 : 0, -0.75, h > w ? 0 : 1); await choose(null); await bare(true); await page.waitForTimeout(2500); await quiet(); await page.waitForTimeout(300); await shot(n); await bare(false) }
    await page.evaluate(async (top) => {
      const T = m.terrain.useTerrain, s = m.terrain.terrainSession, wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
      window.base = [window.base[0] + 32, window.base[1], window.base[2]]
      window.go(16, top + 16, 16)
      await wait(3000)
      for (const up of [0, 32]) { const slot = s.world.slotAtCs(...window.cell(1, 1 + up, 1)); if (slot && !slot.surveyed) { await T.getState().survey(slot.key); for (let i = 0; i < 40 && !(slot.surveyed && slot.blocks); i++) await wait(250) } }
      const cells = []
      for (let y = top + 1; y < 50; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) cells.push(window.cell(x, y, z))
      T.getState().blast(cells)
      // Solid ground in bands, so a crater shows how deep it is: natural chunks are full of hollows. Kept in memory alone.
      while ([...s.pending.values()].flat().some((p) => p.state)) await wait(50)
      s.db = null
      const band = (y) => (top - y < 4 ? 1 : top - y < 8 ? 2 : top - y < 11 ? 3 : 1)
      for (let y = Math.max(0, top - 17); y <= top + 1; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        if (y > top && (x || z)) continue
        const c = window.cell(x, y, z), { slot, cell } = s.world.locate(...c)
        s.world.setCs(...c, band(y)); if (slot?.own) slot.own[cell] = band(y)
      }
      T.getState().blast([window.cell(0, top + 1, 0)])
      await wait(1500)
    }, top)
    await above('9-before'); await aside('9-before-from-the-side')
    const dug = await page.evaluate(async ([top, tall]) => {
      const Q = m.quarry.useQuarry, out = []
      for (const [a, kind] of [[9, 'plus'], [25, 'charge']]) {
        const n = m.q.dropBlocks, before = Q.getState().drops.length
        Q.getState().arm(tall ? window.cell(16, top + 1, a) : window.cell(a, top + 1, 16), undefined, kind)
        const c = Q.getState().charges.at(-1); await Q.getState().detonate(c.id)
        const made = Q.getState().drops.slice(before); out.push([kind, made.length, made.reduce((k, d) => k + n(d), 0)])
      }
      return out
    }, [top, h > w])
    console.log(w, 'craters', JSON.stringify(dug))
    await above('10-after-with-drops')
    await page.evaluate(() => { const Q = m.quarry.useQuarry; Q.setState({ drops: [], version: Q.getState().version + 1 }) }); await page.waitForTimeout(1500)
    await above('11-after')
    await aside('11-after-from-the-side')
  } else {
    await page.evaluate((top) => window.go(16, top + 3, -3), top)
    await face(0, -0.25, 1); await choose(null); await page.waitForTimeout(1500)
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
          T.getState().carry(1, 4000)
          await new Promise((ok) => setTimeout(ok, 1500))
          if (!T.getState().inventory.hotbar.includes(1)) T.getState().assignSlot(1, 8)
          T.getState().selectSlot(T.getState().inventory.hotbar.indexOf(1))
          const cells = m.q.blastCells(window.cell(...at), { side: 15 }).sort((a, b) => a[1] - b[1])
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
        Q.getState().arm(window.cell(...at), undefined, kind)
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
    await cdp.send('Performance.enable')
    const spent = async () => { const { metrics } = await cdp.send('Performance.getMetrics'), of = (n) => metrics.find((x) => x.name === n).value; return [of('ScriptDuration'), of('TaskDuration')] }
    for (const most of ['none', 'merged', 'one a block']) {
      if (most === 'none') { await page.evaluate(() => { const Q = m.quarry.useQuarry; Q.setState({ drops: [], version: Q.getState().version + 1 }) }); await page.waitForTimeout(1500) }
      const before = await spent()
      const r = await page.evaluate(async (most) => {
        const Q = m.quarry.useQuarry, s = m.terrain.terrainSession, taken = m.q.blastCells(window.cell(12, best.y - 6, 16), { side: 15 }).map((at, i) => ({ at, carry: 1 + ((at[0] + at[1]) % 3 + 3) % 3, i }))
        const { drops } = most === 'none' ? { drops: [] } : m.q.blastDrops(taken, s.world.origin, s.plane, Date.now(), most === 'merged' ? undefined : 1e9)
        const t0 = performance.now()
        Q.setState({ drops, version: Q.getState().version + 1 })
        const set = performance.now() - t0
        await new Promise((ok) => setTimeout(ok, 1500)); window.frames_.length = 0
        await new Promise((ok) => setTimeout(ok, 6000))
        const f = [...window.frames_].sort((a, b) => a - b)
        const t1 = performance.now(), db = await m.db.openTerrainDb(); await m.db.writeDrops(db, 'f'.repeat(64), drops); const write = performance.now() - t1; const t2 = performance.now(); await m.db.readDrops(db, 'f'.repeat(64)); const read = performance.now() - t2; db.close()
        return { most, frames: f.length, drops: drops.length, setMs: Math.round(set), frame: Math.round(f[f.length >> 1]), slowest: Math.round(f.at(-1)), writeMs: Math.round(write), readMs: Math.round(read) }
      }, most)
      const after = await spent()
      r.scriptMs = Math.round((after[0] - before[0]) * 1000); r.taskMs = Math.round((after[1] - before[1]) * 1000)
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
