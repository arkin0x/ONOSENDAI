/**
 * blocks-not-saved-shots.mjs: this device's storage for blocks does not answer, a block is mined, and the chip says so
 * after a moment (store/useTerrain.ts STORAGE THAT OPENS LATE). Then the same with a chain that is not saved said
 * first, and storage answering: the chip goes, and the block is still mined after a reload. A throwaway key in LOCAL
 * mode; every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5461), then
 *   node scripts/blocks-not-saved-shots.mjs [http://localhost:5461/] [out dir]
 * SIZE=computer: 1280x800.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5461/'
const OUT = process.argv[3] ?? '/tmp/blocks-not-saved-shots'
mkdirSync(OUT, { recursive: true })
const PHONE = process.env.SIZE !== 'computer'
const problems = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: PHONE ? { width: 390, height: 844 } : { width: 1280, height: 800 }, isMobile: PHONE, hasTouch: PHONE })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = new Uint8Array(32).fill(7); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  // Storage for blocks answers nothing until window.letGo(), on the first load only.
  if (sessionStorage.getItem('answers')) return
  const real = IDBFactory.prototype.open
  const waiting = []
  let answers = false
  IDBFactory.prototype.open = function (name, v) {
    if (answers || !/terrain/i.test(name)) return v === undefined ? real.call(this, name) : real.call(this, name, v)
    const req = {}
    waiting.push(() => {
      const r = v === undefined ? real.call(this, name) : real.call(this, name, v)
      for (const k of ['onsuccess', 'onerror', 'onupgradeneeded', 'onblocked']) r[k] = (e) => { req.result = r.readyState === 'done' && r.error ? undefined : r.result; req.error = r.readyState === 'done' ? r.error : null; req.transaction = r.transaction; req[k]?.(e) }
    })
    return req
  }
  window.letGo = () => { answers = true; sessionStorage.setItem('answers', '1'); for (const go of waiting.splice(0)) go() }
}, [pk, ns])
const shot = (name) => page.screenshot({ timeout: 180_000, path: `${OUT}/blocks-not-saved-${PHONE ? 'phone' : 'computer'}-${name}.png` })
const chip = () => page.evaluate(async () => (await import('/src/store/useToast.ts')).useToast.getState().toast?.label ?? null)
const until = async (what, ok, tries = 80) => { for (let i = 0; i < tries; i++) { if (await ok()) return true; await page.waitForTimeout(500) } problems.push(`never: ${what}`); return false }
/** What the field round you is. */
const state = () => page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession; return { kept: s?.kept ?? null, chunks: s?.world.slots.filter((c) => c.blocks).length ?? 0, surveyed: s?.surveyedKeys.size ?? 0, active: t.useTerrain.getState().active, message: t.useTerrain.getState().message, refusal: t.terrainRefusal(), pad: (await import('/src/store/padMode.ts')).currentPadMode() } })
/** Into MAIN, past the tour. */
async function enter() {
  await page.goto(URL)
  await page.waitForTimeout(7000)
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    ;(await import('/src/store/padMode.ts')).enterTerrainMode()
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
  })
  if (!await until('the field', async () => { const s = await state(); if (!s.active) await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode()); return s.active && s.kept !== null && s.kept !== 'loading' })) console.log(JSON.stringify(await state()))
  console.log(JSON.stringify(await state()))
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
}
/** The chunk stood in surveyed, and its first block mined: where. */
const mineOne = () => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), T = t.useTerrain.getState, s = t.terrainSession
  const [hx, hy, hz] = t.offsetOf(s, t.headNow())
  const slot = s.world.slotAtCs(hx, hy, hz)
  if (!slot.surveyed) await T().survey(slot.key)
  for (let y = 31; y >= 0; y--) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
    const c = [32 * slot.off[0] + x, 32 * slot.off[1] + y, 32 * slot.off[2] + z]
    if (t.cellInReach(s, c) && s.world.blockCs(...c) && T().mine({ cell: c, normal: [0, 1, 0], distance: 1 })) return c
  }
  return null
})
const blockAt = (c) => page.evaluate(async (c) => (await import('/src/store/useTerrain.ts')).terrainSession.world.blockCs(...c), c)

await enter()
const kept = await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession.kept)
if (kept !== 'memory') problems.push(`the field is ${kept}`)
const cell = await mineOne()
console.log(`mined ${cell}`)
if (!cell) problems.push('nothing mined')
await until('the chip', async () => (await chip()) === 'BLOCKS NOT SAVED')
await page.waitForTimeout(1500)
await shot('1')
// A chain that is not saved is said there too: one at a time.
await page.evaluate(async () => (await import('/src/store/useToast.ts')).useToast.getState().show({ label: 'CHAIN NOT SAVED', meta: 'Your moves stay in this tab. It keeps trying.', mark: 'block', sticky: true }))
await page.waitForTimeout(5000)
await shot('2-chain')
console.log(`with both: ${await chip()}`)
await page.evaluate(async () => (await import('/src/store/useToast.ts')).useToast.getState().dismiss())
await until('the chip again', async () => (await chip()) === 'BLOCKS NOT SAVED')
await page.evaluate(() => window.letGo())
await until('the chip gone', async () => (await chip()) === null)
await page.waitForTimeout(1000)
if (cell && await blockAt(cell) !== 0) problems.push('the block stands again once storage opened')
await shot('3-saved')
await enter()
if (cell && !(await until('mined after a reload', async () => (await state()).chunks > 0 && (await blockAt(cell)) === 0, 40))) problems.push('the block stands again after a reload')
await browser.close()
if (problems.length) { console.log(problems.join('\n')); process.exit(1) }
console.log('all shown')
