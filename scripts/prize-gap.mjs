/**
 * prize-gap.mjs: how long after the write that clears a smashed build's blocks the write of its prize lands, in a real
 * browser, with the processor slowed as a phone's is (4x, 6x). Each recipe is built in open air and struck with the
 * Compiler; every IndexedDB write is timed where it completes.
 *
 *   node scripts/prize-gap.mjs [http://localhost:5311/] [out dir]     RATES=1,4,6 TIMES=5 QUERY=?ship=1
 * Exits 0 whatever it measures: gap.json and the lines printed are the answer. No event reaches a relay.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/prize-gap'
mkdirSync(OUT, { recursive: true })
const RATES = (process.env.RATES ?? '1,4,6').split(',').map(Number), TIMES = Number(process.env.TIMES ?? 5), QUERY = process.env.QUERY ?? ''
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = []
let sent = 0

for (const rate of RATES) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(240_000); page.setDefaultNavigationTimeout(240_000)
  page.on('pageerror', (e) => console.log(`[${rate}x] page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => {
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
    // Every write, timed where it is asked for and where it is done.
    const log = (window.__writes = [])
    const real = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (stores, mode, ...rest) {
      const tx = real.call(this, stores, mode, ...rest)
      if (mode === 'readwrite') {
        const row = { db: this.name, stores: [].concat(stores), asked: performance.now(), done: null }
        log.push(row)
        tx.addEventListener('complete', () => { row.done = performance.now() })
      }
      return tx
    }
  }, [pk, ns])
  await page.goto(`${URL}${QUERY}`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  const ready = await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
    const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const key = chunkKey(chunkOf(c.cursor.x, c.cursor.y, c.cursor.z, c.plane ?? 0))
    if (!t.terrainSession.world.slotByKey(key)?.surveyed) await t.useTerrain.getState().survey(key)
    t.useTerrain.getState().gainCompiler()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  await page.waitForTimeout(4000)
  if (!ready) { console.log(`[${rate}x] TERRAIN did not open`); await ctx.close(); continue }
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })

  const names = await page.evaluate(async () => {
    const out = ['Quarry Charge']
    const { MATERIAL_RECIPES } = await import('/src/lib/materials/materialRecipes.ts')
    const n = (r) => r.recipe.cells.filter((c) => c > 0).length
    out.push(`material:${[...MATERIAL_RECIPES].sort((a, b) => n(b) - n(a))[0].cardId}`)
    try { const { BLUEPRINT_SHIPS } = await import('/src/lib/ships/shipDef.ts'); for (const k of BLUEPRINT_SHIPS) out.push(`ship:${k.id}`) } catch { /* no ships in this build */ }
    return out
  })
  for (const name of names) for (let i = 0; i < TIMES; i++) {
    const r = await page.evaluate(async (name) => {
      const t = await import('/src/store/useTerrain.ts'), { strike } = await import('/src/lib/blueprint/smashRun.ts'), { cellIndex } = await import('/src/lib/blueprint/format.ts')
      const { useBlueprints } = await import('/src/store/useBlueprints.ts')
      let a
      if (name === 'Quarry Charge') a = (await import('/src/lib/blueprint/recipes.ts')).QUARRY_CHARGE_RECIPE
      else if (name.startsWith('material:')) a = (await import('/src/lib/materials/materialRecipes.ts')).MATERIAL_RECIPES.find((m) => m.cardId === name.slice(9)).recipe
      else a = (await import('/src/lib/ships/shipDef.ts')).BLUEPRINT_SHIPS.find((k) => k.id === name.slice(5)).recipe
      const s = t.terrainSession, T = t.useTerrain.getState, O = [8, 10, 8]
      const room = []
      for (let x = -2; x <= a.size[0] + 1; x++) for (let y = -2; y <= a.size[1] + 1; y++) for (let z = -2; z <= a.size[2] + 1; z++) room.push([O[0] + x, O[1] + y, O[2] + z])
      const refused = T().clear(room)
      let first = null, blocks = 0
      for (let x = 0; x < a.size[0]; x++) for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) {
        const id = a.cells[cellIndex(a.size, x, y, z)]
        if (!id) continue
        s.world.setCs(O[0] + x, O[1] + y, O[2] + z, id)
        const at = s.world.locate(O[0] + x, O[1] + y, O[2] + z)
        if (at.slot?.own) at.slot.own[at.cell] = id
        first ??= [O[0] + x, O[1] + y, O[2] + z]; blocks++
      }
      await new Promise((r) => setTimeout(r, 1500))
      const had = useBlueprints.getState().toys.length
      window.__writes.length = 0
      const t0 = performance.now()
      const done = strike(first, false)
      const sync = performance.now() - t0
      await done
      await new Promise((r) => setTimeout(r, 500))
      const w = window.__writes.map((x) => ({ ...x, asked: x.asked - t0, done: x.done === null ? null : x.done - t0 }))
      const ground = w.filter((x) => /terrain/.test(x.db) && x.stores.some((n) => n === 'ops' || n === 'layers'))[0]
      const prize = w.filter((x) => /blueprints/.test(x.db) && x.stores.includes('toys'))
      const toys = useBlueprints.getState().toys
      const won = toys.length - had
      for (const toy of toys) useBlueprints.getState().toyGiven?.(toy.rowKey)
      return { name, blocks, refused, sync, won, message: T().message, ground, prize, prizeWrites: prize.length, all: w.map((x) => `${x.db.replace('onosendai:', '')}/${x.stores.join('+')} ${x.asked.toFixed(0)}..${x.done === null ? '?' : x.done.toFixed(0)}`) }
    }, name)
    const gapDone = r.ground && r.prize[0] && r.ground.done !== null && r.prize[0].done !== null ? r.prize[0].done - r.ground.done : null
    const gapAsked = r.ground && r.prize[0] ? r.prize[0].asked - r.ground.asked : null
    results.push({ rate, name, blocks: r.blocks, won: r.won, prizeWrites: r.prizeWrites, blocksAsked: r.ground?.asked ?? null, blocksDone: r.ground?.done ?? null, prizeAsked: r.prize[0]?.asked ?? null, prizeDone: r.prize[0]?.done ?? null, gapAsked, gapDone, refused: r.refused, message: r.message })
    console.log(`[${rate}x] ${name} (${r.blocks} blocks) run ${i + 1}: won ${r.won}, prize writes ${r.prizeWrites}; blocks asked ${r.ground?.asked?.toFixed(1)} done ${r.ground?.done?.toFixed(1)}; prize asked ${r.prize[0]?.asked?.toFixed(1)} done ${r.prize[0]?.done?.toFixed(1)}; gap asked to asked ${gapAsked?.toFixed(1)} ms, done to done ${gapDone?.toFixed(1)} ms${r.refused ? `; clear refused: ${r.refused}` : ''}${r.won ? '' : `; said: ${r.message}; writes: ${r.all.join(' | ')}`}`)
  }
  await ctx.close()
}
await browser.close()
const by = {}
for (const r of results) if (r.gapDone !== null && r.won) (by[`${r.rate}x ${r.name}`] ??= []).push(r)
for (const [k, rs] of Object.entries(by)) {
  const g = rs.map((r) => r.gapDone).sort((a, b) => a - b), until = rs.map((r) => r.prizeDone).sort((a, b) => a - b)
  console.log(`${k}: ${rs.length} runs; blocks' write to prize's write, median ${g[Math.floor(g.length / 2)].toFixed(1)} ms, longest ${g[g.length - 1].toFixed(1)} ms; impact to prize on the device, longest ${until[until.length - 1].toFixed(1)} ms`)
}
console.log(`events answered at the socket (none reached a relay): ${sent}`)
writeFileSync(`${OUT}/gap.json`, JSON.stringify(results, null, 1))
process.exit(0)
