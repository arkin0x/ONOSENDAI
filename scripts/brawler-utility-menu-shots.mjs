/**
 * brawler-utility-menu-shots.mjs: the Brawler's two seat menus after the slice 1 merge (owner, 2026-12-29), on a device
 * with nothing set up but `?ship=1&swarm=1` (preview grants):
 *   hardpoint-open-merged   HARDPOINT tapped: BACK in its place, LAUNCH to its left, FIRE down in UTILITY's slot
 *   wp-utility-open         UTILITY tapped: BACK in its place, GATHER to its left, ULTRASURVEY up in HARDPOINT's slot,
 *                           WORK PAD up and to the left
 * At 360x780, 390x844, 412x915, 1500x1560 and 1440x900 (SHOT_SCREEN picks some). Each open menu is checked: its
 * buttons all on screen, none over another, none over JUMP, DOWN, the throttle or the hotbar; then BACK, Esc and a tap
 * elsewhere each fold it. In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 *
 * Usage: start the dev server, then node scripts/brawler-utility-menu-shots.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-menu-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '360x780', viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1500x1560', viewport: { width: 1500, height: 1560 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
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
  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 7000))
    return `${(await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'}`
  })
  check(name, 'seated in the Brawler', sat.startsWith('brawler'), sat)
  await dismiss()
  await page.evaluate(() => { new MutationObserver(() => document.querySelector('.bp-unlock__close')?.click()).observe(document.body, { childList: true, subtree: true }) })
  const shot = async (file) => { await page.screenshot({ path: `${OUT}/${file}-${name}.png`, timeout: 90000 }) }
  const tapOn = async (sel) => {
    const l = page.locator(sel).first()
    try { if (opts.hasTouch) await l.tap({ timeout: 20000 }); else await l.click({ timeout: 20000 }) } catch { check(name, `${sel} takes a tap where it stands`, false) }
  }
  const menus = () => page.evaluate(async () => ({ hardpoint: (await import('/src/store/useSeatWeapon.ts')).useWeaponMenu.getState().open, utility: (await import('/src/store/useSeatUtility.ts')).useUtilityMenu.getState().open }))
  // The cluster's buttons as seen, and whether any sits on another, off screen, or on JUMP, DOWN, the throttle or the hotbar.
  const layout = () => page.evaluate(() => {
    const shown = (e) => e.getClientRects().length && getComputedStyle(e).opacity !== '0' && getComputedStyle(e).visibility !== 'hidden'
    const vis = [...document.querySelectorAll('.terrain-tools--weapon button')].filter(shown)
    const boxes = vis.map((b) => { const r = b.getBoundingClientRect(); return { w: (b.textContent ?? '').trim(), l: r.left, t: r.top, r: r.right, b: r.bottom } })
    const over = []
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j]
      if (a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1) over.push(`${a.w}/${c.w}`)
    }
    const off = boxes.filter((x) => x.l < 0 || x.t < 0 || x.r > innerWidth || x.b > innerHeight).map((x) => x.w)
    // The throttle as drawn (its plate; the lever's box is wider than what it draws), the desktop chip, the hotbar, JUMP, DOWN.
    const others = [...document.querySelectorAll('.ship-throttle__plate, .terrain-shipkeys, .terrain-hotbar, .hotbar, .touchpad__key--jump, .touchpad__key--down')].filter(shown).map((e) => ({ c: String(e.className).split(' ')[0], r: e.getBoundingClientRect() }))
    const onOthers = []
    for (const x of boxes) for (const o of others) if (x.l < o.r.right - 1 && o.r.left < x.r - 1 && x.t < o.r.bottom - 1 && o.r.top < x.b - 1) onOthers.push(`${x.w}/${o.c}`)
    const style = vis.map((b) => { const cs = getComputedStyle(b); return `${(b.textContent ?? '').trim()}: line ${cs.getPropertyValue('--terrain-line').trim()} colour ${cs.color}` })
    return { words: boxes.map((x) => x.w), over, off, onOthers, others: others.map((o) => o.c), style }
  })
  const allFine = (lay) => lay.over.length === 0 && lay.off.length === 0 && lay.onOthers.length === 0

  // HARDPOINT open: BACK, LAUNCH left, FIRE down; UTILITY hidden.
  await tapOn('.terrain-tools--weapon .terrain-act--weapon:not(.terrain-act--utility)')
  await page.waitForTimeout(1200)
  // The picture first: it draws a frame, so the slide-outs have ended when they are measured.
  await shot('hardpoint-open-merged')
  await page.waitForTimeout(300)
  let lay = await layout()
  console.log(`[${name}] hardpoint: ${JSON.stringify(lay)}`)
  check(name, 'HARDPOINT open: BACK, LAUNCH, FIRE; UTILITY hidden', (await menus()).hardpoint && lay.words.some((w) => w.startsWith('BACK')) && lay.words.some((w) => w.startsWith('LAUNCH')) && lay.words.some((w) => w.startsWith('FIRE')) && !lay.words.some((w) => w.startsWith('UTILITY')), JSON.stringify(lay.words))
  check(name, 'HARDPOINT open: nothing overlaps, all on screen', allFine(lay), JSON.stringify(lay))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  check(name, 'Esc folds HARDPOINT', !(await menus()).hardpoint)

  // UTILITY open: BACK, GATHER left, ULTRASURVEY up, WORK PAD up-left; HARDPOINT hidden.
  await tapOn('.terrain-tools--weapon .terrain-act--utility')
  await page.waitForTimeout(1200)
  await shot('wp-utility-open')
  await page.waitForTimeout(300)
  lay = await layout()
  console.log(`[${name}] utility: ${JSON.stringify(lay)}`)
  check(name, 'UTILITY open: BACK, GATHER, ULTRASURVEY, WORK PAD; HARDPOINT hidden', (await menus()).utility && ['BACK', 'GATHER', 'ULTRASURVEY', 'WORK PAD'].every((x) => lay.words.some((w) => w.startsWith(x))) && !lay.words.some((w) => w.startsWith('HARDPOINT')), JSON.stringify(lay.words))
  check(name, 'UTILITY open: nothing overlaps, all on screen', allFine(lay), JSON.stringify(lay))
  const icon = await page.evaluate(() => !!document.querySelector('.terrain-act--ultra svg.lucide-satellite-dish'))
  check(name, 'ULTRASURVEY wears satellite-dish', icon)
  // BACK folds it.
  await tapOn('.terrain-tools--weapon .terrain-act--utility')
  await page.waitForTimeout(500)
  check(name, 'BACK folds UTILITY', !(await menus()).utility)
  // A tap elsewhere folds it.
  await tapOn('.terrain-tools--weapon .terrain-act--utility')
  await page.waitForTimeout(500)
  const vp = opts.viewport
  if (opts.hasTouch) await page.touchscreen.tap(vp.width / 2, vp.height * 0.3); else await page.mouse.click(vp.width / 2, vp.height * 0.3)
  await page.waitForTimeout(500)
  check(name, 'a tap elsewhere folds UTILITY', !(await menus()).utility)
  await page.keyboard.press('Escape').catch(() => undefined)
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
