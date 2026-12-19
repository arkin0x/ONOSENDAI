/**
 * well-modal-layout.mjs: the gravity well's placing card (hud/WellPlaceCard.tsx) on a phone (owner, 2026-12-19: "when
 * you hit place, the gravity well modal appears and when you let go of place, you end up hitting the gravity well modal
 * confirmation button, so you don't get to choose anything and it places immediately").
 *
 * Opens TERRAIN in a browser with Singularity cores in hand, and at each size:
 * - presses the hotbar tools' PLACE with a real finger (a touch held down), opens the card while it is down (as PLACE's
 *   pointerdown does: the card's aim set), then lifts the finger. The card must still be open and nothing placed: the
 *   lift's click never reaches the card (hooks/usePressGuard.ts useFreshPress).
 * - measures the card's buttons: none of them, its PLACE above all, may stand over the tools' PLACE.
 * - taps the card's 1X then PLACE with a fresh finger: the fresh press works (the choice is lit, PLACE answers).
 * Nothing reaches a relay: every socket is answered here, every other origin refused.
 *
 * Usage: start the dev server (npx vite --port 5297), then
 *   node scripts/well-modal-layout.mjs [http://localhost:5297/]
 * With SHOTS=<dir>, a screenshot of the open card at each size is saved there. Exit 1 on any failure.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5297/'
const SHOTS = process.env.SHOTS
const ONLY = process.env.ONLY
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '360x740', w: 360, h: 740, touch: true },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '667x375', w: 667, h: 375, touch: true },
  { name: '568x320', w: 568, h: 320, touch: true },
  { name: '820x1180', w: 820, h: 1180, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
].filter((z) => !ONLY || ONLY.split(',').includes(z.name))

const rectOf = (sel) => {
  const e = document.querySelector(sel)
  if (!e || getComputedStyle(e).visibility === 'hidden') return null
  const r = e.getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null
}
const meets = (a, b) => !!a && !!b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
const fmt = (r) => r ? `${Math.round(r.l)},${Math.round(r.t)} to ${Math.round(r.r)},${Math.round(r.b)}` : 'none'

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(3500)
  // This new account's tutorial chip (START, LATER) is out of the way, as for anyone past the tour: on a phone on its side
  // it stands over the card, which is a matter of its own.
  await page.addStyleTag({ content: '.tutorialtoast { display: none !important; }' })
  // Singularity cores in the chosen slot, 32 of them, so every step (1 to 32) is offered.
  const giveCores = () => page.evaluate(async () => {
    const m = await import('/src/store/useTerrain.ts')
    const { CORE_BLOCK } = await import('/src/lib/gravityWell/wellRules.ts')
    const inv = m.useTerrain.getState().inventory
    m.useTerrain.setState({ inventory: { ...inv, hotbar: [CORE_BLOCK, ...inv.hotbar.slice(1)], counts: { ...inv.counts, [CORE_BLOCK]: 32 }, slot: 0 } })
  })
  await giveCores()
  await page.waitForTimeout(600)
  // The card's aim, as PLACE's pointerdown leaves it: a cell just ahead of where you stand.
  const openCard = () => page.evaluate(async () => {
    const g = await import('/src/store/useGravityWells.ts')
    const t = await import('/src/store/useTerrain.ts')
    const head = t.headNow()
    g.useGravityWells.setState({ placing: { at: { x: head.x, y: head.y, z: head.z + 3n }, plane: 0 } })
  })
  const placingNow = () => page.evaluate(async () => (await import('/src/store/useGravityWells.ts')).useGravityWells.getState().placing !== null)
  // Whether the card's PLACE ran: it either placed (the card shut) or said why not (the refusal line).
  const placeRan = async () => !(await placingNow()) || (await page.locator('.wellplace__refusal').count()) > 0
  const label = size.name
  const toolPlace = await page.evaluate(`(${rectOf.toString()})('.terrain-act--place')`)
  if (size.touch) {
    if (!toolPlace) { bad++; console.log(`${label}: no PLACE in the tools`); await ctx.close(); continue }
    // A finger down on the tools' PLACE, the card opened under it, then the finger lifted.
    const cdp = await ctx.newCDPSession(page)
    const x = (toolPlace.l + toolPlace.r) / 2, y = (toolPlace.t + toolPlace.b) / 2
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
    await page.waitForTimeout(60)
    await openCard()
    await page.waitForSelector('.wellplace', { timeout: 5000 })
    await page.waitForTimeout(120)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(600)
    if (await placeRan()) {
      bad++; console.log(`${label}: FAIL the finger that opened the card pressed its PLACE on lifting`)
      // Open again for the measures below.
      await page.evaluate(async () => (await import('/src/store/useGravityWells.ts')).cancelWellPlacing())
      await giveCores()
      await openCard()
      await page.waitForSelector('.wellplace', { timeout: 5000 })
      await page.waitForTimeout(400)
    } else console.log(`${label}: the lift of the finger that opened the card pressed nothing`)
  } else {
    await openCard()
    await page.waitForSelector('.wellplace', { timeout: 5000 })
    await page.waitForTimeout(400)
  }
  const card = await page.evaluate(`(${rectOf.toString()})('.wellplace')`)
  const confirm = await page.evaluate(`(${rectOf.toString()})('.wellplace__place')`)
  const buttons = await page.evaluate(() => [...document.querySelectorAll('.wellplace button')].map((e) => { const r = e.getBoundingClientRect(); return { name: e.getAttribute('aria-label') || e.textContent.trim(), l: r.left, t: r.top, r: r.right, b: r.bottom } }))
  console.log(`${label}: tools' PLACE ${fmt(toolPlace)}; card ${fmt(card)}; card's PLACE ${fmt(confirm)}`)
  if (!confirm) { bad++; console.log(`${label}: no PLACE on the card`) }
  if (card && (card.t < 0 || card.b > size.h || card.l < 0 || card.r > size.w)) { bad++; console.log(`${label}: the card runs off the screen`) }
  if (toolPlace) {
    if (meets(confirm, toolPlace)) { bad++; console.log(`${label}: FAIL the card's PLACE stands over the tools' PLACE`) }
    const over = buttons.filter((b) => meets(b, toolPlace)).map((b) => b.name)
    if (over.length) { bad++; console.log(`${label}: FAIL over the tools' PLACE: ${over.join(', ')}`) }
    else console.log(`${label}: none of the card's ${buttons.length} buttons stand over the tools' PLACE`)
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/well-modal-${size.name}.png` })
  // A fresh press works: 2X lit, then PLACE answers (placed, or a reason).
  const two = page.locator('.wellplace button[aria-label="Strength 2"]')
  if (size.touch) await two.tap(); else await two.click()
  await page.waitForTimeout(200)
  if ((await two.getAttribute('aria-pressed')) !== 'true') { bad++; console.log(`${label}: FAIL a fresh tap on 2X did not choose it`) }
  else console.log(`${label}: a fresh tap on 2X chose it`)
  const placeBtn = page.locator('.wellplace__place')
  if (size.touch) await placeBtn.tap(); else await placeBtn.click()
  await page.waitForTimeout(600)
  if (!(await placeRan())) { bad++; console.log(`${label}: FAIL a fresh tap on the card's PLACE did nothing`) }
  else console.log(`${label}: a fresh tap on the card's PLACE answered`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'all clear')
process.exit(bad ? 1 : 0)
