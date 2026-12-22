// Throwaway, never to be merged: v2 against this branch on one machine, in turn. The largest smash with Salvage III and a
// Swarm Pod barrage, on a phone's screen, at full speed and slowed four times. The blocks are put in storage first and read
// back by the app itself, the same in both. LOCAL, a throwaway key, every socket answered here, no other host.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { getPublicKey, nip19 } from 'nostr-tools'
const OUT = process.argv[3] ?? 'shots', ROUNDS = Number(process.env.ROUNDS ?? 3)
mkdirSync(OUT, { recursive: true })
const KINDS = (process.env.KINDS ?? 'v2,head').split(','), CPUS = (process.env.CPUS ?? '1,4').split(',').map(Number), ACTS = (process.env.ACTS ?? 'smash,barrage').split(',')
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const sk = new Uint8Array(32).fill(9), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
const all = [], errors = []
const files = (d, at = '') => readdirSync(join(d, at)).flatMap((n) => statSync(join(d, at, n)).isDirectory() ? files(d, join(at, n)) : [join(at, n)])
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
// Two copies of the app, each with a dev server of its own, so no file changes under a running one.
const PORT = { v2: 5711, head: 5712 }, servers = []
for (const kind of ['v2', 'head']) {
  const dir = `/tmp/perf-${kind}`
  mkdirSync(join(dir, 'node_modules'), { recursive: true })
  for (const n of readdirSync('.')) if (!['node_modules', '.git', 'shots', 'dist'].includes(n)) cpSync(n, join(dir, n), { recursive: true })
  for (const n of readdirSync('node_modules')) if (n !== '.vite') symlinkSync(resolve('node_modules', n), join(dir, 'node_modules', n))
  for (const f of files(`scripts/perf/${kind}`)) cpSync(`scripts/perf/${kind}/${f}`, join(dir, f))
  const p = spawn('node_modules/.bin/vite', ['--port', String(PORT[kind]), '--strictPort', '--host', '127.0.0.1'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] })
  servers.push(p)
}
process.on('exit', () => { for (const p of servers) p.kill() })
await new Promise((r) => setTimeout(r, 12_000))
// A dev server finds its modules on a first visit and loads the page again: done before anything is measured.
for (const kind of ['v2', 'head']) {
  const ctx = await browser.newContext(), page = await ctx.newPage()
  await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
  for (let i = 0; i < 6; i++) {
    await page.goto(`http://127.0.0.1:${PORT[kind]}/`, { waitUntil: 'load', timeout: 240_000 }).catch(() => {})
    await page.waitForTimeout(8000)
    const ok = await page.evaluate(async () => { for (const m of ['store/useTutorial.ts', 'newcomer/useNewcomer.ts', 'store/padMode.ts', 'hooks/useMenuOpen.ts', 'store/useTerrain.ts', 'store/useQuarry.ts', 'store/useSwarm.ts', 'lib/blueprint/smashRun.ts', 'lib/terrain/terrainDb.ts', 'lib/terrain/layer.ts', 'terrain/terrainInput.ts']) await import(`/src/${m}`); (await import('/src/store/padMode.ts')).enterTerrainMode(); await new Promise((r) => setTimeout(r, 15_000)); return true }).catch((e) => { console.log('warming', String(e.message).slice(0, 90)); return false })
    if (ok) break
  }
  await ctx.close()
}
for (let round = 0; round < ROUNDS; round++) for (const kind of (round + Number(process.env.FIRST ?? 0)) % 2 ? KINDS.toReversed() : KINDS) for (const CPU of CPUS) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await ctx.route((u) => !LOCAL.test(u.toString()) && !/^(data|blob):/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (LOCAL.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.setDefaultTimeout(240_000)
  page.on('pageerror', (e) => { errors.push(`${kind} ${e.message}`); console.log(kind, 'page error', e.message) })
  await page.addInitScript(([pk, ns]) => {
    // Nothing is rasterised (there is no graphics chip here): a frame is the page's own work, all of it.
    for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'blitFramebuffer', 'clear']) if (P[n]) P[n] = function () {}
    // When blocks were last written to the device, whichever way: the same clock for both versions.
    window.__wrote = []
    const open = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (names, mode, ...more) { const tx = open.call(this, names, mode, ...more), l = [names].flat(); if (mode === 'readwrite' && (l.includes('ops') || l.includes('layers'))) tx.addEventListener('complete', () => window.__wrote.push(performance.now())); return tx }
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  }, [pk, ns])
  await page.goto(`http://127.0.0.1:${PORT[kind]}/`, { waitUntil: 'load' })
  await page.waitForTimeout(9000)
  const enter = async () => { for (let i = 0; ; i++) try { return await enterOnce() } catch (e) { if (i > 3) throw e; await page.waitForTimeout(9000) } }
  const enterOnce = () => page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    const pad = await import('/src/store/padMode.ts')
    const went = pad.enterTerrainMode()
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
    return [went, pad.currentPadMode()]
  })
  const ready = async (n = 0) => { for (let i = 0; i < 60; i++) { if (await page.evaluate(async (n) => { const s = (await import('/src/store/useTerrain.ts')).terrainSession; return !!s && s.kept === 'ready' && s.world.slots.length > 0 && (!n || s.world.slots.filter((x) => x.blocks && x.own).length >= n) }, n)) return; await page.waitForTimeout(1000); if (i % 4 === 3 && !await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)) { const w = await enter(); if (i % 12 === 3) console.log(kind, 'entering again', JSON.stringify(w)) } } await page.screenshot({ path: `${OUT}/not-ready.png` }).catch(() => {}); console.log(kind, 'state', JSON.stringify(await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).terrainSession; return s && { kept: s.kept, slots: s.world.slots.length, blocks: s.world.slots.filter((x) => x.blocks).length, own: s.world.slots.filter((x) => x.own).length, building: s.building.size } }))); throw new Error(`${kind} not ready`) }
  await enter(); await ready()
  /** Your own blocks in storage, `what` a build or a floor, and TERRAIN opened again on them. */
  const seed = async (what) => {
    const n = await page.evaluate(async (what) => {
      const t = await import('/src/store/useTerrain.ts'), db0 = await import('/src/lib/terrain/terrainDb.ts'), { encodeLayer } = await import('/src/lib/terrain/layer.ts')
      const s = t.terrainSession, [hx, hy, hz] = t.offsetOf(s, t.headNow()), own = new Map()
      const { generate } = await import('/src/lib/terrain/generate.ts')
      for (const slot of s.world.slots) if (slot.base) { const r = slot.generated ? slot.revision ?? 2 : 5; own.set(slot.key, { b: new Uint8Array(32768), g: slot.generated?.slice() ?? generate(slot.base, null, r).blocks, r }) }
      const set = (x, y, z, id) => { const at = s.world.locate(x, y, z), o = at.slot && own.get(at.slot.key); if (o) o.b[at.cell] = id }
      if (what === 'build') for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) set(hx - 8 + x, hy - 3 + y, hz + 9 + z, [1, 9, 3, 5][(x + 2 * y + 3 * z) % 4])
      else for (let x = -30; x <= 30; x++) for (let y = -14; y <= 14; y++) for (let z = 14; z <= 30; z++) set(hx + x, hy + y, hz + z, [1, 9, 3, 5][(x + 2 * y + 3 * z + 900) % 4])
      const owner = s.owner
      const T = t.useTerrain.getState
      T().gainCompiler()
      for (const tier of [1, 2, 3]) { T().gainSalvage(tier, `probe-${tier}`); T().fitSalvage('compiler') }
      await T().exit()
      await new Promise((r) => setTimeout(r, 1500))
      const db = await db0.openTerrainDb()
      for (const [key, o] of own) await db0.writeSurveyed(db, owner, key, Date.now(), { revision: o.r, surveyed: Math.floor(Date.now() / 1000) })
      const tx = db.transaction(['layers', 'ops'], 'readwrite')
      tx.objectStore('ops').clear()
      for (const [key, o] of own) tx.objectStore('layers').put({ rowKey: `${owner}|${key}`, owner, chunk: key, layer: encodeLayer(o.g, o.b, 0, o.r), t: Date.now() })
      await new Promise((r) => { tx.oncomplete = r })
      db.close()
      return own.size
    }, what)
    console.log(kind, what, 'seeded chunks', n)
    // A fresh page, as after a reload: what is stored is all it knows.
    await page.goto(`http://127.0.0.1:${PORT[kind]}/`, { waitUntil: 'load' }); await page.waitForTimeout(9000)
    await enter(); await ready(Math.min(n, 27)); await page.waitForTimeout(6000)
  }
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Performance.enable')
  const script = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value * 1000
  /** What happens on the page while `act` (a name) goes on, for `ms`. */
  const watch = async (act, ms) => {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
    const js0 = await script()
    if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start') }
    const got = await page.evaluate(async ([act, ms]) => {
      const t = await import('/src/store/useTerrain.ts'), { strike } = await import('/src/lib/blueprint/smashRun.ts'), { useQuarry } = await import('/src/store/useQuarry.ts'), sw = await import('/src/store/useSwarm.ts')
      const { terrainCursor } = await import('/src/lib/terrain/terrainCursor.ts')
      const s = t.terrainSession, [hx, hy, hz] = t.offsetOf(s, t.headNow())
      const count = () => { let n = 0; for (const slot of s.world.slots) if (slot.own) for (const v of slot.own) if (v) n++; return n }
      useQuarry.setState({ drops: [] })
      const before = count(), seen0 = window.__wrote.length
      const blocks = () => useQuarry.getState().drops.reduce((n, d) => n + (d.n ?? 1), 0)
      const long = [], frames = [], seen = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration) })
      seen.observe({ entryTypes: ['longtask'] })
      let last = performance.now(), on = true, floated = null, stored = null, launched = 0
      const t0 = last, waits = () => [...s.pending.values()].reduce((n, l) => n + l.length, 0)
      const tick = (now) => { frames.push(now - last); last = now; if (floated === null && blocks() > 0) floated = Math.round(performance.now() - t0); launched = Math.max(launched, sw.useSwarm.getState().launched); if (on) requestAnimationFrame(tick) }
      await new Promise((r) => requestAnimationFrame((n) => { last = n; r() }))
      requestAnimationFrame(tick)
      let call = 0
      if (act === 'smash') { const a = performance.now(); void strike([hx, hy + 5, hz + 9], false); call = performance.now() - a }
      else { const from = performance.now(); Object.defineProperty(terrainCursor, 'look', { configurable: true, set() {}, get() { const a = Math.sin((performance.now() - from) / 1700) * 0.7, b = Math.sin((performance.now() - from) / 2900) * 0.3; return [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)] } }); const T = t.useTerrain.getState; T().selectSlot(T().inventory.hotbar.indexOf(1002)); await new Promise((r) => setTimeout(r, 500)); sw.holdLaunch()
        await new Promise((r) => setTimeout(r, 300))
        window.__said = { phase: sw.useSwarm.getState().phase, slot: T().inventory.slot, bar: T().inventory.hotbar, pod: T().inventory.pod, missiles: T().inventory.missiles, hand: t.podInHand(), look: terrainCursor?.look, eye: terrainCursor?.eye, hit: terrainCursor?.hit, at: [hx, hy, hz], wall: s.world.blockCs(hx, hy, hz + 14), here: s.world.blockCs(hx, hy, hz) } }
      await new Promise((r) => setTimeout(r, act === 'smash' ? ms : ms - 3000))
      if (act !== 'smash') { sw.releaseLaunch(); await new Promise((r) => setTimeout(r, 3000)) }
      on = false; seen.disconnect()
      const w = window.__wrote.slice(seen0).map((x) => Math.round(x - t0)); stored = w[w.length - 1] ?? null
      // The first is the frame the strike itself holds up.
      const f = [...frames].sort((a, b) => a - b)
      return { cleared: before - count(), floats: blocks(), launched, call: Math.round(call), floated, first: w[0] ?? null, stored, writes: w.length, left: waits(), frames: f.length, middle: Math.round(f[f.length >> 1]), p95: Math.round(f[Math.floor(f.length * 0.95)]), longest: Math.round(f[f.length - 1]), over50: f.filter((x) => x > 50).length, tasks: long.length, longestTask: Math.round(Math.max(0, ...long)), blocked: Math.round(long.reduce((a, b) => a + b, 0)) }
    }, [act, ms])
    got.script = Math.round(await script() - js0)
    if (process.env.PROFILE) {
      const { profile: p } = await cdp.send('Profiler.stop'), self = new Map(), by = new Map(p.nodes.map((n) => [n.id, n])), up = new Map(), all = new Map()
      for (const n of p.nodes) for (const c of n.children ?? []) up.set(c, n.id)
      const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`
      p.samples.forEach((id, i) => { const ms = p.timeDeltas[i] / 1000, n = by.get(id); self.set(name(n), (self.get(name(n)) ?? 0) + ms); const seen = new Set(); for (let x = id; x !== undefined; x = up.get(x)) { const k = name(by.get(x)); if (!seen.has(k)) { seen.add(k); all.set(k, (all.get(k) ?? 0) + ms) } } })
      const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${Math.round(v)} ${k}`).join('\n  ')
      console.log(`${kind} ${act} ${CPU}x self\n  ${top(self, 28)}\n total\n  ${top(new Map([...all].filter(([k]) => /chunkStore|useTerrain|terrainDb|useSwarm|useQuarry|terrainShare|layer\.ts/.test(k))), 40)}`)
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    return got
  }
  for (const act of ACTS) {
    await seed(act === 'smash' ? 'build' : 'floor')
    if (act === 'barrage') await page.evaluate(async () => { const T = (await import('/src/store/useTerrain.ts')).useTerrain.getState; T().gainPod(); T().gainMissiles(400); if (!T().inventory.hotbar.includes(1002)) T().assignSlot(1002, 4) })
    const row = { act, kind, CPU, round, ...(await watch(act, act === 'smash' ? 12_000 : 16_000)) }
    if (act === 'barrage' && !row.launched) { console.log(kind, 'no launch', JSON.stringify(await page.evaluate(() => window.__said))); await page.screenshot({ path: `${OUT}/no-launch.png` }) }
    all.push(row); console.log(JSON.stringify(row))
  }
  await ctx.close()
}
await browser.close()
const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1]
const lines = []
for (const act of ['smash', 'barrage']) for (const CPU of [1, 4]) for (const kind of ['v2', 'head']) {
  const r = all.filter((x) => x.act === act && x.CPU === CPU && x.kind === kind)
  if (!r.length) continue
  lines.push(`${act} at ${CPU}x ${kind}: ` + ['cleared', 'floats', 'launched', 'call', 'floated', 'first', 'stored', 'writes', 'left', 'middle', 'p95', 'longest', 'over50', 'longestTask', 'blocked', 'script'].map((k) => `${k} ${mid(r.map((x) => x[k]))} (${r.map((x) => x[k]).join(' ')})`).join(', '))
}
console.log(lines.join('\n'))
for (const p of servers) p.kill()
writeFileSync(`${OUT}/perf.json`, JSON.stringify(all, null, 1)); writeFileSync(`${OUT}/perf.txt`, lines.join('\n') + '\n')
process.exit(errors.length ? 1 : 0)
