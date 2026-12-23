/**
 * voidsiren-recipe-shots.mjs: the Voidsiren built for real, at 390x844 with a finger, on a new player's device with no
 * loan: the first Voidpearl brings its blueprint (chip and sheet), its 64 blocks are placed and smashed with the
 * Compiler under the finger, the prize floats where they stood and is taken, it is held and played; the page read again,
 * it is still there; a second build is asked about first. Each prints ok or FAIL.
 * In LOCAL with a throwaway key; every other host is refused and every socket answered here, so nothing is sent.
 *
 * Usage: start the dev server, then node scripts/voidsiren-recipe-shots.mjs [http://localhost:5387/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5387/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/voidsiren-recipe-shots'
mkdirSync(OUT, { recursive: true })
let bad = 0, sent = 0
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
})
const page = await ctx.newPage()
page.setDefaultTimeout(120_000)
page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|Maximum update/i.test(m.text())) { bad++; console.log(`console: ${m.text().slice(0, 500)}`) } })
const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); if (!localStorage.getItem('onosendai:signer')) { localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } } catch {} }, [pk, ns])
const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 90_000 }) }

async function open() {
  await page.goto(URL)
  await page.waitForTimeout(12_000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const ok = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    for (let i = 0; i < 100 && !t.fieldLoaded(t.terrainSession); i++) await new Promise((r) => setTimeout(r, 200))
    return t.useTerrain.getState().active && t.fieldLoaded(t.terrainSession)
  })
  check('GO opened and its field was read', ok)
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
}
const state = () => page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(), b = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState()
  const { voidsirenLent } = await import('/src/lib/voidsiren/item.ts')
  const card = b.cards.find((c) => c.rowKey.endsWith('/game:voidsiren'))
  let views = []
  try { views = Object.keys(JSON.parse(card.record.content).prize.views ?? {}) } catch {}
  return { siren: t.inventory.voidsiren ?? null, slot: t.inventory.hotbar.indexOf(1010), at: t.inventory.slot, lent: voidsirenLent(), card: !!card, views, toys: b.toys.map((x) => x.name), said: t.message }
})
const until = async (fn, ms = 90_000) => { const end = Date.now() + ms; let s; do { s = await state(); if (fn(s)) return s; await page.waitForTimeout(300) } while (Date.now() < end); return s }

/** The build's 64 blocks placed from the bag, one after another, its middle where the cross looks. */
const build = () => page.evaluate(async () => {
  const m = await import('/src/store/useTerrain.ts'), { VOIDSIREN_RECIPE: r } = await import('/src/lib/voidsiren/recipe.ts'), { walkFacing } = await import('/src/lib/walkEye.ts')
  const T = m.useTerrain.getState, s = m.terrainSession, w = s.world, head = m.offsetOf(s, m.headNow()), f = walkFacing.forward
  const [W, H, D] = r.size, along = Math.abs(f.x) > Math.abs(f.z) ? 'x' : 'z', dir = Math.sign(f[along]) || -1
  // Ahead of you, its middle on the line of sight; the ground there cleared first, since where a new player stands is anywhere.
  const mid = [head[0] + (along === 'x' ? dir * 8 : 0), head[1] - 1, head[2] + (along === 'z' ? dir * 8 : 0)], lo = [mid[0] - 2, mid[1], mid[2] - 6]
  const keys = new Set()
  for (const x of [0, W - 1]) for (const y of [0, H - 1]) for (const z of [0, D - 1]) { const at = w.slotAtCs(lo[0] + x, lo[1] + y, lo[2] + z); if (at && !at.surveyed) keys.add(at.off.join()) }
  const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts'), o = w.origin
  for (const k of keys) { const [a, b, c] = k.split(',').map((v) => BigInt(v) * 32n); await T().survey(chunkKey(chunkOf(o.x + a, o.y + b, o.z + c, s.plane))) }
  for (let x = -3; x < W + 3; x++) for (let y = -2; y < H + 4; y++) for (let z = -3; z < D + 3; z++) w.setCs(lo[0] + x, lo[1] + y, lo[2] + z, 0)
  for (let k = 0; k < 14; k++) for (let a = -2; a <= 2; a++) for (let y = -3; y <= 2; y++) w.setCs(head[0] + (along === 'x' ? dir * k : a), head[1] + y, head[2] + (along === 'z' ? dir * k : a), 0)
  const need = {}
  for (const id of r.cells) if (id) need[id] = (need[id] ?? 0) + 1
  for (const [id, n] of Object.entries(need)) T().carry(Number(id), n)
  let i = 0, placed = 0, first = null
  for (let y = 0; y < H; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const id = r.cells[i++]
    if (!id) continue
    if (!T().inventory.hotbar.includes(id)) T().assignSlot(id, 8)
    T().selectSlot(T().inventory.hotbar.indexOf(id))
    const cell = [lo[0] + x, lo[1] + y, lo[2] + z]
    first ??= cell
    if (T().place(null, { cell, eye: null })) placed++
    if (placed % 16 === 0) await new Promise((q) => setTimeout(q, 50))
  }
  return { placed, first, facing: { ...f }, mid, said: T().message }
})
/** The cross put on the build: the view tipped down, then up, until a block of it is what SMASH would hit. */
const aim = async () => {
  for (let i = 0; i < 18; i++) {
    const hit = await page.evaluate(async () => {
      const { terrainCursor } = await import('/src/scene/TerrainLayer.tsx'), { terrainSession } = await import('/src/store/useTerrain.ts'), { smashGroup } = await import('/src/lib/blueprint/smash.ts')
      const h = terrainCursor.hit
      if (!h) return 0
      return smashGroup((x, y, z) => terrainSession.world.blockCs(x, y, z), h.cell).smash.length
    })
    if (hit === 64) return true
    // A finger dragged on the open view turns the head.
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 250, y: 330 }] })
    for (let k = 1; k <= 4; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250, y: 330 + (i < 6 ? -k : k) * 5 }] }); await page.waitForTimeout(40) }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
    await page.waitForTimeout(250)
  }
  return false
}
const holdSmash = async (ms) => {
  const b = await page.locator('.terrain-act--smash').first().boundingBox()
  const cdp = await ctx.newCDPSession(page), at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
  await page.waitForTimeout(ms)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}
const compilerInHand = () => page.evaluate(async () => { const T = (await import('/src/store/useTerrain.ts')).useTerrain.getState; T().gainCompiler(); if (!T().inventory.hotbar.includes(1000)) T().assignSlot(1000, 0); T().selectSlot(T().inventory.hotbar.indexOf(1000)) })

await open()
let s = await state()
check('a new player: no Voidsiren, no loan, no blueprint', s.siren === null && s.slot < 0 && !s.lent && !s.card, JSON.stringify(s))

// The first Voidpearl.
await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().carry(193, 1) })
s = await until((x) => x.card)
check('the first Voidpearl gives the blueprint', s.card)
await page.waitForTimeout(1500)
await shot('1-blueprint-chip')
s = await until((x) => x.views.length === 4)
check('its card has the four pictures', s.views.length === 4, s.views.join())
// Its own notice opened, whichever stands first.
for (let i = 0; i < 6; i++) {
  const which = await page.evaluate(() => document.querySelector('[data-unlock]')?.getAttribute('data-unlock') ?? '')
  if (!which || which.endsWith('game:voidsiren')) break
  await page.evaluate(async (k) => { (await import('/src/store/blueprintUnlock.ts')).dismissBlueprintUnlock(k) }, which)
  await page.waitForTimeout(1200)
}
const chip = page.locator('.bp-unlock__open').first()
if (await chip.isVisible().catch(() => false)) { await page.waitForTimeout(3500); await shot('2-chip-voidsiren'); await chip.tap(); await page.waitForTimeout(3000)
  // The dev server mounts the bag twice (React's strict mode), and its first close forgets the tab the notice opened: shown again as it is in the app.
  await page.evaluate(async () => {
    const k = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.find((c) => c.rowKey.endsWith('/game:voidsiren')).rowKey
    ;(await import('/src/terrain/openBag.ts')).openBagOn('blueprints', { focus: k })
    ;(await import('/src/store/blueprintUnlock.ts')).noteExamineFor(k)
  })
  await page.waitForTimeout(4000); await shot('3-sheet') } else check('its notice is up', false)
// The sheet is wider than a phone: its other end, where the prize's pictures are.
await page.evaluate(() => { for (const x of document.querySelectorAll('[role=dialog] *')) if (x.scrollWidth > x.clientWidth + 40 && /auto|scroll/.test(getComputedStyle(x).overflowX)) x.scrollLeft = x.scrollWidth - x.clientWidth - 330 })
await page.waitForTimeout(2500)
await shot('4-sheet-prize')
for (let i = 0; i < 4; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400) }
await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ sheet: false }) })

const built = await build()
check('its 64 blocks are placed', built.placed === 64, JSON.stringify(built))
await compilerInHand()
await page.waitForTimeout(1500)
await shot('5-built')
check('the cross is on it', await aim())
await holdSmash(1500 + 4000)
s = await until((x) => x.toys.length > 0)
check('smashed: one Voidsiren floats there', s.toys.length === 1 && s.toys[0] === 'The Voidsiren', JSON.stringify(s))
await page.waitForTimeout(4500)
await shot('6-prize')
await page.screenshot({ path: `${OUT}/6-prize-close.png`, clip: { x: 95, y: 340, width: 200, height: 200 }, scale: 'device' })
await page.evaluate(async () => { const { usePrizePick } = await import('/src/store/usePrizePick.ts'), b = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState(); usePrizePick.getState().select(b.toys[0].rowKey) })
await page.waitForTimeout(1500)
await shot('7-prize-card')
await page.locator('.prize-card__take').click()
s = await until((x) => x.siren === 'made')
check('taken: it is on the bar and no prize is left', s.siren === 'made' && s.slot >= 0 && s.toys.length === 0, JSON.stringify(s))

/** Its slot tapped until it is played. */
const play = async () => {
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot((await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hotbar.findIndex((id) => id === 0 || id === 1000)) })
  const slot = page.locator('.terrain-slot').nth((await state()).slot)
  await slot.tap()
  await page.waitForTimeout(6000)
  await shot(`${step}-held-or-open`)
  for (let i = 0; i < 40; i++) { if (await page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).voidsirenPlaying())) return true; if (i === 10) await slot.tap(); await page.waitForTimeout(500) }
  return false
}
let step = '8'
check('its slot tapped: it is held and played', await play())
await page.waitForTimeout(3000)
await shot('9-played')
await page.waitForTimeout(1500)

await open()
s = await state()
check('the page read again: still theirs, in its slot, with its blueprint and no prize', s.siren === 'made' && s.slot >= 0 && !s.lent && s.card && s.toys.length === 0, JSON.stringify(s))
await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('resources') })
await page.waitForTimeout(2000)
await shot('10-bag-after-reload')
await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.setState({ sheet: false }) })
for (let i = 0; i < 2; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
step = '11'
check('and played again', await play())
await page.evaluate(async () => { (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(false) })
await page.waitForTimeout(1500)

const again = await build()
await compilerInHand()
await page.waitForTimeout(1500)
check('a second one is built', again.placed === 64 && await aim(), JSON.stringify(again))
await holdSmash(1500 + 4000)
await page.waitForTimeout(1500)
await shot('12-second-asked')
const words = await page.evaluate(async () => (await import('/src/lib/blueprint/smashConfirm.ts')).useSmashConfirm.getState().ask?.words ?? null)
check('it is asked about before the smash', /^You already have The Voidsiren\./.test(words ?? ''), String(words))
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
