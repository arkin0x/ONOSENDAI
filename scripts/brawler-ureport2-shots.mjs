/**
 * brawler-ureport2-shots.mjs: the ULTRASURVEY report, round 2 (owner, 2026-12-29: "rare finds first and it summarizes
 * each one by block type ... tap it to open it up as an accordion"), seated in the Brawler on a device with nothing set
 * up but `?ship=1&swarm=1` (preview grants):
 *   ureport2-closed     after an ULTRASURVEY, with finds of several kinds set round the ship: FINDS first, one group per
 *                       kind, rarest first, every group closed; COMMON MATERIALS under them, flat
 *   ureport2-glowcore   the Glowcore group tapped open: one row per chunk holding it, with its cubes, counts and star
 * Then checked, not pictured: a Glowcore chunk tapped opens its card, and BACK is the report with Glowcore still open.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay. SHOT_SCREEN picks screens
 * (390x844, 1440x900).
 *
 * Usage: start the dev server, then node scripts/brawler-ureport2-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-ureport2-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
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
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/ureport2-${what}-${name}.png`, timeout: 90000 }) }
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

  // ULTRASURVEY held to the end: every chunk round you surveyed, and the report opens by itself.
  await page.evaluate(async () => { (await import('/src/store/useSeatUtility.ts')).holdUltra() })
  await page.waitForTimeout(10600)
  for (let i = 0; i < 90 && !(await state()).report; i++) await page.waitForTimeout(500)
  const after = await state()
  check(name, 'the report opened by itself once the ULTRASURVEY finished', !!after.report && !after.open, JSON.stringify(after))
  // Finds of several kinds set into chunks round the ship (the open report counts again): Glowcore in three chunks
  // (two in one), Cinderrock in two, Prismite in one, a Voidpearl in one.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession
    const at = t.offsetOf(s, t.headNow())
    const put = [
      [[1, 0, 0], 42, 2], [[-1, -1, 1], 42, 1], [[0, 1, -1], 42, 1],
      [[-1, 0, 0], 7, 3], [[1, 1, 1], 7, 1],
      [[0, -1, 0], 8, 2],
      [[1, -1, -1], 193, 1],
    ]
    for (const [[dx, dy, dz], id, n] of put) {
      const base = [Math.floor(at[0] / 32) * 32 + 32 * dx, Math.floor(at[1] / 32) * 32 + 32 * dy, Math.floor(at[2] / 32) * 32 + 32 * dz]
      for (let k = 0; k < n; k++) s.world.setCs(base[0] + 9 + 3 * k, base[1] + 6, base[2] + 12, id)
    }
    s.version++
    t.useTerrain.setState({})
  })
  await page.waitForTimeout(3000)
  const look = await page.evaluate(() => {
    const kinds = [...document.querySelectorAll('.ureport-group')].map((g) => Number(g.getAttribute('data-kind')))
    const heads = [...document.querySelectorAll('.ureport h3')].map((h) => h.firstElementChild?.textContent)
    const open = document.querySelectorAll('.ureport-group.is-open').length
    const glow = document.querySelector('.ureport-group[data-kind="42"]')
    return { kinds, heads, open, lit: document.querySelectorAll('.ureport__tray .ureport-cube.is-lit').length, glowChunks: glow ? glow.querySelectorAll('.ureport-find').length : 0, glowHead: glow?.querySelector('.ureport-group__head')?.textContent }
  })
  check(name, 'FINDS first, then COMMON MATERIALS', JSON.stringify(look.heads) === JSON.stringify(['FINDS', 'COMMON MATERIALS']), JSON.stringify(look.heads))
  check(name, 'one group per kind, Voidpearl over Glowcore over Cinderrock over Prismite, all closed', new Set(look.kinds).size === look.kinds.length && look.kinds.indexOf(193) >= 0 && look.kinds.indexOf(193) < look.kinds.indexOf(42) && look.kinds.indexOf(42) < look.kinds.indexOf(7) && look.kinds.indexOf(7) < look.kinds.indexOf(8) && look.open === 0, JSON.stringify(look))
  check(name, 'Glowcore: at least the three chunks set, one row each', look.glowChunks >= 3, look.glowHead ?? '')
  await page.locator('.ureport .survey-card__body').evaluate((b) => { b.scrollTop = 0 })
  await shot('closed')

  // Glowcore opened.
  const glowHead = page.locator('.ureport-group[data-kind="42"] .ureport-group__head')
  await tap(glowHead)
  // A software renderer draws the scene behind slowly, and the easing moves a frame at a time: wait for it to finish.
  await page.waitForFunction(() => {
    const body = document.querySelector('.ureport-group[data-kind="42"] .ureport-group__body')
    const list = body?.querySelector('.ureport-group__chunks')
    return !!body && !!list && Math.abs(body.getBoundingClientRect().height - list.getBoundingClientRect().height) < 1 && list.getBoundingClientRect().height > 60
  }, null, { timeout: 60000, polling: 250 }).catch(() => undefined)
  await page.waitForTimeout(500)
  const opened = await page.evaluate(() => {
    const g = document.querySelector('.ureport-group[data-kind="42"]')
    const body = g?.querySelector('.ureport-group__body')
    return { open: g?.classList.contains('is-open'), height: body ? Math.round(body.getBoundingClientRect().height) : 0, others: document.querySelectorAll('.ureport-group.is-open').length }
  })
  check(name, 'Glowcore opened, its rows shown, the rest still closed', !!opened.open && opened.height > 60 && opened.others === 1, JSON.stringify(opened))
  await shot('glowcore')

  // A Glowcore chunk tapped: its card, with BACK; BACK: the report with Glowcore still open.
  await tap(page.locator('.ureport-group[data-kind="42"] .ureport-find__open').first())
  await page.waitForTimeout(1500)
  const card = await state()
  check(name, 'a chunk tapped: its card, BACK on it', !!card.open && !!card.report && (await page.locator('.survey-card__back').count()) === 1, JSON.stringify(card))
  await tap(page.locator('.survey-card__back'))
  await page.waitForTimeout(1500)
  const back = await state()
  const still = await page.evaluate(() => document.querySelector('.ureport-group[data-kind="42"]')?.classList.contains('is-open') ?? false)
  check(name, 'BACK: the report, Glowcore still open', !back.open && !!back.report && still, JSON.stringify(back))
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
