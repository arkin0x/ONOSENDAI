/**
 * workshop-menu-kept-shots.mjs: the workshop's MENU stays how it was left (owner, 2026-12-25): the search, and a folder
 * folded under it, after MENU is closed and opened, after leaving the workshop and coming back, and after a reload.
 * At a phone held upright (412 by 915) and a desktop (1440 by 900).
 *
 * Shots per screen: 1-menu (as it opens), 2-searched, 3-folded (one folder folded under the search), 4-reopened,
 * 5-after-leaving, 6-after-reload. Each of the last three must show the same search, the same rows and the same fold
 * as 3-folded: the script checks that and exits 1 when one differs.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here (a REQ ends at once,
 * an EVENT is refused), LOCAL is set before load, the key is a throwaway, and nothing is placed or published.
 *
 * Usage: start the dev server (npx vite --port 5379), then
 *   node scripts/workshop-menu-kept-shots.mjs [http://localhost:5379/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5379/'
const OUT = process.argv[3] ?? '/tmp/workshop-menu-kept-shots'
const ONLY = process.env.SCREENS ? process.env.SCREENS.split(',') : null
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
].filter((s) => !ONLY || ONLY.includes(s.name))

let bad = 0
let sent = 0
for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked'])) } }) })
  const page = await ctx.newPage()
  page.setDefaultTimeout(30_000)
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])

  /** The page loaded and the workshop open on MENU, as its own MENU button opens it. */
  const toMenu = async () => {
    await page.evaluate(async () => {
      const tu = (await import('/src/store/useTutorial.ts')).useTutorial
      if (tu.getState().active) tu.getState().end('skipped')
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      const { useWorkshop } = await import('/src/store/useWorkshop.ts')
      if (!useWorkshop.getState().open) useWorkshop.getState().openWorkshop()
    })
    await page.waitForSelector('.ws__topbar')
    await page.waitForTimeout(2500)
    await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK|SKIP)\s*$/.test(b.textContent ?? '')) b.click() })
    await openMenu()
  }
  const menuOpen = () => page.evaluate(() => !!document.querySelector('.workshop__list'))
  const openMenu = async () => {
    if (await menuOpen()) return
    const b = page.getByRole('button', { name: /^MENU/ }).first()
    await b.click()
    await page.waitForSelector('.workshop__list')
    await page.waitForTimeout(900)
  }
  const closeMenu = async () => {
    await page.getByRole('button', { name: /^MENU/ }).first().click()
    await page.waitForSelector('.workshop__list', { state: 'detached' })
    await page.waitForTimeout(500)
  }
  /** What MENU shows: the search, the rows, and each folder with whether it is open. */
  const seen = () => page.evaluate(() => ({
    search: document.querySelector('.workshop__search input')?.value ?? null,
    rows: [...document.querySelectorAll('.workshop__pick-name')].map((n) => n.textContent),
    folders: [...document.querySelectorAll('.sfold__toggle')].map((t) => `${t.querySelector('.sfold__name')?.textContent ?? '?'}:${t.getAttribute('aria-expanded')}`),
  }))
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${name}-${step}.png`, timeout: 120000 }); const s = JSON.stringify(await seen()); console.log(`[${name}] ${step}`, s); return s }

  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  // A small library of your own make: six shards, four of them in two folders.
  await page.evaluate(async () => {
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    const { useShardFolders } = await import('/src/store/useShardFolders.ts')
    if (useShardFolders.getState().storage === 'loading') await useShardFolders.getState().load()
    const f = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
    const cube = (c) => { const v = []; for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [x * 4, y * 4, z * 4], c }); return v }
    const ids = {}
    for (const [n, c] of [['Lantern', [0.4, 0.9, 1]], ['Lane', [1, 0.5, 0.3]], ['Moss', [0.4, 1, 0.5]], ['Lancet arch', [0.9, 0.8, 0.4]], ['Pole', [0.7, 0.6, 1]], ['Island', [0.3, 0.7, 1]]]) {
      const made = useWorkshop.getState().addShard({ unit: 0, extent: 4, mode: 'solid', vertices: cube(c), faces: f, up: false, spin: 0 }, n)
      if (made) { await made.saved; ids[n] = made.id ?? useWorkshop.getState().shards.find((s) => s.name === n)?.id }
    }
    const fo = useShardFolders.getState()
    const village = fo.createFolder('village', null), kit = fo.createFolder('street-kit', null)
    if (village) fo.assignToFolder([ids.Lantern, ids.Pole].filter(Boolean), village, true)
    if (kit) fo.assignToFolder([ids.Lane, ids['Lancet arch']].filter(Boolean), kit, true)
  })
  await page.waitForTimeout(1500)
  await toMenu()
  await shot('1-menu')
  await page.locator('.workshop__search input').fill('lan')
  await page.waitForTimeout(700)
  await page.locator('.workshop__search input').blur()
  await shot('2-searched')
  // One folder folded under the search.
  await page.locator('.sfold__toggle[aria-expanded="true"]').first().click()
  await page.waitForTimeout(600)
  const left = await shot('3-folded')
  const check = (step, now) => { if (now !== left) { bad++; console.log(`[${name}] ${step}: NOT as it was left`) } else console.log(`[${name}] ${step}: as it was left`) }

  await closeMenu()
  await openMenu()
  check('4-reopened', await shot('4-reopened'))

  await page.evaluate(async () => (await import('/src/store/useWorkshop.ts')).useWorkshop.getState().closeWorkshop())
  await page.waitForTimeout(1500)
  await toMenu()
  check('5-after-leaving', await shot('5-after-leaving'))

  await page.waitForTimeout(2500)
  await page.reload()
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await toMenu()
  check('6-after-reload', await shot('6-after-reload'))
  await ctx.close()
}
await browser.close()
console.log(`events refused: ${sent}`)
console.log(bad ? `${bad} NOT AS LEFT` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
