/**
 * aurora-projector-shots.mjs: the Aurora's Sky Projector (owner, 2026-12-18: "the Aurora needs to have a techie vibe";
 * his pick of three machines) on screen, at a phone (390x844) and a desktop (1440x900): its card made again once from
 * one saved with the crystal; its row in the bag's BLUEPRINTS and its EXAMINE sheet with the projector's pictures; its
 * tile in the bag and its slot on the hotbar (the picture drawn from the model, assets/aurora.png); the prize toy an
 * Aurora compile leaves, its tap card and its row in the bag's BUILT; and the machine standing in the room with the
 * sky lit, then the look tipped up to the sky twice. QUICK=1 takes only the hotbar, the prize toy and the room. As scripts/pod-hexhive-shots.mjs shows the Swarm Pod's Hex Hive.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket is answered here; LOCAL is set
 * before load; the Aurora held is the preview grant's (?aurora=1, this device only). Nothing is published.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/aurora-projector-shots.mjs [http://localhost:5391/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5391/'
const OUT = process.argv[3] ?? '/tmp/aurora-projector-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]
/** QUICK=1: only the hotbar, the prize toy and the room (no card, no bag rows). */
const QUICK = !!process.env.QUICK
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

for (const size of SIZES) {
  const ctx = await browser.newContext({
    viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch,
  })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = (name) => page.screenshot({ path: `${OUT}/${size.w}-${name}.png` })
  /** The tutorial's reminder, put off, so it is in no picture. */
  const later = () => page.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? ''))?.click() })
  await page.goto(`${URL}?aurora=1`)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)

  // 1. An Aurora card saved before the projector (the crystal's pictures, dated 1_795_000_000), then the grant check:
  // made again once, with the projector's pictures.
  const remake = QUICK ? null : await page.evaluate(async (pk) => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    await useBlueprints.getState().load(pk)
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const { DRIFTSILT } = await import('/src/lib/aurora/auroraRecipe.ts')
    const { readRecord } = await import('/src/lib/blueprint/format.ts')
    const gift = g.AURORA_GIFT, counts = { [DRIFTSILT]: 1 }
    const crystal = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
    useBlueprints.getState().addGame({ lookup: gift.lookup, record: { ...(await g.giftRecord({ ...gift, lookAt: undefined }, { iso: crystal })), created_at: 1_795_000_000 } })
    const rowKey = `${pk}/${gift.cardId}`
    const card = () => useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)
    const before = { at: card().record.created_at, stale: g.staleLook(gift, card().record) }
    let draws = 0
    const draw = async () => { draws++; return gift.draw() }
    await g.grantGiftIfDue(gift, pk, counts, draw)
    for (let i = 0; i < 300 && g.staleLook(gift, card().record); i++) await new Promise((r) => setTimeout(r, 100))
    const after = { at: card().record.created_at, reveal: readRecord(card().record).sheet.prize.reveal, views: Object.keys(readRecord(card().record).views).sort(), crystal: readRecord(card().record).views.iso === crystal }
    await g.grantGiftIfDue(gift, pk, counts, draw)
    await new Promise((r) => setTimeout(r, 1500))
    return { before, after, again: card().record.created_at, draws, cards: useBlueprints.getState().cards.filter((c) => c.rowKey === rowKey).length, rowKey }
  }, pk)
  if (remake) console.log(`${size.name} remake: ${JSON.stringify(remake)}`)
  if (remake && (!remake.before.stale || remake.after.reveal !== 'render' || remake.after.views.length !== 4 || remake.after.crystal || remake.draws !== 1 || remake.cards !== 1 || remake.again !== remake.after.at)) problems.push(`${size.name}: remake ${JSON.stringify(remake)}`)

  // 2. The card's row in the bag's BLUEPRINTS, then its EXAMINE sheet.
  if (remake) {
    await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, remake.rowKey)
    await page.waitForTimeout(1200)
    await page.evaluate(async (rowKey) => {
      const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
      if (!document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)) tab?.click()
      await new Promise((r) => setTimeout(r, 800))
      const held = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*OBTAINED/.test(b.textContent ?? ''))
      if (!document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)) held?.click()
      await new Promise((r) => setTimeout(r, 800))
      document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)?.scrollIntoView({ block: 'center' })
    }, remake.rowKey)
    await page.waitForTimeout(1500)
    await shot('card-1-row')
    const said = await page.evaluate(async (rowKey) => {
      const row = document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)
      if (!row) return { err: 'no row' }
      let ex = [...row.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
      if (!ex) { [...row.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
      if (!ex) return { err: 'no EXAMINE' }
      ex.click()
      return {}
    }, remake.rowKey)
    await page.waitForTimeout(2500)
    const sheet = await page.evaluate(() => ({ pics: document.querySelectorAll('.bp-ex__pic').length }))
    console.log(`${size.name} card: ${JSON.stringify(said)} sheet ${JSON.stringify(sheet)}`)
    if (said.err) problems.push(`${size.name}: card ${said.err}`)
    if (sheet.pics < 4) problems.push(`${size.name}: EXAMINE shows ${sheet.pics} pictures`)
    await shot('card-2-examine')
    const scrolled = await page.evaluate(() => { const f = document.querySelector('.bp-ex__frames'); if (!f) return false; f.scrollIntoView({ block: 'center' }); return true })
    if (scrolled) { await page.waitForTimeout(600); await shot('card-3-examine-pictures') }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false) })
    await page.waitForTimeout(600)
  }

  // 3. TERRAIN, a clearing round you, the look tipped down a little.
  const entered = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  if (!entered) problems.push(`${size.name}: TERRAIN did not open`)
  await page.waitForTimeout(3500)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
  })
  await page.waitForTimeout(2000)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    const cells = []
    for (let y = 0; y <= 6; y++) for (let z = -7; z <= 7; z++) for (let x = -7; x <= 7; x++) cells.push([w[0] + x, w[1] + y, w[2] + z])
    t.useTerrain.getState().blast(cells)
    t.useTerrain.setState({ hint: 3 })
  })
  await page.evaluate(() => { const later = [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? '')); later?.click() })
  await page.evaluate(async (dy) => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, dy) }, 15)
  await page.waitForTimeout(1200)

  // 3b. The bag's tile, then the hotbar's slot: the Sky Projector's picture, no glyph.
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true) })
  await page.waitForTimeout(1500)
  await page.evaluate(() => document.querySelector('.terrain-kind--aurora')?.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(600)
  const tile = await page.evaluate(() => { const t = document.querySelector('.terrain-kind--aurora'); return { tile: !!t, picture: !!t?.querySelector('img.terrain-kind__aurora-art'), glyph: !!t?.querySelector('svg') } })
  console.log(`${size.name}: bag tile ${JSON.stringify(tile)}`)
  if (!tile.tile || !tile.picture || tile.glyph) problems.push(`${size.name}: bag tile ${JSON.stringify(tile)}`)
  await shot('bag-1-tile')
  if (tile.tile) await page.locator('.terrain-kind--aurora').screenshot({ path: `${OUT}/${size.w}-bag-2-tile-close.png` })
  await page.evaluate(() => document.querySelector('.terrain-kind--aurora')?.click())
  await page.waitForTimeout(600)
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false) })
  await page.waitForTimeout(1200)
  const slot = await page.evaluate(() => { const s = document.querySelector('.terrain-hotbar .terrain-slot--aurora'); const i = s?.querySelector('img.terrain-slot__aurora-art'); const r = i?.getBoundingClientRect(); return { slot: !!s, picture: !!i, glyph: !!s?.querySelector('svg'), w: r?.width ?? 0, h: r?.height ?? 0, loaded: !!i?.naturalWidth } })
  console.log(`${size.name}: hotbar slot ${JSON.stringify(slot)}`)
  if (!slot.slot || !slot.picture || slot.glyph || !slot.loaded) problems.push(`${size.name}: hotbar slot ${JSON.stringify(slot)}`)
  await shot('hotbar-1')
  if (slot.slot) await page.locator('.terrain-hotbar').screenshot({ path: `${OUT}/${size.w}-hotbar-2-close.png` })
  // The slot alone, each screen pixel drawn four times over (no smoothing), to read the picture's top edge.
  if (slot.slot) {
    const small = (await page.locator('.terrain-hotbar .terrain-slot--aurora').screenshot()).toString('base64')
    const big = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width * 4; c.height = img.height * 4
      const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, c.width, c.height)
      return c.toDataURL('image/png')
    }, small)
    writeFileSync(`${OUT}/${size.w}-hotbar-3-slot-4x.png`, Buffer.from(big.slice(big.indexOf(',') + 1), 'base64'))
  }

  // 4. The Aurora's recipe compiled by the game's own path, its prize waiting on the ground ahead as a smash leaves it.
  const toy = await page.evaluate(async (pk) => {
    const t = await import('/src/store/useTerrain.ts')
    const { compile } = await import('/src/lib/blueprint/smash.ts')
    const { AURORA_RECIPE } = await import('/src/lib/aurora/auroraRecipe.ts')
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const deps = { known: async () => [], relay: async () => null, remember: () => {}, me: () => pk, follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null }
    const { found } = await compile(AURORA_RECIPE, deps)
    if (!found.length) return 'nothing compiled'
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    const f = walkLookDirection().forward
    const len = Math.hypot(f.x, f.z) || 1
    const fx = len > 0.05 ? f.x / len : 1, fz = len > 0.05 ? f.z / len : 0
    // On the floor three cells ahead and one to the side, clear of the cross.
    const x = Math.round(w[0] + fx * 3 - fz), y = w[1] - 1, z = Math.round(w[2] + fz * 3 + fx)
    // The way to it open (never your own column): the cells a cell either side of the line, at its height and above.
    const open = []
    for (let d = 1; d <= 5; d++) for (let side = -1; side <= 1; side++) for (let dy = 0; dy <= 2; dy++) {
      open.push([Math.round(w[0] + fx * d - fz * side), y + dy, Math.round(w[2] + fz * d + fx * side)])
    }
    t.useTerrain.getState().blast(open)
    const o = s.world.origin
    const now = Math.floor(Date.now() / 1000)
    useBlueprints.getState().addToys(found.map((p, i) => ({
      rowKey: `${pk}/${p.lookup}/${p.maker}/${Date.now()}-shot/${i}`, owner: pk, prize: p.prize, name: p.name, maker: p.maker, lookup: p.lookup,
      at: { x: (o.x + BigInt(x)).toString(), y: (o.y + BigInt(y)).toString(), z: (o.z + BigInt(z)).toString(), plane: s.plane }, made: now,
    })))
    window.__auroraToy = useBlueprints.getState().toys.find((t) => t.prize.type === 'tool' && t.prize.tool === 'aurora')?.rowKey ?? null
    return `${found.map((p) => `${p.prize.type}:${p.prize.tool}`).join(',')} ahead`
  }, pk)
  console.log(`${size.name}: prize toy ${toy}`)
  if (!/^tool:aurora ahead/.test(toy)) problems.push(`${size.name}: prize toy ${toy}`)
  // The look tipped down to the floor there, so the toy stands whole in the middle of the screen (a wide screen sees
  // less up and down, so it tips further).
  await later()
  await page.evaluate(async (dy) => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, dy) }, size.touch ? 5 : 30)
  await page.waitForTimeout(4000)
  await shot('prize-1-toy')

  if (!QUICK) {
  // 5. The toy tapped: its card turns the Sky Projector, as the pod's turns the Hex Hive.
  await page.evaluate(async () => { (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(window.__auroraToy) })
  await page.waitForTimeout(3000)
  const tapCard = await page.evaluate(() => ({ card: !!document.querySelector('.prize-card'), spin: !!document.querySelector('.prize-card__spin canvas'), glyph: !!document.querySelector('.prize-card__spin svg') }))
  console.log(`${size.name}: tap card ${JSON.stringify(tapCard)}`)
  if (!tapCard.card || tapCard.glyph || !tapCard.spin) problems.push(`${size.name}: tap card ${JSON.stringify(tapCard)}`)
  await shot('prize-2-tap-card')
  await page.evaluate(async () => { (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(null) })
  await page.waitForTimeout(600)

  // 6. The bag's BUILT: the prize waiting, its row with the Sky Projector.
  await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints') })
  await page.waitForTimeout(1200)
  await page.evaluate(async () => {
    const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
    if (!document.querySelector('.bp-items__row--prize')) tab?.click()
    await new Promise((r) => setTimeout(r, 800))
    const built = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BUILT/.test(b.textContent ?? ''))
    if (!document.querySelector('.bp-items__row--prize')) built?.click()
    await new Promise((r) => setTimeout(r, 800))
    document.querySelector('.bp-items__row--prize')?.scrollIntoView({ block: 'center' })
  })
  // Its picture comes from the one thumbnail canvas (scene/ThumbStage): waited for, up to 30 s on a software renderer.
  for (let i = 0; i < 60; i++) { if (await page.evaluate(() => !!document.querySelector('.bp-items__row--prize .shardthumb img'))) break; await page.waitForTimeout(500) }
  await page.waitForTimeout(500)
  const bagRow = await page.evaluate(() => { const r = document.querySelector('.bp-items__row--prize'); return { row: !!r, glyph: !!r?.querySelector('.bp-items__tool'), picture: !!r?.querySelector('.shardthumb img'), text: r?.textContent?.slice(0, 60) ?? '' } })
  console.log(`${size.name}: bag prize row ${JSON.stringify(bagRow)}`)
  if (!bagRow.row || bagRow.glyph || !bagRow.picture) problems.push(`${size.name}: bag prize row ${JSON.stringify(bagRow)}`)
  await shot('prize-3-bag-row')
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false) })
  await page.waitForTimeout(600)

  // 7. The Aurora placed three cells ahead, one to the other side of the toy (store/useAuroras.ts placeAurora, as PLACE does): the machine standing in
  // the room, the sky lit. Looked at in TERRAIN, then tipped up to the sky, twice.
  const placed = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const a = await import('/src/store/useAuroras.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    const f = walkLookDirection().forward
    const len = Math.hypot(f.x, f.z) || 1
    const fx = len > 0.05 ? f.x / len : 1, fz = len > 0.05 ? f.z / len : 0
    const x = Math.round(w[0] + fx * 3 + fz), y = w[1] - 1, z = Math.round(w[2] + fz * 3 - fx)
    const o = s.world.origin
    const why = a.placeAurora({ x: o.x + BigInt(x), y: o.y + BigInt(y), z: o.z + BigInt(z) }, s.plane, t.headNow(), 1)
    if (why) return why
    for (let i = 0; i < 600 && a.useAuroras.getState().standing.length === 0; i++) await new Promise((r) => setTimeout(r, 100))
    return a.useAuroras.getState().standing.length ? 'standing' : 'never stood'
  })
  console.log(`${size.name}: placed ${placed}`)
  if (placed !== 'standing') problems.push(`${size.name}: placed ${placed}`)
  // The sky fades in over 5 s once yours is placed.
  await page.waitForTimeout(9000)
  await later()
  await page.waitForTimeout(300)
  await shot('room-1-machine')
  // Wider: the look tipped up, the machine low in the picture and the lit sky over it; then up again.
  for (const [dy, name] of [[size.touch ? -22 : -20, 'room-2-wide-sky'], [-22, 'room-3-sky-up']]) {
    await page.evaluate(async (dy) => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, dy) }, dy)
    await page.waitForTimeout(1500)
    await shot(name)
  }
  await ctx.close()
}
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('all shown')
