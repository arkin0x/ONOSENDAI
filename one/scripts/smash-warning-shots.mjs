/**
 * smash-warning-shots.mjs: the warning before a wasted smash, on a Swarm Pod built upside down in the air just ahead,
 * the Compiler in hand: the label by the cross as you aim (TURNED, where it said UNKNOWN RESULT until 2026-12-21), then
 * the question after the hold ("Won't make the Swarm Pod: turned the wrong way. ..."). Opens TERRAIN with a throwaway
 * key in LOCAL mode; the blocks are set in the page, so nothing is mined, kept or published. Every socket is answered
 * here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5461), then
 *   node scripts/smash-warning-shots.mjs [http://localhost:5461/] [out dir]
 * BUILD=missiles: two missile columns touching each other instead, silent until 2026-12-22.
 * BUILD=mixed: a missile column against a Quarry Charge, silent until later that day. SIZE=computer: 1440x900.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5461/'
const OUT = process.argv[3] ?? '/tmp/smash-warning-shots'
mkdirSync(OUT, { recursive: true })
const PHONE = process.env.SIZE !== 'computer'
const SIZE = PHONE ? { w: 390, h: 844 } : { w: 1440, h: 900 }
const BUILD = process.env.BUILD ?? 'pod'
const WANT = BUILD === 'mixed' ? { label: 'NOT AIR GAPPED', words: "Won't make Quarry Charges or Missiles. Not air gapped: a Quarry Charge build and a Missile build touching each other." }
  : BUILD === 'missiles' ? { label: 'NOT AIR GAPPED', words: "Won't make Missiles. Not air gapped: two Missile builds touching each other." }
  : { label: 'TURNED', words: "Won't make the Swarm Pod: turned the wrong way." }
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: SIZE.w, height: SIZE.h }, isMobile: PHONE, hasTouch: PHONE })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = new Uint8Array(32).fill(7); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  ;(await import('/src/store/padMode.ts')).enterTerrainMode()
})
await page.waitForTimeout(4000)
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 3000 }).catch(() => {})
// A room open round your feet, and the pod upside down in it, its Glowcore at the cross (the view looks along +z).
const built = await page.evaluate(async (build) => {
  (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  const t = await import('/src/store/useTerrain.ts')
  const db = await import('/src/lib/terrain/terrainDb.ts')
  const { MISSILE_RECIPE, QUARRY_CHARGE_RECIPE, SWARM_POD_RECIPE } = await import('/src/lib/blueprint/recipes.ts')
  const { cellAt } = await import('/src/lib/blueprint/format.ts')
  const s = t.terrainSession
  if (!s) return null
  const [hx, hy, hz] = t.offsetOf(s, t.headNow())
  for (const slot of s.world.slots) {
    const b = new Uint8Array(32768)
    for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
      const X = 32 * slot.off[0] + x, Y = 32 * slot.off[1] + y, Z = 32 * slot.off[2] + z
      b[x | (z << 5) | (y << 10)] = Math.abs(X - hx) <= 9 && Y >= hy - 3 && Y <= hy + 8 && Z >= hz - 4 && Z <= hz + 12 ? 0 : 9
    }
    s.world.setBlocks(slot.key, b.slice(), b)
    slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice()
  }
  if (build === 'mixed') {
    MISSILE_RECIPE.cells.forEach((id, i) => { if (id) s.world.setCs(hx, hy - 2 + cellAt(MISSILE_RECIPE.size, i)[1], hz + 5, id) })
    QUARRY_CHARGE_RECIPE.cells.forEach((id, i) => { if (id) { const [x, y, z] = cellAt(QUARRY_CHARGE_RECIPE.size, i); s.world.setCs(hx + 1 + x, hy - 2 + y, hz + 4 + z, id) } })
  } else if (build === 'missiles') MISSILE_RECIPE.cells.forEach((id, i) => { if (id) for (const x of [0, 1]) s.world.setCs(hx + x, hy - 2 + cellAt(MISSILE_RECIPE.size, i)[1], hz + 5, id) })
  else SWARM_POD_RECIPE.cells.forEach((id, i) => { if (id) { const [x, y, z] = cellAt(SWARM_POD_RECIPE.size, i); s.world.setCs(hx - 5 + x, hy + 3 - y, hz + 3 + z, id) } })
  s.version++
  const inv = db.withCompiler(t.useTerrain.getState().inventory, 'made')
  t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(db.COMPILER_ID) } })
  return [hx, hy, hz]
}, BUILD)
console.log(`built round ${built}`)
await page.waitForTimeout(9000)
const label = await page.evaluate(async () => (await import('/src/lib/blueprint/smashPreview.ts')).useSmashPreview.getState().label)
console.log(`label: ${label}`)
if (label !== WANT.label) problems.push(`the label by the cross says "${label}"`)
await page.screenshot({ timeout: 180_000, path: `${OUT}/smash-warning-1-aim.png` })
await page.keyboard.down('f')
let words = null
for (let i = 0; i < 60 && !words; i++) {
  await page.waitForTimeout(250)
  words = await page.evaluate(async () => (await import('/src/lib/blueprint/smashConfirm.ts')).useSmashConfirm.getState().ask?.words ?? null)
}
await page.keyboard.up('f')
await page.waitForTimeout(800)
await page.screenshot({ timeout: 180_000, path: `${OUT}/smash-warning-2-question.png` })
console.log(`question: ${words}`)
if (!words?.startsWith(WANT.words)) problems.push(`the question says "${words}"`)
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('all shown')
