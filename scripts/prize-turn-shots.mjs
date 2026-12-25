/**
 * prize-turn-shots.mjs: the prizes that had only a flat icon on their tap card and in the bag's prize row (owner,
 * 2026-12-25: "missile battery is missing its 3D graphic"), each with its model: the Missile Battery's own, the
 * missiles' dart, Salvage I, II and III, the Sailfin, the Voidsiren and the Compiler. At a phone (412 by 915) and a
 * desktop (1440 by 900). The Skiff is never shown.
 *
 * Shots per screen: card-<prize> (the tap card), bag-built (the bag's BUILT rows), and battery-card-<view>.webp, the
 * four pictures the Missile Battery's blueprint card is drawn with.
 * With FLAT=1 nothing is checked: for pictures of the app before this change.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket is answered here (a REQ ends at
 * once, an EVENT is refused); LOCAL is set before load; the key is a throwaway. Nothing is placed or published.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/prize-turn-shots.mjs [http://localhost:5391/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5391/'
const OUT = process.argv[3] ?? '/tmp/prize-turn-shots'
const FLAT = process.env.FLAT === '1'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]
const problems = []
let sent = 0
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: size.touch ? 2 : 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked'])) } }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 120000 }); console.log(`${size.name}: ${name}`) }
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
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(3500)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })

  // Each prize waiting, as a smash leaves it: named and made as the game's own are.
  const toys = await page.evaluate(async (pk) => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    await useBlueprints.getState().load(pk)
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const { SAILFIN } = await import('/src/lib/ships/shipDef.ts')
    const gifts = [
      ['battery', g.BATTERY_GIFT], ['missiles', g.MISSILE_GIFT], ['salvage-1', g.SALVAGE_GIFTS[0]], ['salvage-2', g.SALVAGE_GIFTS[1]], ['salvage-3', g.SALVAGE_GIFTS[2]],
      ['sailfin', g.SHIP_GIFTS.find((x) => x.prize.ship === SAILFIN.id)], ['voidsiren', g.VOIDSIREN_GIFT], ['compiler', g.COMPILER_GIFT],
    ].filter(([, gift]) => gift)
    const now = Math.floor(Date.now() / 1000)
    const rows = gifts.map(([tag, gift], i) => ({
      rowKey: `${pk}/${gift.lookup}/game/${Date.now()}-shot/${i}`, owner: pk, prize: gift.prize, name: gift.title, maker: 'game', lookup: gift.lookup,
      at: { x: String(1000 + i), y: '1000', z: '1000', plane: 0 }, made: now - i * 60,
    }))
    useBlueprints.getState().addToys(rows)
    return gifts.map(([tag], i) => ({ tag, rowKey: rows[i].rowKey }))
  }, pk)
  console.log(`${size.name}: prizes ${toys.map((t) => t.tag).join(' ')}`)

  // 1. Each prize's tap card.
  for (const { tag, rowKey } of toys) {
    await page.evaluate(async (k) => { (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(k) }, rowKey)
    // Its model is read or made on first use, then drawn on the cards' one canvas.
    for (let i = 0; i < 40; i++) { if (await page.evaluate(() => !!document.querySelector('.prize-card__spin canvas'))) break; await page.waitForTimeout(500) }
    await page.waitForTimeout(3500)
    const card = await page.evaluate(() => ({ card: !!document.querySelector('.prize-card'), name: document.querySelector('.prize-card h2')?.textContent ?? '', turns: !!document.querySelector('.prize-card__spin canvas'), flat: !!document.querySelector('.prize-card__spin svg, .prize-card__spin img') }))
    console.log(`${size.name}: card ${tag} ${JSON.stringify(card)}`)
    if (!FLAT && (!card.card || !card.turns || card.flat)) problems.push(`${size.name}: card ${tag} ${JSON.stringify(card)}`)
    await shot(`card-${tag}`)
    await page.evaluate(async () => { (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(null) })
    await page.waitForTimeout(500)
  }

  // 2. The bag's BUILT: every prize's row with its picture.
  await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints') })
  await page.waitForTimeout(1200)
  await page.evaluate(async () => {
    const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
    if (!document.querySelector('.bp-items__row--prize')) tab?.click()
    await new Promise((r) => setTimeout(r, 800))
    const built = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BUILT/.test(b.textContent ?? ''))
    if (!document.querySelector('.bp-items__row--prize')) built?.click()
    await new Promise((r) => setTimeout(r, 800))
  })
  const rowsNow = () => page.evaluate(() => [...document.querySelectorAll('.bp-items__row--prize')].map((r) => ({ name: r.querySelector('.item__name')?.textContent ?? '', picture: !!r.querySelector('.shardthumb img'), flat: !!r.querySelector('.bp-items__tool, .terrain-kind__salvage-art') })))
  // The pictures come from the one thumbnail canvas (scene/ThumbStage), each as its row comes into sight: the list is
  // walked a row at a time, each waited for, up to a minute on a software renderer.
  await shot('bag-built')
  const count = await page.evaluate(() => document.querySelectorAll('.bp-items__row--prize').length)
  let shots = 1
  for (let i = 0; i < count; i++) {
    const below = await page.evaluate((i) => { const r = document.querySelectorAll('.bp-items__row--prize')[i]; const b = r.getBoundingClientRect(); const out = b.bottom > window.innerHeight - 8; if (out) r.scrollIntoView({ block: 'end' }); return out }, i)
    for (let k = 0; k < 120 && !FLAT; k++) { if (await page.evaluate((i) => !!document.querySelectorAll('.bp-items__row--prize')[i]?.querySelector('.shardthumb img'), i)) break; await page.waitForTimeout(500) }
    if (below && (i === count - 1 || i % 3 === 2)) { await page.waitForTimeout(800); await shot(`bag-built-${++shots}`) }
  }
  const rows = await rowsNow()
  console.log(`${size.name}: bag rows ${JSON.stringify(rows)}`)
  if (!FLAT && (rows.length < toys.length || rows.some((r) => !r.picture || r.flat))) problems.push(`${size.name}: bag rows ${JSON.stringify(rows)}`)
  await page.keyboard.press('Escape')

  // 3. The four pictures the Missile Battery's blueprint card is drawn with.
  if (!FLAT) {
    const views = await page.evaluate(async () => (await (await import('/src/lib/blueprint/gameBlueprint.ts')).BATTERY_GIFT.draw()))
    const got = Object.keys(views).sort()
    console.log(`${size.name}: battery card pictures ${got.join(' ')}`)
    if (got.length !== 4) problems.push(`${size.name}: battery card pictures ${got.join(' ') || 'none'}`)
    for (const [v, uri] of Object.entries(views)) { const m = /^data:image\/(\w+);base64,(.*)$/.exec(uri); if (m) writeFileSync(`${OUT}/${size.name}-battery-card-${v}.${m[1]}`, Buffer.from(m[2], 'base64')) }
  }
  await ctx.close()
}
await browser.close()
console.log(`events refused: ${sent}`)
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('ALL GOOD')
