/**
 * brawler-r10-drops-shots.mjs: the floating drops (round 10, owner 2026-12-29: "in a cave they are overwhelmingly
 * bright"; "make the little floating blocks even smaller") on foot in a surveyed chunk, the same scenes on any build,
 * so a run on the build before and one after compare:
 *   r10-drops-open-<LABEL>     drops floating ahead in the open
 *   r10-drops-cave-<LABEL>     drops in a dark room of Gridstone
 *   r10-drops-tunnel-<LABEL>   looking down a long tunnel being dug, drops all along it
 *   r10-drops-tunnel-brawler-<LABEL>  the same from the Brawler's seat, its glow on them (a build with lib/ships/shipGlow.ts)
 * LABEL (env) names the build, before or after. SHOT_SCREEN picks the screen (390x844 by default). In LOCAL with a
 * throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then LABEL=after node scripts/brawler-r10-drops-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-r10-drops'
const LABEL = process.env.LABEL ?? 'after'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => (process.env.SHOT_SCREEN ?? '390x844').split(',').includes(x.name))) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(4000)
  await page.evaluate(() => { new MutationObserver(() => document.querySelector('.bp-unlock__close')?.click()).observe(document.body, { childList: true, subtree: true }) })
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  // Each scene whole, and its middle (where the drops float) at twice the size.
  const shot = async (what) => {
    await page.screenshot({ path: `${OUT}/r10-drops-${what}-${LABEL}-${name}.png`, timeout: 90000 })
    const v = page.viewportSize()
    await page.screenshot({ path: `${OUT}/r10-drops-${what}-zoom-${LABEL}-${name}.png`, clip: { x: v.width / 4, y: v.height / 2 - v.height / 8 - 40, width: v.width / 2, height: v.height / 4 }, timeout: 90000 })
  }

  // Where you stand and the way you look (its main level axis): every scene is laid out along it.
  const base = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor, s = t.terrainSession
    await new Promise((r) => setTimeout(r, 300))
    const at = t.offsetOf(s, t.headNow())
    const here = s.world.locate(at[0], at[1], at[2])
    if (here?.slot && !here.slot.surveyed) { await t.useTerrain.getState().survey(here.slot.key); await new Promise((r) => setTimeout(r, 1500)) }
    const l = c.look ?? [0, 0, -1]
    const ax = Math.abs(l[0]) >= Math.abs(l[2]) ? 0 : 2
    // The room's ceiling and floor within the chunks held (past them is open sky, which would light it).
    let top = -Infinity, bottom = Infinity
    for (const slot of s.world.slots) { top = Math.max(top, 32 * slot.off[1] + 31); bottom = Math.min(bottom, 32 * slot.off[1]) }
    return { at, ax, sg: l[ax] >= 0 ? 1 : -1, T: Math.min(8, top - at[1] - 2), B: Math.max(-8, bottom - at[1] + 2) }
  })
  console.log(`[${name}] base ${JSON.stringify(base)}`)
  // A scene: with `open` (a test on f cells ahead, w across, u up, as source), every chunk held is made solid Gridstone
  // but where it is true (as held-light-shots.mjs seals its cave); without it the ground stays as it is. Drops at the
  // places given (8 or more cells off: nearer, they fly to you and are gathered) (their cells cleared to air), the scene before's drops gone first.
  const scene = (spec) => page.evaluate(async ({ base, spec }) => {
    const t = await import('/src/store/useTerrain.ts'), q = await import('/src/store/useQuarry.ts'), Q = await import('/src/lib/terrain/quarry.ts')
    const s = t.terrainSession
    const { at, ax, sg } = base
    const side = ax === 0 ? 2 : 0
    const cell = (f, w, u) => { const c = [at[0], at[1] + u, at[2]]; c[ax] += sg * f; c[side] += w; return c }
    if (spec.open) {
      const open = new Function('f', 'w', 'u', 'T', 'B', spec.open)
      for (const slot of s.world.slots) {
        const b = new Uint8Array(32768).fill(1)
        for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
          const g = [32 * slot.off[0] + x - at[0], 32 * slot.off[1] + y - at[1], 32 * slot.off[2] + z - at[2]]
          if (open(sg * g[ax], g[side], g[1], base.T, base.B)) b[x | (z << 5) | (y << 10)] = 0
        }
        s.world.setBlocks(slot.key, b.slice(), b)
      }
    }
    for (const [f, w, u] of spec.drops) { const c = cell(f, w, u); s.world.setCs(c[0], c[1], c[2], 0) }
    s.version++
    t.useTerrain.setState({})
    const st = q.useQuarry.getState()
    q.useQuarry.setState({ drops: [], version: st.version + 1 })
    const o = s.world.origin, now = Date.now(), kinds = [1, 3, 6, 40, 2]
    const made = spec.drops.map(([f, w, u], i) => { const c = cell(f, w, u); return Q.makeDrop(o.x + BigInt(c[0]), o.y + BigInt(c[1]), o.z + BigInt(c[2]), s.plane, kinds[i % kinds.length], now) })
    q.useQuarry.getState().addLoose(s.owner, made)
    return q.useQuarry.getState().drops.length
  }, { base, spec })
  const ahead = (from, to, step, spread) => { const out = []; let i = 0; for (let f = from; f <= to; f += step) { out.push([f, ((i * 2) % (2 * spread + 1)) - spread, ((i * 5) % 3) - 1]); i++ } return out }

  // The open: every block above your feet cleared (the sky's light on all), a floor under, drops floating ahead.
  let n = await scene({ open: 'return u > -3', drops: ahead(8, 22, 1, 3) })
  await page.waitForTimeout(7000); await dismiss()
  check(name, 'open: drops floating', n > 10, `${n}`)
  await shot('open')
  // The cave: a room of Gridstone round you, walls two thick, drops inside it ahead.
  n = await scene({ open: 'return Math.abs(f) <= 22 && Math.abs(w) <= 12 && u <= T && u >= B', drops: ahead(8, 18, 1, 3) })
  await page.waitForTimeout(8000); await dismiss()
  check(name, 'cave: drops floating', n > 5, `${n}`)
  await shot('cave')
  // The tunnel: solid Gridstone with a small room at you and a three by three tunnel dug 44 long ahead, drops all along it.
  n = await scene({ open: 'return (Math.abs(w) <= 1 && Math.abs(u) <= 1 && f >= -3 && f <= 44) || (f >= -4 && f <= 0 && Math.abs(w) <= 3 && Math.abs(u) <= 3 && u <= T)', drops: ahead(8, 42, 1, 1) })
  await page.waitForTimeout(8000); await dismiss()
  check(name, 'tunnel: drops floating', n > 20, `${n}`)
  await shot('tunnel')
  // From the Brawler's seat (a build with its glow): the same tunnel, its lights on the drops.
  const hasGlow = await page.evaluate(async () => { try { await import('/src/lib/ships/shipGlow.ts'); return true } catch { return false } })
  if (hasGlow) {
    const sat = await page.evaluate(async () => {
      const t = (await import('/src/store/useTerrain.ts')).useTerrain
      const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
      const s = (await import('/src/store/useShip.ts')).useShip
      const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
      if (i < 0) return 'not on the bar'
      ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
      await new Promise((r) => setTimeout(r, 7000))
      return `${s.getState().seated?.id ?? 'not seated'}`
    })
    check(name, 'seated in the Brawler', sat === 'brawler', sat)
    await page.waitForTimeout(3000); await dismiss()
    await shot('tunnel-brawler')
  }
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
