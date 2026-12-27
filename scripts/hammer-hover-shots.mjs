/**
 * hammer-hover-shots.mjs: the Hammer falling out of a block above you (coordinator, 2026-12-26), shot at each moment.
 * Opens TERRAIN with a fresh throwaway key in LOCAL mode, seals you in an open room, and drops the Hammer (as the
 * third take would) out of two cells ahead of you and above your eye:
 *
 *   hover   two up and three ahead, nothing under it: it sinks part of the way and hovers there, since going lower
 *           would bring it toward your face;
 *   land    one up, one aside and three ahead, a block under it: it sinks all the way and lies on that block.
 *
 * Shots at 120, 420 and 1300 ms (the clock held for each, window.__hammerAt, a dev build's), then let go: it is pulled
 * to you like any loose item and is yours. Checks: how it came to rest, that it only ever goes farther from your eye,
 * that it arrives, and that no part of it ever comes nearer the camera than its near cut (window.__hammerNear: the
 * least gap in the world from the eye to a ball round the whole model, against the camera's near plane).
 * Nothing reaches a relay: every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5241), then
 *   node scripts/hammer-hover-shots.mjs [http://localhost:5241/] [out dir] [tag]     ONLY=desktop|phone
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?compiler=0'
const OUT = process.argv[3] ?? 'hammer-hover-shots'
const TAG = process.argv[4] ?? 'now'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
  { name: 'tall', w: 412, h: 915, touch: true },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
const MOMENTS = [120, 420, 1300]
// Offsets from your head's cell: the cell it falls out of, and whether a block is under it.
const CASES = [
  // At eye height two ahead, the floor under it: it pops out and falls onto the block below.
  { name: 'fall', cell: [0, 0, 2], under: false },
  { name: 'hover', cell: [0, 2, 3], under: false },
  { name: 'land', cell: [1, 1, 3], under: true },
]

let failed = 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: local test'])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(4000)
  if (await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  if (!size.touch) await page.mouse.move(size.w / 2, size.h / 2)
  const check = (ok, what) => { console.log(`${size.name}: ${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
  const shot = (label) => page.screenshot({ path: `${OUT}/${TAG}-${size.w}x${size.h}-${label}.png` })
  const hold = (at) => page.evaluate((at) => { window.__hammerAt = at }, at)

  for (const c of CASES) {
    // The room, open from your head's row up four and round you, the field's own ground elsewhere; a block under the cell if asked.
    const room = await page.evaluate(async (c) => {
      const t = await import('/src/store/useTerrain.ts')
      const db = await import('/src/lib/terrain/terrainDb.ts')
      const s = t.terrainSession
      if (!s) return null
      const [hx, hy, hz] = t.offsetOf(s, t.headNow())
      const cell = [hx + c.cell[0], hy + c.cell[1], hz + c.cell[2]]
      const open = (x, y, z) => x >= hx - 6 && x <= hx + 6 && y >= hy && y <= hy + 4 && z >= hz - 4 && z <= hz + 6
      const under = (x, y, z) => c.under && x === cell[0] && y === cell[1] - 1 && z === cell[2]
      for (const slot of s.world.slots) {
        const b = new Uint8Array(32768), g = new Uint8Array(32768)
        for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
          const X = 32 * slot.off[0] + x, Y = 32 * slot.off[1] + y, Z = 32 * slot.off[2] + z
          const i = x | (z << 5) | (y << 10)
          b[i] = open(X, Y, Z) && !under(X, Y, Z) ? 0 : 1
          g[i] = b[i]
        }
        s.world.setBlocks(slot.key, b.slice(), b)
        slot.surveyed = true; slot.generated = g; slot.own = b.slice()
      }
      s.version++
      // No Hammer yet (a fresh key has none; after the last case, taken back off the bar).
      const inv = t.useTerrain.getState().inventory
      const { hammer: _gone, ...rest } = inv
      t.useTerrain.setState({ inventory: { ...rest, hotbar: inv.hotbar.map((id) => (id === db.HAMMER_ID ? 0 : id)) } })
      return { head: [hx, hy, hz], cell }
    }, c)
    if (!room) { check(false, `${c.name}: a field to stand in`); continue }
    await sleep(2500)
    // It falls out, its clock held at each moment for the picture.
    const t0 = await page.evaluate(async (cell) => {
      const t = await import('/src/store/useTerrain.ts')
      const h = await import('/src/store/hammerFind.ts')
      const now = performance.now()
      window.__hammerAt = now
      window.__hammerNear = undefined
      h.dropHammer(t.terrainSession, [cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5], now)
      return now
    }, room.cell)
    const far = [], gaps = []
    for (const ms of MOMENTS) {
      await hold(t0 + ms)
      await sleep(1800)
      const m = await page.evaluate(() => ({ far: window.__hammerFar, near: window.__hammerNear, rest: window.__hammerRest }))
      far.push(m.far); gaps.push(m.near)
      await shot(`${c.name}-${ms}ms`)
    }
    const rest = await page.evaluate(() => window.__hammerRest)
    console.log(`${size.name}: ${c.name}: out of ${JSON.stringify(room.cell)} (head ${JSON.stringify(room.head)}); came to rest ${JSON.stringify(rest)}`)
    console.log(`${size.name}: ${c.name}: distance from the eye at ${MOMENTS.join(', ')} ms, in cells: ${far.map((x) => x?.toFixed(3)).join(', ')}`)
    check(far.every((x, i) => typeof x === 'number' && (i === 0 || x >= far[i - 1] - 1e-3)), `${c.name}: it only goes farther from your eye`)
    if (c.name === 'hover') check(rest?.sink && !rest.ground && rest.rest < -0.2 && rest.rest > -0.68, `${c.name}: it sinks part of the way and hovers`)
    else if (c.name === 'fall') check(rest && !rest.sink && rest.ground && rest.rest > -0.5, `${c.name}: it pops out and lies on the block below, its face on it`)
    else check(rest?.sink && rest.ground && rest.rest > -0.5, `${c.name}: it sinks all the way and lies on the block below, its face on it`)
    // Pulled to you, as any loose item within reach: its clock held through the flight (FLY_MS 420; drawn until 90% of
    // it), so every moment of it is drawn and measured, then let go.
    const fly = t0 + 1600
    await hold(fly)
    await sleep(1500)
    for (const ms of [100, 250, 370]) {
      await hold(fly + ms)
      await sleep(1500)
      const g = await page.evaluate(() => window.__hammerNear)
      gaps.push(g)
      if (ms === 250) await shot(`${c.name}-pulled`)
    }
    await hold(null)
    await sleep(2500)
    const got = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      const db = await import('/src/lib/terrain/terrainDb.ts')
      const h = await import('/src/store/hammerFind.ts')
      const inv = t.useTerrain.getState().inventory
      return { found: inv.hammer === 'found', onBar: inv.hotbar.includes(db.HAMMER_ID), lying: !!h.useHammerDrop.getState().drop, near: window.__hammerNear }
    })
    check(got.found && got.onBar && !got.lying, `${c.name}: it is pulled to you and is yours (${JSON.stringify({ found: got.found, onBar: got.onBar, lying: got.lying })})`)
    const n = got.near
    console.log(`${size.name}: ${c.name}: nearest any part came to the camera, in the world: ${n?.least?.toFixed(4)}, the near cut ${n?.near}; at ${MOMENTS.join(', ')} ms and 100, 250, 370 ms into its flight to you: ${gaps.map((g) => g?.gap?.toFixed(4)).join(', ')}`)
    check(!!n && n.least > n.near, `${c.name}: never inside the camera's near cut, falling, resting or flying to you (${n?.least?.toFixed(4)} > ${n?.near})`)
  }
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
