/**
 * genesis-gold-shots.mjs: the Genesis shard, a white glowing block with strips of the hyperspace blocks' polished gold
 * that show the black sun on its Z+ side (owner, 2026-12-16: "a white glowing block with reflective strips of gold; the
 * black sun should be seen in the reflection on the strips on the Z+ side"). Opens TERRAIN, lays a flat Gridstone floor
 * open to the sky, and behind you (toward -Z, away from the sun) a Genesis shard at eye height with a Glowcore beside it
 * for comparison and a few more Genesis shards round them. Turns to face -Z (lib/walkLook.ts faceWalkToward), so the
 * Genesis shard's Z+ face is seen straight on, the sun behind you in its strips, then turns a little for an angle, at a
 * phone's size and a desktop's. Offline: every socket is answered here and every other host is blocked, so nothing
 * reaches a relay.
 *
 * Usage: start the dev server (npx vite --port 5419 --strictPort), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/genesis-gold-shots.mjs [http://localhost:5419/] [out dir]
 * Env: EYE_Y (the row's height over the floor's top layer, default 1), NEAR (blocks from your head to the row, default 3),
 * WORLD_NEAR (the same for the turned shot, default 5), GLOW=0 (GLOW off, to see the strips with no bloom over them),
 * ONLY=phone|desktop, HELD=1 (instead, a Genesis shard in hand with the placed one in view: held-<size>.png, after
 * another slot and back, held-away-<size>.png between).
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5419/'
const OUT = process.argv[3] ?? 'genesis-gold-shots'
const EYE_Y = Number(process.env.EYE_Y ?? 1)
const NEAR = Number(process.env.NEAR ?? 3)
const GLOW_OFF = process.env.GLOW === '0'
const WORLD_NEAR = Number(process.env.WORLD_NEAR ?? 5)
const HELD = process.env.HELD === '1'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) console.log(`${size.name} console: ${m.text().slice(0, 400)}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(4000)
  // The side panels shut, if they came up (they cover the carried block's corner on a desktop).
  await page.getByRole('button', { name: 'Hide panels' }).click({ timeout: 1500 }).catch(() => {})
  /** Lays the field: the row `near` blocks behind you; faces you toward -z (the row) when `face`. */
  const lay = (near, face) => page.evaluate(async ([EYE_Y, NEAR, GLOW_OFF, face]) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (!s) return 'no field'
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const GENESIS = 197, GRID = 1, GLOW = 42
    const zr = hz - NEAR, ey = hy - 1 + EYE_Y
    const at = (x, y, z) => {
      if (y < hy) return GRID
      // Behind you (-z), straight on once turned: a Genesis shard at eye height (the floor's top layer; your eye is near
      // its top), and a Glowcore two to its side (your right, facing -z, is -x) for comparison.
      if (y !== ey) return 0
      if (x === hx && z === zr) return GENESIS
      if (x === hx - 2 && z === zr) return GLOW
      // More Genesis shards round them: one two to the other side and a step back, one nearer, one further back.
      if ((x === hx + 2 && z === zr - 1) || (x === hx + 1 && z === zr + 1) || (x === hx - 3 && z === zr - 2)) return GENESIS
      return 0
    }
    let n = 0
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) b[x | (z << 5) | (y << 10)] = at(32 * slot.off[0] + x, 32 * slot.off[1] + y, 32 * slot.off[2] + z)
      s.world.setBlocks(slot.key, b.slice(), b)
      n++
    }
    s.version++
    if (face) (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: -1 })
    if (GLOW_OFF) (await import('/src/store/useLayers.ts')).useLayers.setState({ glow: false })
    return `${n} chunks round ${hx},${hy},${hz}`
  }, [EYE_Y, near, GLOW_OFF, face])
  /** Turns the view by degrees across and up (lib/walkLook.ts walkLookBy: a screen's width of drag is 360 degrees). */
  const turn = (across, up) => page.evaluate(async ([a, u, w]) => { (await import('/src/lib/walkLook.ts')).walkLookBy(w * a / 360, -w * u / 360) }, [across, up, size.w])
  // Straight on: the Genesis shard's Z+ face, the sun behind you in its strips. Nearer on a phone, whose portrait view
  // is wide; there the head turns a little, so the aim mark (on the block the view's centre meets) is off the face.
  // Where the sun shows on the face is the eye's place alone, not where it looks.
  console.log(`${size.name}: laid ${await lay(size.touch ? 2 : NEAR, true)}`)
  await page.waitForTimeout(9000)
  if (size.touch) { await turn(16, -8); await page.waitForTimeout(2500) }
  if (HELD) {
    // A Genesis shard in hand (terrain/HeldGenesis.tsx), the placed one in view: the hotbar's second slot, chosen.
    await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      t.useTerrain.setState((st) => { const hotbar = [...st.inventory.hotbar]; hotbar[1] = 197; return { inventory: { ...st.inventory, hotbar, counts: { ...st.inventory.counts, 197: 5 }, slot: 1 } } })
    })
    await page.waitForTimeout(6000)
    await page.getByRole('button', { name: 'Hide panels' }).click({ timeout: 1500, force: true }).catch((e) => console.log(`panels: ${e.message.split('\n')[0]}`))
    await page.waitForTimeout(1000)
    // Another slot and back (the wheel over it): hidden, then shown again, its one canvas kept.
    const pick = (n) => page.evaluate(async (n) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(n) }, n)
    await pick(2); await page.waitForTimeout(1500)
    await page.screenshot({ path: `${OUT}/held-away-${size.name}.png` })
    await pick(1); await page.waitForTimeout(2500)
    await page.screenshot({ path: `${OUT}/held-${size.name}.png` })
    console.log(`${size.name}: canvases ${await page.evaluate(() => document.querySelectorAll('canvas').length)}`)
    console.log(`${size.name}: held shot in ${OUT}`)
    await ctx.close()
    continue
  }
  await page.screenshot({ path: `${OUT}/z-plus-face-${size.name}.png` })
  // From further off and turned a little: the Genesis shards with the Glowcore beside them.
  console.log(`${size.name}: laid ${await lay(WORLD_NEAR, false)}`)
  // A phone's head is already turned (16, -8): it ends where a desktop's does, near enough, at (14, -4).
  await turn(size.touch ? -2 : 14, size.touch ? 4 : -3)
  await page.waitForTimeout(6000)
  await page.screenshot({ path: `${OUT}/world-${size.name}.png` })
  console.log(`${size.name}: shots in ${OUT}`)
  await ctx.close()
}
await browser.close()
