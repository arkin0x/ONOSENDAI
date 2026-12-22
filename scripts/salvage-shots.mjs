/**
 * salvage-shots.mjs: Salvage (lib/salvage/salvage.ts) on a phone and a computer: its tile in the bag, the card that
 * fits it before and after a press, the Compiler and the Swarm Pod in hand with none and with Salvage III, and the
 * blocks floating back out of a smash. Also times the largest smash, 16 by 16 by 16. Opens TERRAIN with a throwaway
 * key in LOCAL mode; the blocks and the tools are set in the page, so nothing is mined, kept or published. Every
 * socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5461), then
 *   SIZE=phone|computer node scripts/salvage-shots.mjs [http://localhost:5461/] [out dir]   (both sizes without SIZE)
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5461/'
const OUT = process.argv[3] ?? '/tmp/salvage-shots'
mkdirSync(OUT, { recursive: true })
const problems = []
const sk = new Uint8Array(32).fill(9), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

/** The bag's row as if these were made and fitted: `made` tiers, `fits` as [tier, tool]. */
const give = (page, made, fits, hold = 'compiler') => page.evaluate(async ([made, fits, hold]) => {
  const t = await import('/src/store/useTerrain.ts')
  const db = await import('/src/lib/terrain/terrainDb.ts')
  const s = await import('/src/lib/salvage/salvage.ts')
  let inv = db.withMissiles(db.withPod(db.withCompiler(t.useTerrain.getState().inventory, 'made'), 'made'), 50)
  const salvage = {}
  made.forEach((tier, i) => { salvage[s.madeName(tier, `p${i}`)] = 100 + i })
  fits.forEach(([tier, tool], i) => { salvage[s.fitName(tier, tool)] = 200 + i })
  inv = { ...inv, counts: { ...inv.counts, 1: 214, 41: 6, 8: 31, 10: 12 }, salvage }
  t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(hold === 'pod' ? db.POD_ID : db.COMPILER_ID) } })
}, [made, fits, hold])

for (const size of [{ name: 'phone', width: 390, height: 844, touch: true }, { name: 'computer', width: 1440, height: 900, touch: false }].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.touch, hasTouch: size.touch })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => problems.push(`${size.name}: page error: ${e.message}`))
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
  /** The menu shut, no blueprint chip and no tutorial offer over the scene, then the picture. */
  const shot = async (name) => {
    await page.evaluate(async () => {
      ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
      ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
    })
    if (await page.getByRole('button', { name: 'LATER' }).count()) await page.getByRole('button', { name: 'LATER' }).first().click({ timeout: 2000 }).catch(() => {})
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 180_000 })
  }
  /** Open rock round your feet, a face of it `ahead` cells off along +z, the way the view looks. */
  const room = (ahead) => page.evaluate(async (ahead) => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    for (const slot of s.world.slots) {
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * slot.off[0] + x, Y = 32 * slot.off[1] + y, Z = 32 * slot.off[2] + z
        const open = Math.abs(X - hx) <= 9 && Y >= hy - 3 && Y <= hy + 8 && Z >= hz - 6 && Z < hz + ahead
        b[x | (z << 5) | (y << 10)] = open ? 0 : [1, 8, 10, 3, 9][Math.abs((X >> 1) * 7 + (Y >> 1) * 13 + (Z >> 1) * 5) % 5]
      }
      s.world.setBlocks(slot.key, b.slice(), b)
      slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice()
    }
    s.version++
    return [hx, hy, hz]
  }, ahead)
  // Once the chunks round you are there to fill.
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).terrainSession; return !!s && s.kept !== 'loading' && s.world.slots.length > 0 })) break
    await page.waitForTimeout(1000)
  }
  const at = await room(8)

  // The Compiler and the pod as they were, then with Salvage III.
  await give(page, [], [])
  await page.waitForTimeout(6000)
  await shot('1-hammer-before')
  await give(page, [1, 2, 3], [[1, 'compiler'], [2, 'compiler'], [3, 'compiler']])
  await page.waitForTimeout(2500)
  await shot('2-hammer-salvage-3')
  await give(page, [2, 3], [], 'pod')
  await page.waitForTimeout(2500)
  await shot('3-pod-before')
  await give(page, [2, 3], [[2, 'pod'], [3, 'pod']], 'pod')
  await page.waitForTimeout(2500)
  await shot('4-pod-salvage-3')

  // The tile in the bag, and its card before and after a Salvage goes on.
  await give(page, [1, 2, 2], [[1, 'compiler']])
  await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('resources') })
  await page.waitForTimeout(2500)
  await shot('5-bag')
  await page.locator('.terrain-kind--salvage').click()
  await page.waitForTimeout(1500)
  await shot('6-picker')
  const box = () => page.locator('.salvage-card').boundingBox()
  const before = await box()
  const fits = page.locator('.salvage-row__fit')
  if (await fits.count() !== 2) problems.push(`${size.name}: ${await fits.count()} places offered, not 2`)
  await fits.first().click()
  await page.waitForTimeout(1500)
  await shot('7-picker-fitted')
  const after = await box()
  if (before && after && (Math.abs(before.height - after.height) > 0.5 || Math.abs(before.y - after.y) > 0.5)) problems.push(`${size.name}: the card moved as a Salvage went on: ${JSON.stringify([before, after])}`)
  await page.evaluate(async () => { (await import('/src/terrain/SalvageCard.tsx')).useSalvageCard.setState({ open: false }); (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false) })
  await page.waitForTimeout(1000)

  // Salvage I's blueprint, which came by itself with the Compiler made; no later one with it.
  let cards = []
  for (let i = 0; i < 60 && !cards.length; i++) {
    cards = await page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.map((c) => c.rowKey).filter((k) => k.includes('game:salvage')))
    await page.waitForTimeout(500)
  }
  console.log(`${size.name}: Salvage blueprints held: ${cards.map((k) => k.split('/').pop())}`)
  if (cards.length !== 1 || !cards[0].endsWith('game:salvage-1')) problems.push(`${size.name}: Salvage blueprints held: ${cards}`)
  await page.evaluate(async (focus) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus }) }, cards[0] ?? null)
  await page.waitForTimeout(3000)
  await page.locator('[data-tab="blueprints"]').first().click()
  await page.waitForTimeout(2000)
  await page.getByText('Salvage I', { exact: true }).first().scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {})
  await shot('10-blueprint')
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false) })
  await page.waitForTimeout(1000)

  // The prize a compiled Salvage leaves in the air.
  await page.evaluate(async () => {
    const { salvageGeometry } = await import('/src/lib/salvage/salvageModel.ts'); salvageGeometry(3)
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const c = useCyberspace.getState(), t = await import('/src/store/useTerrain.ts'), h = t.headNow()
    useBlueprints.getState().addToys([{ rowKey: 'shot/salvage', owner: c.identity.pubkey, prize: { type: 'tool', tool: 'salvage', tier: 3 }, name: 'Salvage III', maker: 'game', lookup: '0'.repeat(64), at: { x: String(h.x + 1n), y: String(h.y), z: String(h.z + 2n), plane: c.plane }, made: 1 }])
  })
  await page.waitForTimeout(4000)
  await shot('8-prize')
  await page.evaluate(async () => { const { useBlueprints } = await import('/src/store/useBlueprints.ts'); useBlueprints.setState({ toys: [] }) })

  // A smash of the rock ahead at 75%: what floats there, and what flies to you.
  await give(page, [1, 2, 3], [[1, 'compiler'], [2, 'compiler'], [3, 'compiler']])
  await page.waitForTimeout(1500)
  const smash = await page.evaluate(async ([hx, hy, hz]) => {
    const { strike } = await import('/src/lib/blueprint/smashRun.ts')
    const { useQuarry } = await import('/src/store/useQuarry.ts')
    const t0 = performance.now()
    void strike([hx, hy, hz + 8], false)
    return { ms: Math.round(performance.now() - t0), drops: useQuarry.getState().drops.length }
  }, at)
  await page.waitForTimeout(500)
  await shot('9-floating-1')
  await page.waitForTimeout(2500)
  await shot('9-floating-2')
  console.log(`${size.name}: smash of the rock ahead: ${smash.drops} blocks float back, the strike took ${smash.ms} ms`)
  if (!smash.drops) problems.push(`${size.name}: nothing floated back`)

  // The largest: a build of its own 16 by 16 by 16, compiling nothing. Its blocks come back after the answer.
  const largest = () => page.evaluate(async ([hx, hy, hz]) => {
    const t = await import('/src/store/useTerrain.ts')
    const { strike } = await import('/src/lib/blueprint/smashRun.ts')
    const { useQuarry } = await import('/src/store/useQuarry.ts')
    const s = t.terrainSession
    useQuarry.setState((q) => ({ drops: [], version: q.version + 1 }))
    const cell = (x, y, z) => [hx - 8 + x, hy - 3 + y, hz + 3 + z]
    for (let x = -2; x < 18; x++) for (let y = -2; y < 18; y++) for (let z = -2; z < 18; z++) {
      const c = cell(x, y, z), inside = [x, y, z].every((v) => v >= 0 && v < 16)
      s.world.setCs(c[0], c[1], c[2], inside ? 9 : 0)
      const at = s.world.locate(c[0], c[1], c[2])
      if (at.slot?.own) at.slot.own[at.cell] = inside ? 9 : 0
    }
    s.version++
    let worst = 0, last = performance.now(), run = true
    const tick = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (run) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
    const t0 = performance.now()
    const p = strike(cell(8, 8, 0), false)
    const first = performance.now() - t0
    await p
    await new Promise((r) => setTimeout(r, 1500))
    run = false
    const add = performance.now()
    const all = useQuarry.getState().drops
    const n = useQuarry.getState().collectDrops(all)
    return { first: Math.round(first), left: all.length, carried: n, take: Math.round(performance.now() - add), worst: Math.round(worst), held: Object.values(t.useTerrain.getState().inventory.counts).reduce((a, b) => a + b, 0) }
  }, at)
  console.log(`${size.name}: largest smash at 75%: ${JSON.stringify(await largest())}`)
  await give(page, [], [])
  await page.waitForTimeout(3000)
  console.log(`${size.name}: the same with no Salvage: ${JSON.stringify(await largest())}`)
  await ctx.close()
}
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('all shown')
