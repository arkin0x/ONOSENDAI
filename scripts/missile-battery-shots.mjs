/**
 * missile-battery-shots.mjs: the Missile Battery's blueprint card (owner, 2026-12-18: "4 missile blueprint builds
 * adjacent in a bundle of four ... 400 missiles in one smash"; DECK-0010 §8.13) on screen, at a phone (390x844) and a
 * desktop (1440x900): granted by the game's own check once the Missile's blueprint is held, its row in the bag's
 * BLUEPRINTS just after the Missile's (tools first), with PRIZE 400 Missiles and REQUIRES The Swarm Pod, and its
 * EXAMINE sheet with the four darts' pictures.
 *
 * Nothing reaches a relay: every non-localhost request is refused and every socket is answered here; LOCAL is set
 * before load. Nothing is published.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/missile-battery-shots.mjs [http://localhost:5391/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5391/'
const OUT = process.argv[3] ?? '/tmp/missile-battery-shots'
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

  // 1. The Missile's blueprint, then the grant check for the Battery's: due because the Missile's is held.
  const granted = await page.evaluate(async (pk) => {
    const { useBlueprints } = await import('/src/store/useBlueprints.ts')
    await useBlueprints.getState().load(pk)
    const g = await import('/src/lib/blueprint/gameBlueprint.ts')
    const { FROSTSHALE } = await import('/src/lib/blueprint/recipes.ts')
    const { readRecord } = await import('/src/lib/blueprint/format.ts')
    const before = g.giftDue(g.BATTERY_GIFT, pk, { [FROSTSHALE]: 1 })
    const missile = await g.grantGiftIfDue(g.MISSILE_GIFT, pk, { [FROSTSHALE]: 1 })
    const battery = await g.grantGiftIfDue(g.BATTERY_GIFT, pk, {})
    const card = useBlueprints.getState().cards.find((c) => c.rowKey === `${pk}/${g.BATTERY_GIFT.cardId}`)
    const v = card && readRecord(card.record)
    return { before, missile, battery, reveal: v?.sheet.prize.reveal, views: v ? Object.keys(v.views).sort() : [], rowKey: `${pk}/${g.BATTERY_GIFT.cardId}`, missileKey: `${pk}/${g.MISSILE_GIFT.cardId}` }
  }, pk)
  console.log(`${size.name} granted: ${JSON.stringify(granted)}`)
  if (granted.before || !granted.missile || !granted.battery || granted.reveal !== 'render' || granted.views.length !== 4) problems.push(`${size.name}: grant ${JSON.stringify(granted)}`)

  // 2. Its row in the bag's BLUEPRINTS, then its EXAMINE sheet.
  await page.evaluate(async (rowKey) => { (await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: rowKey }) }, granted.rowKey)
  await page.waitForTimeout(1200)
  await page.evaluate(async (rowKey) => {
    const tab = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*BLUEPRINTS\s*$/.test(b.textContent ?? ''))
    if (!document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)) tab?.click()
    await new Promise((r) => setTimeout(r, 800))
    const held = [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*OBTAINED/.test(b.textContent ?? ''))
    if (!document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)) held?.click()
    await new Promise((r) => setTimeout(r, 800))
    document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)?.scrollIntoView({ block: 'center' })
  }, granted.rowKey)
  await page.waitForTimeout(1500)
  await shot('battery-1-blueprints-row')
  const said = await page.evaluate(async ([rowKey, missileKey]) => {
    const keys = [...document.querySelectorAll('li[data-blueprint]')].map((li) => li.getAttribute('data-blueprint'))
    const row = document.querySelector(`li[data-blueprint="${CSS.escape(rowKey)}"]`)
    if (!row) return { err: 'no row', keys }
    const sets = [...row.querySelectorAll('.bp-items__set')].map((e) => e.textContent.replace(/^ · /, ''))
    const order = { missile: keys.indexOf(missileKey), battery: keys.indexOf(rowKey) }
    let ex = [...row.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? ''))
    if (!ex) { [...row.querySelectorAll('button')].find((b) => /ACTIONS/.test(b.textContent ?? ''))?.click(); await new Promise((r) => setTimeout(r, 500)); ex = [...document.querySelectorAll('button')].find((b) => /^\s*EXAMINE\s*$/.test(b.textContent ?? '')) }
    if (!ex) return { err: 'no EXAMINE', sets, order }
    ex.click()
    return { sets, order, title: row.textContent.slice(0, 80) }
  }, [granted.rowKey, granted.missileKey])
  await page.waitForTimeout(2500)
  const sheet = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.bp-ex__settings > div')].map((d) => d.textContent), pics: document.querySelectorAll('.bp-ex__pic').length }))
  console.log(`${size.name} battery: row ${JSON.stringify(said)} sheet ${JSON.stringify(sheet)}`)
  if (said.err) problems.push(`${size.name}: ${said.err}`)
  if (said.order && said.order.battery !== said.order.missile + 1) problems.push(`${size.name}: battery row not just after the missile's ${JSON.stringify(said.order)}`)
  if (!(said.sets ?? []).includes('REQUIRES The Swarm Pod')) problems.push(`${size.name}: battery row has no REQUIRES`)
  if (!(said.sets ?? []).some((s) => /400 Missiles/.test(s))) problems.push(`${size.name}: battery row has no 400 Missiles`)
  if (sheet.pics < 4) problems.push(`${size.name}: EXAMINE shows ${sheet.pics} pictures`)
  if (!sheet.rows.includes('REQUIRESThe Swarm Pod')) problems.push(`${size.name}: EXAMINE has no REQUIRES`)
  await shot('battery-2-examine')
  // The pictures sit lower on the sheet: scrolled to them too.
  const scrolled = await page.evaluate(() => { const f = document.querySelector('.bp-ex__frames'); if (!f) return false; f.scrollIntoView({ block: 'center' }); return true })
  if (scrolled) { await page.waitForTimeout(600); await shot('battery-3-examine-pictures') }
  await page.keyboard.press('Escape')
  await ctx.close()
}
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('all shown')
