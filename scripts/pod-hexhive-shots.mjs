/**
 * pod-hexhive-shots.mjs: the Swarm Pod's Hex Hive (owner, 2026-12-17: "Hex hive is my pick") and the Missile card's
 * dart (owner, 2026-12-17: "i'd like the missile's model to be shown as the prize (but x50)") on screen, at a phone
 * (390x844) and a desktop (1440x900): each card made again from one saved before it (described, no pictures), once;
 * each row in the bag's BLUEPRINTS and its EXAMINE sheet with its pictures, the missile's with REQUIRES The Swarm Pod;
 * the prize toy a pod compile leaves (the recipe compiled by the game's own path, smash.ts compile), standing in the
 * world; and that toy's tap card and its row in the bag's BUILT, each turning the Hex Hive (review of #1317).
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket is answered here; LOCAL is set
 * before load. Nothing is published.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/pod-hexhive-shots.mjs [http://localhost:5391/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5391/'
const OUT = process.argv[3] ?? '/tmp/pod-hexhive-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]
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
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)

  // 1. A pod card and a missile card saved before their pictures (described, dated 1_795_000_000), then the grant
  // check: each made again once, with its pictures.
  const remakes = await page.evaluate(async (pk) => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    await useBlueprints.getState().load(pk)
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const { CHRONITE, FROSTSHALE } = await import('/src/lib/blueprint/recipes.ts')
    const { readRecord } = await import('/src/lib/blueprint/format.ts')
    const out = {}
    for (const [gift, counts, old] of [
      [g.POD_GIFT, { [CHRONITE]: 1 }, { ...g.POD_GIFT, lookAt: undefined }],
      [g.MISSILE_GIFT, { [FROSTSHALE]: 1 }, { ...g.MISSILE_GIFT, lookAt: undefined, text: 'Ten missiles for the Swarm Pod.', prize: { type: 'tool', tool: 'missile', count: 10 } }],
    ]) {
      useBlueprints.getState().addGame({ lookup: gift.lookup, record: await g.giftRecord(old, {}) })
      const rowKey = `${pk}/${gift.cardId}`
      const card = () => useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)
      const before = { at: card().record.created_at, reveal: readRecord(card().record).sheet.prize.reveal }
      let draws = 0
      const draw = async () => { draws++; return gift.draw() }
      await g.grantGiftIfDue(gift, pk, counts, draw)
      for (let i = 0; i < 300 && g.staleLook(gift, card().record); i++) await new Promise((r) => setTimeout(r, 100))
      const after = { at: card().record.created_at, reveal: readRecord(card().record).sheet.prize.reveal, views: Object.keys(readRecord(card().record).views).sort() }
      await g.grantGiftIfDue(gift, pk, counts, draw)
      await new Promise((r) => setTimeout(r, 1500))
      out[gift.cardId] = { before, after, again: card().record.created_at, draws, cards: useBlueprints.getState().cards.filter((c) => c.rowKey === rowKey).length, rowKey }
    }
    return out
  }, pk)
  for (const [id, r] of Object.entries(remakes)) {
    console.log(`${size.name} remake ${id}: ${JSON.stringify(r)}`)
    if (r.after.reveal !== 'render' || r.after.views.length !== 4 || r.draws !== 1 || r.cards !== 1 || r.again !== r.after.at) problems.push(`${size.name}: remake ${id} ${JSON.stringify(r)}`)
  }

  // 2. Each card's row in the bag's BLUEPRINTS, then its EXAMINE sheet.
  for (const [id, tag, title] of [['game:swarm-pod', 'pod', /Swarm Pod/], ['game:missile', 'missile', /^\s*Missiles/]]) {
    await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, remakes[id].rowKey)
    await page.waitForTimeout(1200)
    // On BLUEPRINTS (a bag opened for the first time can come up on MINING), then OBTAINED, the row in the middle.
    await page.evaluate(async (rowKey) => {
      const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
      if (!document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)) tab?.click()
      await new Promise((r) => setTimeout(r, 800))
      const held = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*OBTAINED/.test(b.textContent ?? ''))
      if (!document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)) held?.click()
      await new Promise((r) => setTimeout(r, 800))
      document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)?.scrollIntoView({ block: 'center' })
    }, remakes[id].rowKey)
    await page.waitForTimeout(1500)
    await shot(`${tag}-1-row`)
    const said = await page.evaluate(async (rowKey) => {
      const row = document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)
      if (!row) return { err: 'no row' }
      const sets = [...row.querySelectorAll('.bp-items__set')].map((e) => e.textContent.replace(/^ · /, ''))
      let ex = [...row.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
      if (!ex) { [...row.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
      if (!ex) return { err: 'no EXAMINE', sets }
      ex.click()
      return { sets }
    }, remakes[id].rowKey)
    await page.waitForTimeout(2500)
    const sheet = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.bp-ex__settings > div')].map((d) => d.textContent), pics: document.querySelectorAll('.bp-ex__pic').length }))
    console.log(`${size.name} ${tag}: row ${JSON.stringify(said)} sheet ${JSON.stringify(sheet)}`)
    if (said.err) problems.push(`${size.name}: ${tag} ${said.err}`)
    if (sheet.pics < 4) problems.push(`${size.name}: ${tag} EXAMINE shows ${sheet.pics} pictures`)
    if (tag === 'missile' && !(said.sets ?? []).includes('REQUIRES The Swarm Pod')) problems.push(`${size.name}: missile row has no REQUIRES`)
    if (tag === 'missile' && !sheet.rows.includes('REQUIRESThe Swarm Pod')) problems.push(`${size.name}: missile EXAMINE has no REQUIRES`)
    await shot(`${tag}-2-examine`)
    // The pictures sit lower on the sheet: scrolled to them too.
    const scrolled = await page.evaluate(() => { const f = document.querySelector('.bp-ex__frames'); if (!f) return false; f.scrollIntoView({ block: 'center' }); return true })
    if (scrolled) { await page.waitForTimeout(600); await shot(`${tag}-3-examine-pictures`) }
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

  // 4. The pod's recipe compiled by the game's own path, its prize waiting on the ground ahead as a smash leaves it.
  const toy = await page.evaluate(async (pk) => {
    const t = await import('/src/store/useTerrain.ts')
    const { compile } = await import('/src/lib/blueprint/smash.ts')
    const { SWARM_POD_RECIPE } = await import('/src/lib/blueprint/recipes.ts')
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const deps = { known: async () => [], relay: async () => null, remember: () => {}, me: () => pk, follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null }
    const { found } = await compile(SWARM_POD_RECIPE, deps)
    if (!found.length) return 'nothing compiled'
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    const f = walkLookDirection().forward
    const len = Math.hypot(f.x, f.z) || 1
    const fx = len > 0.05 ? f.x / len : 1, fz = len > 0.05 ? f.z / len : 0
    // A little under the eye, where a smash in front of you leaves its prize.
    // Two cells ahead and one to the side, so the cross never sits on it.
    const x = Math.round(w[0] + fx * 2 - fz), y = w[1] - 1, z = Math.round(w[2] + fz * 2 + fx)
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
    window.__podToy = useBlueprints.getState().toys.find((t) => t.prize.type === 'tool' && t.prize.tool === 'swarm-pod')?.rowKey ?? null
    return `${found.map((p) => `${p.prize.type}:${p.prize.tool}`).join(',')} ahead`
  }, pk)
  console.log(`${size.name}: prize toy ${toy}`)
  if (!/^tool:swarm-pod ahead/.test(toy)) problems.push(`${size.name}: prize toy ${toy}`)
  await page.waitForTimeout(4000)
  await shot('pod-4-prize-toy')

  // 5. The toy tapped: its card turns the Hex Hive, as the Quarry Charge's turns its charge.
  await page.evaluate(async () => { (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(window.__podToy) })
  await page.waitForTimeout(3000)
  const tapCard = await page.evaluate(() => ({ card: !!document.querySelector('.prize-card'), spin: !!document.querySelector('.prize-card__spin canvas'), rocket: !!document.querySelector('.prize-card__spin svg') }))
  console.log(`${size.name}: tap card ${JSON.stringify(tapCard)}`)
  if (!tapCard.card || tapCard.rocket) problems.push(`${size.name}: tap card ${JSON.stringify(tapCard)}`)
  await shot('pod-5-tap-card')
  await page.evaluate(async () => { (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(null) })
  await page.waitForTimeout(600)

  // 6. The bag's BUILT: the prize waiting, its row with the Hex Hive.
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
  const bagRow = await page.evaluate(() => { const r = document.querySelector('.bp-items__row--prize'); return { row: !!r, rocket: !!r?.querySelector('.bp-items__tool'), picture: !!r?.querySelector('.shardthumb img'), text: r?.textContent?.slice(0, 60) ?? '' } })
  console.log(`${size.name}: bag prize row ${JSON.stringify(bagRow)}`)
  if (!bagRow.row || bagRow.rocket || !bagRow.picture) problems.push(`${size.name}: bag prize row ${JSON.stringify(bagRow)}`)
  await shot('pod-6-bag-prize-row')
  await page.keyboard.press('Escape')
  await ctx.close()
}
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('all shown')
