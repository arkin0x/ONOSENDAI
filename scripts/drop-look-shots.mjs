/**
 * drop-look-shots.mjs - a harvested material's drop beside the same material placed (owner, 2027-01-01: "the block
 * that pops out is the small version of the material block model"; coordinator, 2027-01-02: the live material look,
 * metal, glass, glow, as the placed block at small scale). In LOCAL, a throwaway key, nothing sent anywhere (the sockets
 * are answered here).
 *
 * For each pair of the eight materials (Hullplate, Chromeblade, Darkglass, Strut, Coil, Thruster, Lens, Mossweave), in
 * an open cleared to the sky: each placed as a block 5 cells ahead, its drop floating one cell over; one above the other.
 *   <LABEL>-<size>-pair<n>-held.png     the drops held where they float (homing waits while a pickup waits for storage:
 *                                       store/quarryHoming.ts; a stand-in drop far off "landing" holds them)
 *   <LABEL>-<size>-pair<n>-held-zoom.png  the same, the middle of the screen
 *   <LABEL>-<size>-pair<n>-flight.png   let go, then the page's clock held two fifths into the first drop's flight
 *                                       (Date.now held), so they hang mid-air; the clock runs again after
 *   <LABEL>-<size>-pair<n>-flight-zoom.png
 *
 * Usage: start the dev server, then LABEL=after SIZES=412x915,1440x900 node scripts/drop-look-shots.mjs [address] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/drop-look'
const LABEL = process.env.LABEL ?? 'after'
mkdirSync(OUT, { recursive: true })
const SCREENS = {
  '412x915': { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  '1440x900': { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
}
const PAIRS = [[64, 65], [66, 67], [68, 69], [70, 71]]
const NAMES = { 64: 'Hullplate', 65: 'Chromeblade', 66: 'Darkglass', 67: 'Strut', 68: 'Coil', 69: 'Thruster', 70: 'Lens', 71: 'Mossweave' }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const name of (process.env.SIZES ?? '412x915,1440x900').split(',')) {
  const ctx = await browser.newContext(SCREENS[name])
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if ((m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) || /program not valid|Too many attributes/.test(m.text())) { bad++; console.log(`[${name}] console ${m.type()}: ${m.text().slice(0, 1500)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(9000)
  if (await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().live)) throw new Error('not LOCAL: stopping')
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  check(name, 'GO opened', entered)
  await page.waitForTimeout(3000)
  await page.evaluate(() => { new MutationObserver(() => document.querySelector('.bp-unlock__close')?.click()).observe(document.body, { childList: true, subtree: true }) })
  const base = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor, s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    const here = s.world.locate(at[0], at[1], at[2])
    if (here?.slot && !here.slot.surveyed) { await t.useTerrain.getState().survey(here.slot.key); await new Promise((r) => setTimeout(r, 1500)) }
    const l = c.look ?? [0, 0, -1]
    const ax = Math.abs(l[0]) >= Math.abs(l[2]) ? 0 : 2
    return { at, ax, sg: l[ax] >= 0 ? 1 : -1 }
  })
  console.log(`[${name}] walker ${base.at.join(',')} axis ${base.ax} sign ${base.sg}`)
  const v = page.viewportSize()
  const zoom = (path) => page.screenshot({ path, clip: { x: v.width * 0.1, y: v.height * 0.27, width: v.width * 0.8, height: v.height * 0.46 }, timeout: 90_000 })

  for (let n = 0; n < PAIRS.length; n++) {
    const pair = PAIRS[n]
    // The open, the pair placed and their drops, held.
    const made = await page.evaluate(async ({ base, pair }) => {
      const t = await import('/src/store/useTerrain.ts'), q = await import('/src/store/useQuarry.ts'), Q = await import('/src/lib/terrain/quarry.ts')
      const s = t.terrainSession
      const { at, ax, sg } = base
      const side = ax === 0 ? 2 : 0
      const cellAt = (d, o, up) => { const c = [at[0], at[1] + up, at[2]]; c[ax] += sg * d; c[side] += o; return c }
      // Each placed 5 cells ahead, its drop one cell over from it; the first material a row above the second, a cell
      // between, so no two pieces join and both fit a phone's narrow view.
      const placed = pair.map((id, j) => ({ id, c: cellAt(5, -1, j === 0 ? 1 : -1) }))
      const drops = pair.map((id, j) => ({ id, c: cellAt(5, 1, j === 0 ? 1 : -1) }))
      for (const slot of s.world.slots) {
        const gen = new Uint8Array(32768).fill(1)
        for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) if (32 * slot.off[1] + y - at[1] > -3) gen[x | (z << 5) | (y << 10)] = 0
        const blocks = gen.slice()
        for (const p of placed) { const l = s.world.locate(p.c[0], p.c[1], p.c[2]); if (l.slot === slot) blocks[l.cell] = p.id }
        s.world.setBlocks(slot.key, gen, blocks)
      }
      s.version++
      t.useTerrain.setState({})
      const o = s.world.origin, now = Date.now()
      q.useQuarry.setState({ drops: [], landing: [Q.makeDrop(o.x + BigInt(at[0]), o.y + BigInt(at[1] + 200), o.z + BigInt(at[2]), s.plane, 1, now)], version: q.useQuarry.getState().version + 1 })
      q.useQuarry.getState().addLoose(s.owner, drops.map((d) => Q.makeDrop(o.x + BigInt(d.c[0]), o.y + BigInt(d.c[1]), o.z + BigInt(d.c[2]), s.plane, d.id, now)))
      return { placed: placed.map((p) => s.world.blockCs(p.c[0], p.c[1], p.c[2])), drops: q.useQuarry.getState().drops.length }
    }, { base, pair })
    check(name, `pair ${n + 1} (${pair.map((id) => NAMES[id]).join(', ')}): placed and dropped`, made.placed.join() === pair.join() && made.drops === 2, JSON.stringify(made))
    await page.waitForTimeout(3500)
    await page.screenshot({ path: `${OUT}/${LABEL}-${name}-pair${n + 1}-held.png`, timeout: 90_000 })
    await zoom(`${OUT}/${LABEL}-${name}-pair${n + 1}-held-zoom.png`)
    // Let go, and stop the page's clock a moment into their flight: they hang mid-air for the picture.
    const flying = await page.evaluate(async () => {
      const q = await import('/src/store/useQuarry.ts'), H = await import('/src/store/quarryHoming.ts')
      q.useQuarry.setState({ landing: [], version: q.useQuarry.getState().version + 1 })
      // As soon as a frame sets them off (polled between frames), the clock is held two fifths into the first's flight.
      const real = Date.now
      const until = real() + 8000
      while (real() < until && H.flights.size < 2) await new Promise((r) => setTimeout(r, 4))
      const f = [...H.flights.values()].sort((x, y) => x.start - y.start)[0]
      const t = f ? Math.max(real(), f.start + 0.4 * (f.arrive - f.start)) : real()
      window.__realNow = real
      Date.now = () => t
      return H.flights.size
    })
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${OUT}/${LABEL}-${name}-pair${n + 1}-flight.png`, timeout: 90_000 })
    await zoom(`${OUT}/${LABEL}-${name}-pair${n + 1}-flight-zoom.png`)
    check(name, `pair ${n + 1}: caught in flight`, flying >= 1, `${flying} flying`)
    await page.evaluate(() => { Date.now = window.__realNow })
    await page.waitForTimeout(1500)
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
