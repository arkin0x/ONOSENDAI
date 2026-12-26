/**
 * hammer-play-shots.mjs: taking a placed block (owner, 2026-12-26), shot at each moment. Opens TERRAIN with a fresh
 * throwaway key in LOCAL mode, seals you in a room whose far wall, just ahead at the cross, has a patch of placed
 * blocks three deep, and:
 *
 *   stuck-hammer    no tool in hand, the Hammer yours: a touch on the placed block wiggles it, and the line names the
 *                   Hammer;
 *   hammer-held     the Hammer chosen, held in first person;
 *   hammer-hit<ms>  a touch with the Hammer: the quick hit that far in, the block popping free and flying to you;
 *   stuck-compiler  the Compiler yours, no tool in hand: the line names the Compiler;
 *   compiler-hit<ms> the same quick hit with the Compiler.
 *
 * Each moment is held for its picture (window.__hammerAt, a dev build's: the held tool and the scene's shows read it),
 * then let go. Nothing reaches a relay: every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5241), then
 *   node scripts/hammer-play-shots.mjs [http://localhost:5241/] [out dir] [tag]     ONLY=desktop|tall|phone
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

// The Compiler a dev server or a preview grants is turned off (lib/blueprint/devGrant.ts): the Hammer is the tool here.
const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?compiler=0'
const OUT = process.argv[3] ?? 'hammer-play-shots'
const TAG = process.argv[4] ?? 'now'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'tall', w: 412, h: 915, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
  { name: 'phone', w: 390, h: 844, touch: true },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
const HITS = [110, 300, 380]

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
  const carved = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (!s) return 'no field'
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const open = (x, y, z) => x >= hx - 6 && x <= hx + 6 && y >= hy && y <= hy + 4 && z >= hz - 4 && z <= hz + 3
    // The placed patch: three wide, four high, three deep, at the cross.
    const placed = (x, y, z) => x >= hx - 1 && x <= hx + 1 && y >= hy - 1 && y <= hy + 2 && z >= hz + 4 && z <= hz + 6
    let n = 0
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768), g = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * slot.off[0] + x, Y = 32 * slot.off[1] + y, Z = 32 * slot.off[2] + z
        const i = x | (z << 5) | (y << 10)
        b[i] = open(X, Y, Z) ? 0 : placed(X, Y, Z) ? 3 : 1
        g[i] = open(X, Y, Z) || placed(X, Y, Z) ? 0 : 1
      }
      s.world.setBlocks(slot.key, b.slice(), b)
      slot.surveyed = true; slot.generated = g; slot.own = b.slice()
      n++
    }
    s.version++
    window.__room = [hx, hy, hz]
    return `${n} chunks round ${hx},${hy},${hz}`
  })
  console.log(`${size.name}: carved ${carved}`)
  if (await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  if (!size.touch) await page.mouse.move(size.w / 2, size.h / 2)

  const setInv = (how) => page.evaluate(async (how) => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    let inv = db.withHammer(t.useTerrain.getState().inventory)
    if (how.startsWith('compiler')) inv = db.withCompiler(inv, 'made')
    const tool = how.startsWith('compiler') ? db.COMPILER_ID : db.HAMMER_ID
    const empty = inv.hotbar.findIndex((id, i) => i > 0 && id === 0)
    t.useTerrain.setState({ inventory: { ...inv, slot: how.endsWith('held') ? inv.hotbar.indexOf(tool) : (empty >= 0 ? empty : 8) } })
  }, how)
  const touch = async () => { if (size.touch) await page.touchscreen.tap(size.w / 2, size.h / 2); else await page.keyboard.press('q') }
  const shot = (label) => page.screenshot({ path: `${OUT}/${TAG}-${size.w}x${size.h}-${label}.png` })
  const hold = (at) => page.evaluate((at) => { window.__hammerAt = at }, at)
  const state = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const fx = await import('/src/store/useLooseFx.ts')
    const hit = await import('/src/terrain/toolHit.ts')
    const shows = fx.useLooseFx.getState().shows
    return { message: t.useTerrain.getState().message, show: shows.at(-1) ?? null, hitAt: hit.useToolHit.getState().clock.at }
  })
  /**
   * The moment held as it happens, in the page, before a frame is drawn past it: `stuck` the wiggle's start + 110 ms;
   * `hit` the quick hit's start + 110 ms (the loose show comes at the blow, its clock held behind it until let go).
   */
  const arm = (kind) => page.evaluate(async (kind) => {
    const fx = await import('/src/store/useLooseFx.ts')
    const hit = await import('/src/terrain/toolHit.ts')
    window.__hammerAt = null
    const off = kind === 'stuck'
      ? fx.useLooseFx.subscribe((s) => { const x = s.shows.at(-1); if (x && x.kind === 'stuck') { window.__hammerAt = x.t + 110; off() } })
      : hit.useToolHit.subscribe((s) => { if (s.clock.at !== null) { window.__hammerAt = s.clock.at + 110; off() } })
  }, kind)
  const check = (ok, what) => { console.log(`${size.name}: ${ok ? 'ok' : 'FAILED'}: ${what}`); if (!ok) failed++ }

  /** The patch's face at the cross set again where a hit took it, so every hit is in reach of a placed block. */
  const refill = () => page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    const [hx, hy, hz] = window.__room
    let n = 0
    for (let x = hx - 1; x <= hx + 1; x++) for (let y = hy - 1; y <= hy + 2; y++) if (s.world.blockCs(x, y, hz + 4) === 0) { s.world.setCs(x, y, hz + 4, 3); n++ }
    s.version++
    return n
  })
  for (const tool of ['hammer', 'compiler']) {
    const name = tool === 'hammer' ? 'Hammer' : 'Compiler'
    console.log(`${size.name}: ${await refill()} cells set again`)
    // Stuck: no tool in hand.
    await setInv(`${tool}-none`)
    await sleep(2500)
    await arm('stuck')
    await touch()
    await sleep(300)
    if ((await state()).show?.kind !== 'stuck') { await touch(); await sleep(300) }
    const st = await state()
    check(st.show?.kind === 'stuck', `${tool}: the placed block wiggles, stuck`)
    check(st.message === `Use ${name} to loosen a placed block`, `${tool}: the line is "${st.message}"`)
    // The line stands MESSAGE_MS (3.2 s): shot well inside it.
    await sleep(700)
    await shot(`stuck-${tool}`)
    await hold(null)
    // The tool in hand.
    await setInv(`${tool}-held`)
    await sleep(3500)
    if (tool === 'hammer') await shot('hammer-held')
    await arm('hit')
    const before = (await state()).hitAt
    await touch()
    await sleep(800)
    if ((await state()).hitAt === before) { await touch(); await sleep(800) }
    const after = await state()
    const at = after.hitAt
    check(at !== null && at !== before, `${tool}: a quick hit begins`)
    check(after.show?.kind === 'loose', `${tool}: the block pops free and flies to you`)
    for (const ms of HITS) {
      // Before the blow, from the hit's start; after it, from the loose show's (the blow lands at 220 ms).
      await hold(ms < 220 || !after.show ? at + ms : after.show.t + ms - 220)
      await sleep(2500)
      await shot(`${tool}-hit${ms}`)
    }
    await hold(null)
    await sleep(1500)
  }
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
