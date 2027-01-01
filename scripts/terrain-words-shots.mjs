/**
 * terrain-words-shots.mjs: the places a player past the tour could still read the old mode name TERRAIN (audit
 * 2027-01-01, terrain-mode-traces). Players have MAIN (its button reads GO) and VIEW. Pictures, each screen:
 *   <screen>-1-controls   Menu > CONTROLS in GO, its EXPLAIN open
 *   <screen>-2-mining     Menu > ITEMS > MINING with no blocks yet
 *   <screen>-3-sync       Menu > SETTINGS > Sync, the Sync inventory row
 *   <screen>-4-blueprint  BAG > MAKE > BLUEPRINT, the two ways to start
 *   <screen>-5-trywalk    SET EYE's TRY WALK in the workshop: the pad's way back button
 *   <screen>-6-refused    watching someone, then CAPTURE in the blueprint tool: its line
 *   <screen>-7-toast      still watching, the way back to GO: the toast that says why it will not open
 * and checks.txt with what each place says. AFTER=1 fails when any of them still shows the word TERRAIN.
 * Screens: 1440x900 with a mouse, 412x915 with a finger. LOCAL with a throwaway key; every socket is answered here and
 * every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/terrain-words-shots.mjs http://localhost:5341/ <out dir>      SHOT_SCREEN=412x915 for one screen
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5341/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/terrain-words-shots'
const AFTER = process.env.AFTER === '1'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const lines = []
const note = (screen, what, text) => { const l = `[${screen}] ${what}: ${JSON.stringify(text)}`; console.log(l); lines.push(l) }
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; const l = `[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`; console.log(l); lines.push(l) }
/** The mode name, as a word in capitals ("Terrain dots" and "Far terrain" are the ground, and fine). */
const MODE_WORD = /\bTERRAIN\b/
const clean = (screen, what, text) => { note(screen, what, text); if (AFTER) check(screen, `${what}: no TERRAIN`, !MODE_WORD.test(text ?? '')) }

const SCREENS = [
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000); page.setDefaultNavigationTimeout(180_000)
  if (opts.hasTouch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  const shot = async (what) => {
    await page.evaluate(() => { for (const a of document.getAnimations()) a.pause() }).catch(() => {})
    await page.screenshot({ path: `${OUT}/${name}-${what}.png`, timeout: 180000 })
    await page.evaluate(() => { for (const a of document.getAnimations()) a.play() }).catch(() => {})
    console.log(`[${name}] shot ${what}`)
  }
  const menu = (on) => page.evaluate(async (on) => (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(on), on)
  /** A menu panel unfolded and brought into view; its text. */
  const panel = (id) => page.evaluate(async (id) => {
    const slot = document.querySelector(`[data-panel-id="${id}"]`)
    if (!slot) return null
    if (slot.classList.contains('slot--collapsed')) { slot.querySelector('h2')?.click(); await new Promise((r) => setTimeout(r, 600)) }
    slot.scrollIntoView({ block: 'start' })
    return slot.textContent ?? ''
  }, id)
  const inGo = () => page.evaluate(async () => (await import('/src/store/padMode.ts')).currentPadMode() === 'terrain')

  await page.goto(URL)
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  check(name, 'GO open', entered)
  if (!entered) { await ctx.close(); continue }
  await page.waitForTimeout(2500)

  // 1. Menu > CONTROLS in GO, with its EXPLAIN open.
  await menu(true)
  await page.waitForTimeout(1200)
  await panel('controls')
  await page.evaluate(() => {
    const slot = document.querySelector('[data-panel-id="controls"]')
    const pill = [...(slot?.querySelectorAll('.explain__pill') ?? [])].find((b) => /EXPLAIN/.test(b.textContent ?? ''))
    pill?.click()
  })
  await page.waitForTimeout(700)
  const controls = await page.evaluate(() => {
    const slot = document.querySelector('[data-panel-id="controls"]')
    const rows = [...(slot?.querySelectorAll('dt') ?? [])].map((d) => `${d.textContent} | ${d.nextElementSibling?.textContent ?? ''}`)
    const title = [...(slot?.querySelectorAll('h2, h3, .controls__title, [class*="title"]') ?? [])].map((h) => h.textContent).filter(Boolean).join(' / ')
    const explain = slot?.querySelector('.explain__well')?.textContent ?? ''
    // The EXPLAIN well and the title in view for the picture.
    ;(slot?.querySelector('.explain__well') ?? slot)?.scrollIntoView({ block: 'center' })
    return { title, explain, rows, all: slot?.textContent ?? '' }
  })
  note(name, 'controls title', controls.title)
  clean(name, 'controls EXPLAIN', controls.explain)
  note(name, 'controls T rows', controls.rows.filter((r) => /^T\b|^T \/|Esc/.test(r)))
  clean(name, 'controls panel', controls.all)
  if (AFTER) check(name, 'no stale "back (on the tour)" row', !controls.rows.some((r) => /on the tour/.test(r)))
  await shot('1-controls')
  // The top of the panel too, where its title is.
  await page.evaluate(() => document.querySelector('[data-panel-id="controls"]')?.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(400)
  await shot('1-controls-top')

  // 2. Menu > ITEMS > MINING with no blocks mined yet. A local or preview build grants blocks to test with, so they are
  // put aside on screen for the picture (nothing saved), and given back after.
  const kept = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const inv = t.getState().inventory
    if (inv) t.setState({ inventory: { ...inv, counts: {} } })
    return inv ? JSON.stringify(inv) : null
  })
  await panel('items')
  await page.waitForTimeout(1000)
  const mining = await page.evaluate(() => { const s = document.querySelector('[data-section="resources"]'); s?.scrollIntoView({ block: 'center' }); return s?.textContent ?? null })
  clean(name, 'ITEMS > MINING', mining)
  await page.waitForTimeout(500)
  await shot('2-mining')
  await page.evaluate(async (kept) => { if (kept) (await import('/src/store/useTerrain.ts')).useTerrain.setState({ inventory: JSON.parse(kept) }) }, kept)

  // 3. Menu > SETTINGS > Sync: the Sync inventory row.
  await panel('view')
  await page.waitForTimeout(800)
  const sync = await page.evaluate(async () => {
    const slot = document.querySelector('[data-panel-id="view"]')
    // A group folded shut opens on its title.
    const head = [...(slot?.querySelectorAll('button, h3, h4') ?? [])].find((b) => /^\s*Sync\s*$/i.test(b.textContent ?? ''))
    const row = () => [...(slot?.querySelectorAll('label, li, [data-row], .view-row, div') ?? [])].find((e) => /Sync inventory/.test(e.textContent ?? '') && e.textContent.length < 200)
    if (!row() && head) { head.click(); await new Promise((r) => setTimeout(r, 600)) }
    const r = row()
    r?.scrollIntoView({ block: 'center' })
    const hinted = [...(slot?.querySelectorAll('[title]') ?? [])].map((e) => e.getAttribute('title')).filter((t) => /Compiler and Quarry/.test(t ?? ''))
    return { row: r?.textContent ?? null, hinted }
  })
  clean(name, 'SETTINGS > Sync inventory', `${sync.row ?? ''} ${sync.hinted.join(' ')}`)
  await page.waitForTimeout(500)
  await shot('3-sync')
  await menu(false)
  await page.waitForTimeout(800)

  // 4. BAG > MAKE > BLUEPRINT.
  await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('make') })
  await page.waitForTimeout(1500)
  // The bag can come up on the tab it was last on: MAKE by its tab.
  if (!await page.locator('[data-make="blueprint"]').count()) {
    await page.evaluate(() => [...document.querySelectorAll('button, [role=tab]')].find((b) => /^\s*MAKE\s*$/.test(b.textContent ?? ''))?.click())
    await page.waitForTimeout(1200)
  }
  const tile = page.locator('[data-make="blueprint"]')
  check(name, 'MAKE has BLUEPRINT', await tile.count() > 0)
  if (await tile.count()) { await tile.first().scrollIntoViewIfNeeded(); await tile.first().click() }
  await page.waitForTimeout(1500)
  // The tool opens on its list: CREATE NEW starts one, on the two ways to start.
  const create = page.locator('.bp-land__create')
  if (await create.count()) await create.first().click()
  await page.waitForTimeout(1200)
  const choices = await page.locator('.bpt-choice').allTextContents()
  clean(name, 'BLUEPRINT choices', choices.join(' | '))
  await shot('4-blueprint')
  await page.evaluate(async () => {
    const bt = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool
    bt.getState().close()
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    if (t.getState().sheet) t.getState().setSheet(false)
  }).catch((e) => note(name, 'closing the tool', String(e)))
  await page.waitForTimeout(1200)

  // 5. SET EYE's TRY WALK: the workshop's preview walk, which MAIN leaves alone (store/mainOrView.ts strandedInWalk).
  const tried = await page.evaluate(async () => {
    const w = (await import('/src/store/useWorkshop.ts')).useWorkshop
    const id = w.getState().create('Try')
    w.getState().openWorkshop(id)
    w.getState().setEyeEdit(true)
    await new Promise((r) => setTimeout(r, 1200))
    const ok = (await import('/src/store/tryEye.ts')).startTryWalk()
    await new Promise((r) => setTimeout(r, 2500))
    const mode = (await import('/src/store/padMode.ts')).currentPadMode()
    const shown = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 && !e.closest('[hidden]') }
    const buttons = [...document.querySelectorAll('.touchops__commit')].map((b) => ({ text: b.textContent, title: b.getAttribute('title'), shown: shown(b) }))
    return { ok, mode, buttons }
  })
  note(name, 'TRY WALK', tried)
  clean(name, 'TRY WALK pad buttons shown', tried.buttons.filter((b) => b.shown).map((b) => b.text).join(' | '))
  await shot('5-trywalk')
  // Out of it the pad's way (back to the workshop), then out of the workshop.
  await page.evaluate(async () => {
    const p = await import('/src/store/padMode.ts')
    if (p.currentPadMode() === 'walk') p.leaveWalk()
    await new Promise((r) => setTimeout(r, 1200))
    ;(await import('/src/store/useWorkshop.ts')).useWorkshop.getState().closeWorkshop()
  }).catch((e) => note(name, 'leaving TRY WALK', String(e)))
  await page.waitForTimeout(4000)
  if (!await inGo()) await page.evaluate(async () => { (await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true }) })
  await page.waitForTimeout(2000)

  // 6. Watching someone, then CAPTURE: the blueprint tool's line and the toast that says why GO will not open.
  const other = getPublicKey(generateSecretKey())
  await page.evaluate(async (other) => { (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().beginSpectate(other) }, other)
  await page.waitForTimeout(2500)
  await page.evaluate(async () => { const bt = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool; bt.getState().openTool(); bt.getState().createNew() })
  await page.waitForTimeout(1200)
  const capture = page.locator('.bpt-choice').first()
  if (await capture.count()) await capture.click()
  await page.waitForTimeout(900)
  const refused = await page.evaluate(() => ({
    tool: document.querySelector('.bpt-error')?.textContent ?? '',
    toast: [...document.querySelectorAll('.hyperbar__label')].map((e) => e.parentElement?.textContent ?? '').join(' | '),
    all: document.body.innerText.split('\n').filter((l) => /cannot|first:|Stop watching|GO starts|TERRAIN/.test(l)).slice(0, 8),
  }))
  note(name, 'refused', refused)
  clean(name, 'refusal texts', `${refused.tool} ${refused.toast} ${refused.all.join(' ')}`)
  await shot('6-refused')
  // The toast alone, the tool closed: VIEW's way back to GO while still watching (the same refusal).
  await page.evaluate(async () => {
    ;(await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.getState().close()
    await new Promise((r) => setTimeout(r, 400))
    ;(await import('/src/store/padMode.ts')).enterTerrainMode()
  })
  await page.waitForTimeout(500)
  const toast = await page.evaluate(() => [...document.querySelectorAll('.hyperbar__label')].map((e) => e.parentElement?.textContent ?? '').join(' | '))
  clean(name, 'refusal toast', toast)
  await shot('7-toast')
  await page.evaluate(async () => { (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().endSpectate() }).catch(() => {})
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/checks.txt`, lines.join('\n') + '\n')
console.log(bad ? `${bad} checks FAILED` : 'all checks ok')
process.exit(bad ? 1 : 0)
