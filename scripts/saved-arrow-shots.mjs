/**
 * saved-arrow-shots.mjs: SAVED CHUNKS' arrows and the HUD TARGET marker from
 * where the camera looks, not as if you faced the black sun (owner,
 * 2026-12-01: the "behind you" arrow "seems to be assuming I'm facing the
 * black sun and doesnt account for where im actually looking"), and G + Space
 * opening and closing SAVED CHUNKS. At 1280 by 800.
 *
 * Opens TERRAIN in LOCAL, lays a floor, stars a chunk four chunks toward the
 * sun and one three toward +X, sets the sunward one as the HUD TARGET, turns
 * the camera round (the sun behind you) and checks: the marker is pinned at
 * the edge, the list's arrow for the sunward chunk points down (behind you),
 * the chunk's view says "Behind you", and a further quarter turn of the
 * camera alone turns the arrows. Nothing reaches a relay: every socket is
 * answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5317), then
 *   node scripts/saved-arrow-shots.mjs [http://localhost:5317/] [out dir]
 * Exit 1 on any problem.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5317/'
const OUT = process.argv[3] ?? 'saved-arrow-shots'
mkdirSync(OUT, { recursive: true })
const size = { name: '1280x800', w: 1280, h: 800 }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const fail = (why) => { bad++; console.log(`${size.name}: ${why}`) }
const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h } })
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
await page.evaluate(async () => {
  const tut = await import('/src/store/useTutorial.ts')
  if (tut.tutorialRunFor()) tut.useTutorial.setState({ active: false })
  const pm = await import('/src/store/padMode.ts')
  pm.enterTerrainMode()
})
await page.waitForTimeout(4000)
  // The chunk you are in: a floor under your feet, two Glowcore and forty Cinderrock in it, surveyed. Others round you starred.
  const seeded = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const sc = await import('/src/store/starredChunks.ts')
    const co = await import('/src/lib/terrain/coords.ts')
    const s = t.terrainSession
    if (!s) return { err: 'no field' }
    const head = t.headNow()
    const [hx, hy, hz] = t.offsetOf(s, head)
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const gy = 32 * slot.off[1] + y
        if (gy < hy - 1) b[x | (z << 5) | (y << 10)] = gy < hy - 4 ? 2 : 1
      }
      s.world.setBlocks(slot.key, b.slice(), b)
    }
    const here = s.world.slotAtCs(hx, hy, hz)
    const b = here.blocks
    const lx = hx - 32 * here.off[0], ly = hy - 32 * here.off[1], lz = hz - 32 * here.off[2]
    const set = (x, y, z, id) => { if (x >= 0 && x < 32 && y >= 0 && y < 32 && z >= 0 && z < 32) b[x | (z << 5) | (y << 10)] = id }
    // On the floor in view ahead, kept inside the chunk whatever gibson you are on.
    const fy = Math.max(0, Math.min(31, ly - 2)), fx = Math.max(2, Math.min(29, lx)), fz = Math.max(0, Math.min(25, lz))
    set(fx + 1, fy, fz + 4, 42); set(fx - 2, fy, fz + 6, 42)
    let n = 0
    for (let x = 0; x < 32 && n < 40; x += 3) for (let z = 0; z < 32 && n < 40; z += 5) { set(x, Math.max(0, ly - 3), z, 7); n++ }
    s.world.setBlocks(here.key, b.slice(), b)
    here.ground = { family: 'volcanic', maxK: 14, meanK: 11.2, top: 7 }
    here.revision = 2
    s.surveyedKeys.add(here.key)
    s.revisions.set(here.key, { revision: 2, surveyed: Math.floor(Date.now() / 1000) - 3600 })
    s.version++
    // Two saved chunks: four toward the sun (+Z) and three toward +X, at your height.
    const base = co.parseChunkKey(here.key)
    const k = (dx, dy, dz) => co.chunkKey({ x: base.x + BigInt(32 * dx), y: base.y + BigInt(32 * dy), z: base.z + BigInt(32 * dz), plane: base.plane })
    const card = (g, kk, rows) => ({ g, k: kk, m: kk - 2.5, r: rows, d: '0707070707070505050505050505050505050505010101010000000000000000', v: Math.floor(Date.now() / 1000) - 86400 * 3 })
    sc.starChunk(k(0, 0, 4), card('crystal', 12, [[8, 31, 4, 1], [6, 7400, 30, 1]]))
    sc.renameChunk(k(0, 0, 4), 'Sunward prism')
    sc.starChunk(k(3, 0, 0), card('karst', 11, [[41, 22, 0, 1], [5, 8800, 0, 1]]))
    sc.renameChunk(k(3, 0, 0), 'Cobalt to the east')
    return { sunward: k(0, 0, 4), east: k(3, 0, 0), count: sc.useStarredChunks.getState().entries.length }
  })
if (seeded.err) { fail(seeded.err); await browser.close(); process.exit(1) }
console.log(`seeded ${seeded.count} saved chunks`)
await page.waitForTimeout(4000)

/** The camera's heading in cyberspace terms: how far it is turned from the sun, degrees (0 facing it, 180 away). */
const turnFromSun = () => page.evaluate(async () => {
  const { cameraPose } = await import('/src/lib/cameraPose.ts')
  const { viewHeading } = await import('/src/lib/direction.ts')
  const { sunBearing } = await import('/src/lib/terrain/starredChunk.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  return Math.round(sunBearing({ axes: cs.axes(), heading: viewHeading(cameraPose) }) ?? -1)
})
const arrows = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.saved-row')].map((r) => [r.querySelector('.saved-row__name-text')?.textContent ?? '', r.querySelector('.saved-arrow')?.getAttribute('style') ?? ''])))
const degOf = (style) => Number((/--deg:\s*(-?[\d.]+)deg/.exec(style) ?? [])[1])
const near = (a, b, tol = 12) => Math.abs((((a - b) % 360) + 540) % 360 - 180) <= tol

// The HUD TARGET on the sunward chunk.
await page.evaluate(async (key) => { (await import('/src/store/starredChunks.ts')).setHudTarget(key, true); (await import('/src/store/starredChunks.ts')).setWaypoint(key, true) }, seeded.sunward)
await page.waitForTimeout(1500)
console.log(`facing: sun at ${await turnFromSun()} deg`)
await page.screenshot({ path: `${OUT}/hud-target-facing-sun-${size.name}.png` })

// Turned round: the sun behind you. The camera alone turns; nothing moves.
const before = await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().position)
await page.evaluate(async (w) => { (await import('/src/lib/walkLook.ts')).walkLookBy(w / 2, 0) }, size.w)
await page.waitForTimeout(3000)
const sunAt = await turnFromSun()
console.log(`turned: sun at ${sunAt} deg`)
if (!near(sunAt, 180, 20)) fail(`the camera did not turn round: sun at ${sunAt}`)
const hud = await page.evaluate(() => { const t = document.querySelector('[data-target="starred-chunk"]'); return t ? { mode: t.dataset.mode, style: t.getAttribute('style'), arrow: t.querySelector('.target__arrow')?.getAttribute('style') } : null })
console.log(`HUD marker behind: ${JSON.stringify(hud)}`)
if (!hud || hud.mode !== 'off') fail(`marker not pinned at the edge: ${JSON.stringify(hud)}`)
await page.screenshot({ path: `${OUT}/hud-target-behind-${size.name}.png` })

// SAVED CHUNKS with G + Space: G held, then Space.
await page.keyboard.down('g')
await page.waitForTimeout(150)
await page.keyboard.press('Space')
await page.keyboard.up('g')
await page.waitForTimeout(800)
const chord = await page.evaluate(async () => ({
  open: (await import('/src/terrain/savedChunksUi.ts')).useSavedChunksUi.getState().open,
  hold: (await import('/src/terrain/surveyHold.ts')).useSurveyHold.getState().since,
}))
console.log(`G + Space: ${JSON.stringify(chord)}`)
if (!chord.open || chord.hold !== null) fail(`G + Space: ${JSON.stringify(chord)}`)
const a1 = await arrows()
console.log(`list arrows, sun behind: ${JSON.stringify(a1)}`)
if (!near(degOf(a1['Sunward prism']), 180)) fail(`sunward arrow is not behind you: ${a1['Sunward prism']}`)
await page.screenshot({ path: `${OUT}/list-sun-behind-${size.name}.png` })

// The sunward chunk's view: behind you, the sun at the bottom of the locator.
await page.evaluate(async (key) => { (await import('/src/terrain/savedChunksUi.ts')).openSavedChunks(key) }, seeded.sunward)
await page.waitForTimeout(800)
const way = await page.evaluate(() => document.querySelector('.saved-where__way')?.textContent ?? '')
console.log(`view way: "${way}"`)
if (!/^Behind you/.test(way)) fail(`view way: "${way}"`)
await page.screenshot({ path: `${OUT}/view-sun-behind-${size.name}.png` })

// A further quarter turn of the camera alone, with the list open: the arrows turn with it.
await page.evaluate(async () => (await import('/src/terrain/savedChunksUi.ts')).backToList())
await page.evaluate(async (w) => { (await import('/src/lib/walkLook.ts')).walkLookBy(w / 4, 0) }, size.w)
await page.waitForTimeout(2500)
const a2 = await arrows()
const sun2 = await turnFromSun()
console.log(`after a quarter turn: sun at ${sun2} deg, arrows ${JSON.stringify(a2)}`)
if (!near(degOf(a2['Sunward prism']), sun2)) fail(`sunward arrow ${a2['Sunward prism']} does not follow the camera (sun at ${sun2})`)
if (near(degOf(a2['Sunward prism']), degOf(a1['Sunward prism']), 30)) fail('the arrows did not turn with the camera')
await page.screenshot({ path: `${OUT}/list-turned-${size.name}.png` })

// G + Space again closes it.
await page.keyboard.down('g')
await page.waitForTimeout(150)
await page.keyboard.press('Space')
await page.keyboard.up('g')
await page.waitForTimeout(600)
const closed = await page.evaluate(async () => (await import('/src/terrain/savedChunksUi.ts')).useSavedChunksUi.getState().open)
if (closed) fail('G + Space did not close SAVED CHUNKS')
const after = await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().position)
if (JSON.stringify(before, (k, v) => typeof v === 'bigint' ? String(v) : v) !== JSON.stringify(after, (k, v) => typeof v === 'bigint' ? String(v) : v)) fail('you moved (a jump?)')
await page.screenshot({ path: `${OUT}/hud-target-turned-${size.name}.png` })

await browser.close()
console.log(bad ? `${bad} problem(s)` : 'saved arrow shots: all clear')
process.exit(bad ? 1 : 0)
