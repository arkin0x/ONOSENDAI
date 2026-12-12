/**
 * compiler-smash-wall-shots.mjs: a real SMASH with the Compiler landing on
 * bright blocks at the cross, shot as the blow lands, to see the glow over
 * them (terrain/compilerGlow.ts: does the light dim bright blocks under it?).
 * Opens TERRAIN with a fresh throwaway key in LOCAL mode, seals you in a room
 * whose far wall, just ahead at the cross, is bands of bright blocks (green
 * Mossveil, pale cyan Frostshale at the cross, white Genesis shard), puts the
 * Compiler in hand, and holds F until the swing. Each moment is a hold or a
 * smash of its own: once the real hold or swing is that far in, the hammer's
 * clock is held there (window.__hammerAt, a dev build's) for the shot, then
 * let go. SCENE=cave instead hollows a ball past reach in bright blocks, so F
 * swings at nothing (#1083) with the bright blocks behind the whole swing.
 * Nothing reaches a relay: every socket is answered here and every other host
 * is blocked.
 *
 * Usage: start the dev server (npx vite --port 5241), then
 *   node scripts/compiler-smash-wall-shots.mjs [http://localhost:5241/] [out dir] [tag]
 * ONLY=desktop|phone for one size; SHOTS=charge3300,swing230,... for the moments shot; SCENE=wall|cave; STRICT=1 to composite
 * the Compiler's canvas strictly (an identity CSS filter on its box), as compiler-sparks-shots.mjs does.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5241/'
const OUT = process.argv[3] ?? 'compiler-smash-wall-shots'
const TAG = process.argv[4] ?? 'now'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'desktop', w: 1440, h: 900, touch: false },
  { name: 'phone', w: 390, h: 844, touch: true },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
/**
 * The moments shot: `charge<ms>` that far into the hold (let go after, nothing smashed), `swing<ms>` that far into the
 * real swing after a full hold (or, in the cave, F's swing at nothing).
 */
const SHOTS = (process.env.SHOTS ?? 'charge3300,swing120,swing230,swing400').split(',')
/** wall: a bright wall just ahead, in reach, so F holds and smashes it. cave: bright all round past reach, so F swings at nothing. */
const SCENE = process.env.SCENE ?? 'wall'

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(4000)
  // The room: open round your feet, its far wall (the view looks along +z) bands of bright blocks.
  const carved = await page.evaluate(async (scene) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (!s) return 'no field'
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const open = scene === 'cave'
      ? (x, y, z) => (x - hx) ** 2 + (y - hy - 1) ** 2 + (z - hz) ** 2 <= 19 * 19
      : (x, y, z) => x >= hx - 6 && x <= hx + 6 && y >= hy && y <= hy + 4 && z >= hz - 4 && z <= hz + 3
    const band = (x) => (x < hx - 1 ? 4 : x > hx + 1 ? 197 : 6)
    let n = 0
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * slot.off[0] + x, Y = 32 * slot.off[1] + y, Z = 32 * slot.off[2] + z
        b[x | (z << 5) | (y << 10)] = open(X, Y, Z) ? 0 : band(X)
      }
      s.world.setBlocks(slot.key, b.slice(), b)
      // Surveyed and yours, so the smash is a real one (store/useTerrain.ts surveyShown).
      slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice()
      n++
    }
    s.version++
    return `${n} chunks round ${hx},${hy},${hz}`
  }, SCENE)
  console.log(`${size.name}: carved ${carved}`)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const inv = db.withCharges(db.withCompiler(t.useTerrain.getState().inventory, 'made'), 3)
    t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(db.COMPILER_ID) } })
  })
  await page.waitForTimeout(9000)
  if (await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  if (process.env.STRICT === '1') await page.addStyleTag({ content: '.terrain-compiler { filter: brightness(1.001); }' })
  await page.mouse.move(size.w / 2, size.h / 2)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${OUT}/${TAG}-${SCENE}-${size.w}x${size.h}-start.png` })
  for (const shot of SHOTS) {
    const charge = shot.startsWith('charge')
    const at = Number(shot.replace(/^\D+/, ''))
    // Held at `at` ms into the hold or the real swing, in the page, on the first frame past it.
    await page.evaluate(async ([at, charge]) => {
      const h = await import('/src/terrain/smashHold.ts')
      window.__hammerAt = null
      const tick = () => {
        const st = h.useSmashHold.getState()
        const from = charge ? st.since : st.swingAt
        if (from !== null && from > (window.__wallLast ?? 0) && performance.now() >= from + at) { window.__hammerAt = from + at; window.__wallLast = from; return }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, [at, charge])
    await page.keyboard.down('f')
    const held = await page.waitForFunction(() => typeof window.__hammerAt === 'number', null, { timeout: 60000 }).then(() => true).catch(() => false)
    const hit = await page.evaluate(async () => (await import('/src/terrain/smashHold.ts')).useSmashHold.getState().target)
    // A charge shot is taken with F still down, then let go: nothing is smashed.
    if (!charge) { await page.keyboard.up('f'); await page.waitForTimeout(300) }
    await page.screenshot({ path: `${OUT}/${TAG}-${SCENE}-${size.w}x${size.h}-${shot}.png` })
    if (charge) await page.keyboard.up('f')
    console.log(`${size.name}: ${SCENE} ${shot}: ${held ? 'shot' : 'never reached'}`, hit ?? '')
    await page.evaluate(() => { window.__hammerAt = null })
    await page.waitForTimeout(4000)
  }
  await ctx.close()
}
await browser.close()
