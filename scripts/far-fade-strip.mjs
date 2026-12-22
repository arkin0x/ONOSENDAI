/**
 * far-fade-strip.mjs: far terrain coming in, as strips of frames from a flight straight at one chunk, with the Black Sun
 * behind it and with a nebula behind it, at 24 and at 64 blocks a second; and a chunk built late, and one let go.
 *
 * The page's clock is this script's (Playwright's), so a software-drawn frame is a frame of a real flight: each step is
 * a thirtieth of a second however long it took to draw. The strip's numbers are the chunk's distance and the time.
 * LOCAL only: a throwaway identity, every other host refused, every socket answered here.
 *
 *   node scripts/far-fade-strip.mjs http://localhost:5400/ <out dir>     ONLY=sun,nebula  FAR=8
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/'
const OUT = process.argv[3] ?? 'far-fade-strip'
const ONLY = (process.env.ONLY ?? 'sun,nebula').split(',')
const FAR = Number(process.env.FAR ?? 8)
mkdirSync(OUT, { recursive: true })
let bad = 0
const STEP = 1000 / 30
const rest = (ms) => new Promise((r) => setTimeout(r, ms))

/** The same throwaway keys and the same hour every run, so that before and after are the same place and the same sky. */
const keyOf = (what) => new Uint8Array(createHash('sha256').update(`far-fade-strip ${what}`).digest())
const HOUR = new Date('2026-12-22T00:00:00Z')

async function open(browser, given = null) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 600 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, true, '']))
    })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  await page.clock.install({ time: HOUR })
  const sk = given ?? keyOf('sun'); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // The resolution stays where a phone starts: the governor hears nothing, from its first frame.
  await page.route(/\/src\/scene\/renderBudget\.ts/, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: `${await res.text()}\n;DprGovernor.prototype.frame = () => null;` }) })
  await page.goto(`${URL}?ship=1&far=${FAR}`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  return { ctx, page }
}

const go = async (page, noFall) => {
  await page.evaluate(async (noFall) => { (await import('/src/store/padMode.ts')).enterTerrainMode(noFall ? { noFall: true } : undefined) }, noFall)
  for (let i = 0; i < 60 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  if (noFall) await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
}

/**
 * Nobody is moved by hand: where a page's chain does not say it stands, the first step it proves takes it back, and the
 * camera with it. So each place is measured where a throwaway key spawns, and for the nebula a key is looked for whose
 * spawn has a strong cloud ahead for a thousand blocks, as ship-nebula-flight.mjs tells one: both of its coarse nibbles at
 * one end. It is flown at along +X, away from the Black Sun.
 */
async function nebulaKey(page) {
  for (let batch = 0; batch < 400; batch++) {
    const keys = Array.from({ length: 500 }, (_, i) => keyOf(`nebula ${batch} ${i}`))
    const at = await page.evaluate(async (pks) => {
      const [{ terrainNibble: nib }, core] = await Promise.all([import('/src/lib/nebulaField.ts'), import('/src/lib/coordFast.ts')])
      return pks.findIndex((pk) => {
        const p = core.xyzOfHex(pk), { plane } = p, a = nib(p.x + 300n, p.y, p.z, plane, 11)
        return (a === 4 || a === 0) && [200n, 400n, 600n, 800n].every((d) => nib(p.x + d, p.y, p.z, plane, 11) === a && nib(p.x + d, p.y, p.z, plane, 9) === a)
      })
    }, keys.map((k) => getPublicKey(k)))
    if (at >= 0) return keys[at]
  }
  return null
}

const shipDo = (page, what, ...args) => page.evaluate(async ([what, args]) => { (await import('/src/store/useShip.ts'))[what](...args) }, [what, args])

/** Marks chunks surveyed (or not), by chunk offset from yours now; returns their keys. */
const mark = (page, offs, on = true) => page.evaluate(async ([offs, on]) => {
  const t = await import('/src/store/useTerrain.ts'), { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane), keys = []
  for (const [dx, dy, dz] of offs) {
    const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y + 32n * BigInt(dy), z: c.z + 32n * BigInt(dz), plane: cs.plane })
    if (on) { s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }) } else { s.surveyedKeys.delete(key); s.revisions.delete(key) }
    keys.push(key)
  }
  s.version++
  await t.syncTerrain()
  return keys
}, [offs, on])

/** How far off the chunk's near face is, and what the field and the copies say. */
const say = (page, key) => page.evaluate(async (key) => {
  const t = await import('/src/store/useTerrain.ts'), { parseChunkKey } = await import('/src/lib/terrain/coords.ts'), f = await import('/src/terrain/farTerrain.ts')
  const at = t.headNow(), b = parseChunkKey(key), l = (await import('/src/lib/ships/flight.ts')).shipFlight
  const gap = (v, a) => { const d = Number(a - v); return d > 0 ? d : d < -32 ? -32 - d : 0 }
  return { d: Math.round(Math.hypot(gap(at.x, b.x), gap(at.y, b.y), gap(at.z, b.z))), speed: Math.round(l.speed), drawn: f.farDrawn.keys.has(key), stats: { ...f.farStats } }
}, key)

/** `ms` of the page's own time, a frame at a time. The workers' answers come in this machine's time, so it is given some. */
async function run(page, ms) { for (let left = ms; left > 0; left -= STEP) { await page.clock.runFor(STEP); await rest(12) } }

/** A picture of the scene's middle, close up, with no HUD over it. */
const CLOSE = { all: { x: 35, y: 140, width: 320, height: 300 }, sun: { x: 125, y: 225, width: 140, height: 131 }, nebula: { x: 75, y: 170, width: 240, height: 225 } }
const frame = async (page, where) => (await page.screenshot({ clip: CLOSE[where] })).toString('base64')

async function strip(browser, name, frames) {
  const page = await (await browser.newContext({ viewport: { width: Math.min(5, frames.length) * 324, height: Math.ceil(frames.length / 5) * 324 } })).newPage()
  await page.setContent(`<body style="margin:0;background:#fff;display:grid;grid-template-columns:repeat(5,324px);font:14px monospace">${frames.map((f) => `<div style="height:324px"><img width="320" height="300" src="data:image/png;base64,${f.png}"><div>${f.say}</div></div>`).join('')}</body>`)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  await page.close()
  console.log(`${name}: ${frames.map((f) => f.say).join(' | ')}`)
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const where of ONLY) for (const speed of [24, 64]) {
    let { ctx, page } = await open(browser)
    if (where === 'nebula') { const key = await nebulaKey(page); await ctx.close(); if (!key) { bad++; console.log('PROBLEM no key spawns facing a cloud'); break } ;({ ctx, page } = await open(browser, key)) }
    await go(page, true)
    await page.addStyleTag({ content: 'body * { visibility: hidden !important } canvas[data-scene] { visibility: visible !important }' })
    const way = where === 'sun' ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }
    await page.evaluate(async (way) => (await import('/src/lib/walkLook.ts')).faceWalkToward(way), way)
    // Seated, and at speed, before the chunk is there: it is laid that far ahead of wherever the ship is then.
    const got = await page.evaluate(async () => {
      const i = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hotbar.indexOf(1100)
      ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i); await new Promise((r) => setTimeout(r, 3000)); return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
    })
    if (!got) { bad++; console.log('PROBLEM not seated') }
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
    await shipDo(page, 'setThrottle', 2)
    if (speed === 64) await shipDo(page, 'holdBurn', true)
    await run(page, 3000)
    // The chunk the shot is of, straight ahead past the reach, a little to one side as in the owner's picture, and one under it.
    const [key] = await mark(page, where === 'sun' ? [[0, 0, FAR + 3], [1, -1, FAR + 4]] : [[FAR + 3, 0, 0], [FAR + 4, -1, 1]])
    // Built before it is in reach.
    for (let i = 0; i < 40; i++) await rest(100)
    const frames = [], every = speed === 64 ? 160 : 420
    let t0 = null
    for (let i = 0; i < 400; i++) {
      const s = await say(page, key)
      if (s.d <= FAR * 32 + 4 && t0 === null) { t0 = i; console.log(`${where} at ${s.speed} a second ${JSON.stringify(s)}`); if (Math.abs(s.speed - speed) > 6) { bad++; console.log('PROBLEM not at the speed asked for') } }
      if (t0 !== null) frames.push({ png: await frame(page, where), say: `${s.d} blocks, ${(((i - t0) * every) / 1000).toFixed(1)} s` })
      if (frames.length >= 10) break
      await run(page, t0 === null ? STEP * 2 : every)
    }
    await strip(browser, `${where}-${speed}`, frames)
    if (where === 'sun' && speed === 24) {
      // Stopped: one built late, well inside the reach; then let go.
      await shipDo(page, 'allStop'); await run(page, 2500)
      const late = []
      const [k2] = await mark(page, [[0, 1, 4]])
      for (let i = 0; i < 80 && !(await say(page, k2)).drawn; i++) { await run(page, STEP); await rest(80) }
      for (let i = 0; i < 8; i++) { late.push({ png: await frame(page, 'all'), say: `built late +${(i * 0.17).toFixed(2)} s` }); await run(page, 170) }
      await mark(page, [[0, 1, 4]], false)
      for (let i = 0; i < 80 && (await say(page, k2)).drawn; i++) await run(page, STEP)
      for (let i = 0; i < 7; i++) { late.push({ png: await frame(page, 'all'), say: `let go +${(i * 0.17).toFixed(2)} s` }); await run(page, 170) }
      await strip(browser, 'late', late)
    }
    writeFileSync(`${OUT}/${where}-${speed}.json`, JSON.stringify(await say(page, key)))
    await ctx.close()
  }
} finally { await browser.close() }
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
