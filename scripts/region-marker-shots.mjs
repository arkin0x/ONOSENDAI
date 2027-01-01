/**
 * region-marker-shots.mjs - the Region Marker on screen (owner's rulings, 2026-12-27/28; ?marker=N, a preview or
 * localhost only): in hand and on the hotbar, the card PLACE opens, the Marker standing where it was placed with the
 * chip above the status row, the chip's sheet, and the room's walls: NOW LEAVING from inside, NOW ENTERING from the
 * room next door, and the chip's glow on crossing in.
 *
 *   node scripts/region-marker-shots.mjs <app address> <out folder>
 *   Env: SIZES=360x800,390x844,915x412,1440x900 (the default)
 *
 * Each step checks what it shows (the hand drawn, the card open, the Marker standing and seen, the wall drawn with
 * its words, the crossing counted) and the run fails if one does not. Nothing reaches a relay: every other host is
 * refused and every socket is answered here (REQ with EOSE, EVENT with OK). A throwaway key; nothing is published.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?marker=3'
const OUT = process.argv[3] ?? '/tmp/region-marker-shots'
mkdirSync(OUT, { recursive: true })
const SIZES = (process.env.SIZES ? process.env.SIZES.split(',') : ['360x800', '390x844', '915x412', '1440x900'])
  .map((n) => { const [w, h] = n.split('x').map(Number); return { name: n, w, h, touch: !(w >= 1200 && h >= 700) } })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const lines = []
let failed = 0
const note = (ok, line) => { if (!ok) failed++; const l = `${ok ? 'ok  ' : 'FAIL'} ${line}`; console.log(l); lines.push(l) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const errors = []
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${size.name} page error: ${e.message}`) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (name) => {
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() }).catch(() => {})
    await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 180_000 })
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() }).catch(() => {})
  }
  await page.goto(URL)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const on = await page.evaluate(async () => (await import('/src/lib/marker/markerFlag.ts')).markerOn())
  note(on, `${size.name}: the switch is on`)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  if (!entered) { note(false, `${size.name}: TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(4000)

  // 1. In hand and on the hotbar: the granted Markers' slot chosen.
  const slot = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const inv = t.useTerrain.getState().inventory
    const at = inv.hotbar.indexOf(db.MARKER_ID)
    if (at >= 0) t.useTerrain.getState().selectSlot(at)
    return { at, held: db.markersOfTier(inv, 12) }
  })
  note(slot.at >= 0 && slot.held === 3, `${size.name}: the Marker's slot ${slot.at}, ${slot.held} Grid Markers held (and as many of every other size)`)
  await page.waitForTimeout(4000)
  const hand = await page.evaluate(() => [...document.querySelectorAll('.terrain-held--marker')].some((e) => getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length > 0 && e.querySelector('canvas')))
  note(hand, `${size.name}: in hand`)
  await shot('1-held')
  const bar = page.locator('.terrain-hotbar').first()
  if (await bar.count()) await bar.screenshot({ path: `${OUT}/${size.name}-2-hotbar.png` }).catch(() => {})

  // 2. PLACE: two cells ahead on the floor (four on a desktop, whose view starts closer), as the terrain's PLACE does (store/useTerrain.ts -> beginMarkerPlacing).
  const begun = await page.evaluate(async (ahead) => {
    const t = await import('/src/store/useTerrain.ts')
    const m = await import('/src/store/useMarkers.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const s = t.terrainSession
    const w = t.offsetOf(s, t.headNow())
    const f = walkLookDirection().forward
    const len = Math.hypot(f.x, f.z) || 1
    const fx = len > 0.05 ? f.x / len : 1, fz = len > 0.05 ? f.z / len : 0
    const x = Math.round(w[0] + fx * ahead), y = w[1] - 1, z = Math.round(w[2] + fz * ahead)
    const o = s.world.origin
    return m.beginMarkerPlacing({ x: o.x + BigInt(x), y: o.y + BigInt(y), z: o.z + BigInt(z) }, s.plane, t.headNow(), db.markersHeld(t.useTerrain.getState().inventory)) ?? 'open'
  }, size.touch ? 2 : 4)
  await page.waitForTimeout(800)
  const card = page.locator('.markerplace')
  note(begun === 'open' && (await card.count()) === 1, `${size.name}: the card ${begun}`)
  await page.locator('.markerform__title').fill('Quiet Stacks').catch(() => {})
  await page.locator('.markerform__desc').fill('Old servers, kept warm.\nWalk in slowly.').catch(() => {})
  await page.waitForTimeout(400)
  const clear = await page.evaluate(() => {
    const c = document.querySelector('.markerplace')?.getBoundingClientRect()
    const keys = [...document.querySelectorAll('.walkside .touchpad__key')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect())
    return !!c && c.top >= 0 && keys.every((k) => k.right <= c.left || k.left >= c.right || k.bottom <= c.top || k.top >= c.bottom)
  })
  note(clear, `${size.name}: the card stands clear of JUMP and DOWN, all on screen`)
  await shot('3-place-card')
  await page.locator('.markerform__go').click().catch(() => {})
  const seen = await page.evaluate(async () => {
    const m = await import('/src/store/useMarkers.ts')
    for (let i = 0; i < 600 && !m.useMarkers.getState().seen; i++) await new Promise((r) => setTimeout(r, 100))
    const s = m.useMarkers.getState()
    return { title: s.seen?.title ?? null, standing: s.standing.length, card: !!document.querySelector('.markerplace') }
  })
  note(seen.title === 'Quiet Stacks' && seen.standing === 1 && !seen.card, `${size.name}: placed ${JSON.stringify(seen)}`)
  await page.evaluate(async () => { (await import('/src/lib/walkLook.ts')).walkLookBy(0, 14) })
  await page.waitForTimeout(3000)
  const chip = await page.evaluate(() => { const c = document.querySelector('.statchip--marker'); return c ? c.textContent : null })
  note(chip === 'QUIET STACKS', `${size.name}: the chip says ${JSON.stringify(chip)}`)
  await shot('4-placed')

  // 3. The chip's sheet.
  await page.locator('.statchip--marker').click().catch(() => {})
  await page.waitForTimeout(800)
  note((await page.locator('.markersheet').count()) === 1, `${size.name}: the sheet opens`)
  await shot('5-sheet')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)

  // 4. The walls: out of TERRAIN, walking, a few gibsons inside the room's face (one that is no h13 line), facing it.
  const room = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const m = await import('/src/store/useMarkers.ts')
    const at = m.useMarkers.getState().seen.at
    await t.useTerrain.getState().exit()
    const B = { x: (at.x >> 12n) << 12n, y: (at.y >> 12n) << 12n, z: (at.z >> 12n) << 12n }
    const side = ((B.x >> 12n) & 1n) === 0n ? 1 : -1
    const face = side > 0 ? B.x + 4096n : B.x
    return { bx: String(B.x), by: String(B.y), bz: String(B.z), side, face: String(face) }
  })
  const stand = (dx, facing) => page.evaluate(async ([r, dx, facing]) => {
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const p = { x: BigInt(r.face) + BigInt(dx), y: BigInt(r.by) + 2048n, z: BigInt(r.bz) + 2048n }
    useCyberspace.setState({ position: { ...p }, cursor: { ...p }, anchor: { ...p } })
    if (!useCyberspace.getState().walking) (await import('/src/store/padMode.ts')).enterWalk({ noFall: true })
    ;(await import('/src/lib/walkLook.ts')).faceWalkToward({ x: facing, y: 0.12, z: 0.35 })
  }, [room, dx, facing])
  const wall = () => page.evaluate(async () => {
    const w = window.__scene?.getObjectByName('region-marker-wall')
    const s = (await import('/src/store/useMarkers.ts')).useMarkers.getState()
    return { drawn: !!w && w.visible, counts: w ? [...w.material.uniforms.uCount.value] : [], seen: s.seen?.title ?? null, crossed: s.crossed, next: Object.values(s.next).filter(Boolean) }
  })
  await stand(-room.side * 6, room.side)
  await page.waitForTimeout(7000)
  const inside = await wall()
  note(inside.drawn && inside.seen === 'Quiet Stacks', `${size.name}: inside ${JSON.stringify(inside)}`)
  await shot('6-walls-leaving')

  // 5. From the room next door, facing back in: NOW ENTERING, from the read of the rooms beside you.
  await stand(room.side * 6, -room.side)
  const outside = await page.evaluate(async () => {
    const m = await import('/src/store/useMarkers.ts')
    for (let i = 0; i < 900 && !Object.values(m.useMarkers.getState().next).some(Boolean); i++) await new Promise((r) => setTimeout(r, 100))
    return Object.values(m.useMarkers.getState().next).filter(Boolean)
  })
  await page.waitForTimeout(2500)
  const out = await wall()
  note(outside.includes('Quiet Stacks') && out.drawn && out.seen === null, `${size.name}: next door ${JSON.stringify(out)}`)
  await shot('7-walls-entering')

  // 6. Crossing in: the chip comes back and glows, once.
  const before = out.crossed
  await stand(-room.side * 3, room.side)
  const crossed = await page.evaluate(async (before) => {
    const m = await import('/src/store/useMarkers.ts')
    for (let i = 0; i < 600 && m.useMarkers.getState().crossed === before; i++) await new Promise((r) => setTimeout(r, 50))
    return m.useMarkers.getState().crossed - before
  }, before)
  await page.waitForTimeout(250)
  const glow = await page.evaluate(() => !!document.querySelector('.statchip--marker.is-crossed'))
  note(crossed === 1 && glow, `${size.name}: crossing in counted ${crossed}, chip glowing ${glow}`)
  await shot('8-crossed-in')
  await page.waitForTimeout(4000)
  note((await wall()).crossed - before === 1, `${size.name}: once per crossing`)

  if (errors.length) note(false, `${size.name}: page errors: ${[...new Set(errors)].join('; ')}`)
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
