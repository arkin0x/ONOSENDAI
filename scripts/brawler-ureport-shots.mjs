/**
 * brawler-ureport-shots.mjs: the ULTRASURVEY report (owner, 2026-12-29) on a device with nothing set up but
 * `?ship=1&swarm=1` (preview grants), seated in the Brawler:
 *   ureport-h-partial   a few chunks surveyed, then H (a phone: a tap on ULTRASURVEY): the report with the rest dark
 *   ureport-after       an ULTRASURVEY held to the end: the report opens by itself once its surveys land
 *   ureport-find-card   a FIND tapped: its chunk's field card, with BACK (then BACK, checked: the report again)
 * Two Glowcores are set into two chunks round the ship, so the report has FINDS to list. In LOCAL with a throwaway key;
 * every socket is answered here, so nothing reaches a relay. SHOT_SCREEN picks screens (390x844, 412x915, 1440x900).
 *
 * Usage: start the dev server, then node scripts/brawler-ureport-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-ureport-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || process.env.SHOT_SCREEN.split(',').includes(x.name))) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&swarm=1`)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(4000)
  const dismiss = () => page.evaluate(() => {
    for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
    for (let i = 0; i < 6; i++) document.querySelector('.bp-unlock__close')?.click()
  })
  await dismiss()
  await page.evaluate(() => { new MutationObserver(() => document.querySelector('.bp-unlock__close')?.click()).observe(document.body, { childList: true, subtree: true }) })
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/ureport-${what}-${name}.png`, timeout: 90000 }) }
  // A software renderer can be too slow for the tap's own checks: then the same press, sent to the button directly.
  const tap = async (loc) => {
    try { if (opts.hasTouch) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 }) }
    catch { console.log(`[${name}] (slow page: the press sent to the button directly)`); for (const t of ['pointerdown', 'pointerup', 'click']) await loc.dispatchEvent(t, { pointerId: 1, pointerType: opts.hasTouch ? 'touch' : 'mouse', isPrimary: true, bubbles: true }) }
  }
  const state = () => page.evaluate(async () => { const s = (await import('/src/terrain/surveyCardState.ts')).useSurveyCard.getState(); return { open: s.open, report: s.report } })

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const s = (await import('/src/store/useShip.ts')).useShip
    if (s.getState().seated?.id === BRAWLER.id) return BRAWLER.id
    const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 7000))
    return `${s.getState().seated?.id ?? 'not seated'}`
  })
  check(name, 'seated in the Brawler', sat === 'brawler', sat)
  await dismiss()

  // A few chunks surveyed by hand: yours, the one above and two beside it.
  const few = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    const keys = [[0, 0, 0], [0, 1, 0], [1, 0, 0], [0, 0, -1]].map((o) => s.world.slotAtCs(at[0] + 32 * o[0], at[1] + 32 * o[1], at[2] + 32 * o[2])?.key).filter(Boolean)
    for (const k of keys) await t.useTerrain.getState().survey(k, { anyReach: true })
    return keys.filter((k) => s.surveyedKeys.has(k)).length
  })
  check(name, 'four chunks surveyed by hand', few === 4, `${few}`)
  await page.waitForTimeout(1500)

  // H (a phone: UTILITY, then a tap on ULTRASURVEY): the report, the rest dark.
  if (opts.hasTouch) {
    await tap(page.locator('.terrain-act--utility'))
    await page.waitForTimeout(500)
    await tap(page.locator('.terrain-act--ultra'))
  } else {
    await page.keyboard.press('KeyH')
  }
  await page.waitForSelector('.ureport', { timeout: 20000 }).catch(() => undefined)
  await page.waitForTimeout(1200)
  const partial = await page.evaluate(() => ({ lit: document.querySelectorAll('.ureport__tray .ureport-cube.is-lit').length, dark: document.querySelectorAll('.ureport__tray .ureport-cube.is-dark').length }))
  check(name, `${opts.hasTouch ? 'ULTRASURVEY tapped' : 'H'}: the report, four lit and the rest dark`, partial.lit === 4 && partial.dark === 23, JSON.stringify(partial))
  await shot('h-partial')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  check(name, 'Esc closed it', !(await state()).report)

  // ULTRASURVEY held to the end; then two Glowcores set into chunks round the ship, so there are FINDS (the open report counts again).
  await page.evaluate(async () => { (await import('/src/store/useSeatUtility.ts')).holdUltra() })
  await page.waitForTimeout(10600)
  for (let i = 0; i < 90 && !(await state()).report; i++) await page.waitForTimeout(500)
  const after = await state()
  check(name, 'the report opened by itself once the ULTRASURVEY finished', !!after.report && !after.open, JSON.stringify(after))
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, -1, 1]]) {
      const base = [Math.floor(at[0] / 32) * 32 + 32 * dx, Math.floor(at[1] / 32) * 32 + 32 * dy, Math.floor(at[2] / 32) * 32 + 32 * dz]
      s.world.setCs(base[0] + 9, base[1] + 6, base[2] + 12, 42)
    }
    s.version++
    t.useTerrain.setState({})
  })
  await page.waitForTimeout(2500)
  const full = await page.evaluate(() => ({ lit: document.querySelectorAll('.ureport__tray .ureport-cube.is-lit').length, finds: document.querySelectorAll('.ureport-find').length }))
  check(name, 'after: every chunk lit, FINDS listed one by one', full.lit === 27 && full.finds >= 2, JSON.stringify(full))
  await shot('after')

  // A FIND tapped: its chunk's card, with BACK; BACK: the report again.
  await tap(page.locator('.ureport-find__open').first())
  await page.waitForTimeout(1500)
  const card = await state()
  const backs = await page.locator('.survey-card__back').count()
  check(name, 'a FIND tapped: its chunk\'s card, BACK on it', !!card.open && !!card.report && backs === 1, JSON.stringify(card))
  await shot('find-card')
  await tap(page.locator('.survey-card__back'))
  await page.waitForTimeout(1500)
  const back = await state()
  check(name, 'BACK: the report again', !back.open && !!back.report && (await page.locator('.ureport').count()) === 1, JSON.stringify(back))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
