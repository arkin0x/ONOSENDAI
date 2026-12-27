/**
 * smash-visibility-shots.mjs: SMASH shown only with the Hammer, the Compiler or the swarm pod in hand (owner,
 * 2026-12-26), its place kept so nothing moves. Opens TERRAIN with a fresh throwaway key in LOCAL mode and, for each of
 * a bare hand, the Hammer, the Compiler and the pod (LAUNCH) as the chosen slot, takes a picture and checks: SMASH is
 * hidden with the bare hand and shown otherwise (reading LAUNCH with the pod); every other button on the screen stands
 * exactly where it stood with the bare hand; F with the bare hand says nothing and starts nothing.
 * Nothing reaches a relay: every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5241), then
 *   node scripts/smash-visibility-shots.mjs [http://localhost:5241/] [out dir] [tag]     ONLY=desktop|phone
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?compiler=0'
const OUT = process.argv[3] ?? 'smash-visibility-shots'
const TAG = process.argv[4] ?? 'now'
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
const HANDS = ['bare', 'hammer', 'compiler', 'pod']

let failed = 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: local test'])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(4000)
  if (await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  if (!size.touch) await page.mouse.move(size.w / 2, size.h / 2)
  const check = (ok, what) => { console.log(`${size.name}: ${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

  // Every tool the bar can hold is yours; the chosen slot is the hand under test (an empty slot for the bare hand).
  const choose = (hand) => page.evaluate(async (hand) => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    let inv = db.withPod(db.withHammer(t.useTerrain.getState().inventory))
    if (hand === 'compiler') inv = db.withCompiler(inv, 'made')
    const id = hand === 'hammer' ? db.HAMMER_ID : hand === 'compiler' ? db.COMPILER_ID : hand === 'pod' ? db.POD_ID : 0
    const slot = id ? inv.hotbar.indexOf(id) : inv.hotbar.findIndex((x, i) => x === 0 && !inv.held?.[i])
    t.useTerrain.setState({ inventory: { ...inv, slot: Math.max(0, slot) }, message: null })
    return { slot, id }
  }, hand)
  const read = () => page.evaluate(() => {
    const smash = document.querySelector('.terrain-act--smash')
    const s = smash ? getComputedStyle(smash) : null
    const slotBox = document.querySelector('.terrain-tools__slot--smash')?.getBoundingClientRect()
    const others = {}
    for (const b of document.querySelectorAll('button')) {
      if (b.closest('.terrain-tools__slot--smash') || b.closest('.terrain-hotbar, .terrain-slots, [class*="hotbar"]')) continue
      const r = b.getBoundingClientRect(), c = getComputedStyle(b)
      if (!r.width || !r.height || c.visibility !== 'visible' || c.display === 'none') continue
      // The controls: the lower half (the notices and chips up top come and go on their own).
      if (r.top < innerHeight * 0.45) continue
      const key = (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40)
      if (key) others[key] = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]
    }
    const place = document.querySelector('.terrain-act--place')
    const column = !!place && getComputedStyle(place).visibility === 'visible' && place.getBoundingClientRect().width > 0
    return { column, shown: !!s && s.visibility === 'visible' && s.display !== 'none' && (smash?.getBoundingClientRect().width ?? 0) > 0, text: smash?.textContent ?? '', slot: slotBox ? [Math.round(slotBox.left), Math.round(slotBox.top), Math.round(slotBox.width), Math.round(slotBox.height)] : null, others }
  })

  let base = null
  for (const hand of HANDS) {
    const c = await choose(hand)
    await sleep(2500)
    const r = await read()
    await page.screenshot({ path: `${OUT}/${TAG}-${size.w}x${size.h}-${hand}.png` })
    console.log(`${size.name}: ${hand}: slot ${c.slot}, SMASH ${r.shown ? `shown "${r.text.replace(/\s+/g, ' ').trim()}"` : 'hidden'}, its place ${JSON.stringify(r.slot)}`)
    // With a mouse the tool column is not drawn at all (PLACE, SURVEY and SMASH are E, G and F): only the keys to check.
    if (!r.column) {
      console.log(`${size.name}: ${hand}: the tool column is not drawn here (keys E, G, F); SMASH ${r.shown ? 'SHOWN' : 'not drawn'}`)
      check(!r.shown, `${hand}: nothing of SMASH drawn without the tool column`)
      if (!size.touch && hand !== 'pod') {
        await page.keyboard.down('f'); await sleep(400)
        const f = await page.evaluate(async () => {
          const t = await import('/src/store/useTerrain.ts')
          const h = await import('/src/terrain/smashHold.ts')
          return { message: t.useTerrain.getState().message, since: h.useSmashHold.getState().since, swingAt: h.useSmashHold.getState().swingAt }
        })
        await page.keyboard.up('f'); await sleep(1500)
        if (hand === 'bare') check(!f.message && f.since === null && f.swingAt === null, `bare hand: F does nothing and says nothing (${JSON.stringify(f)})`)
        else check(f.since !== null || f.swingAt !== null, `${hand}: F smashes (a hold or a swing starts: ${JSON.stringify(f)})`)
      }
      continue
    }
    if (hand === 'bare') {
      check(!r.shown, 'bare hand: SMASH is not shown')
      check(!!r.slot && r.slot[2] > 0 && r.slot[3] > 0, 'bare hand: its place is kept')
      base = r
      // F with nothing in hand: nothing starts, nothing is said.
      if (!size.touch) {
        await page.keyboard.down('f'); await sleep(400)
        const f = await page.evaluate(async () => {
          const t = await import('/src/store/useTerrain.ts')
          const h = await import('/src/terrain/smashHold.ts')
          return { message: t.useTerrain.getState().message, since: h.useSmashHold.getState().since, swingAt: h.useSmashHold.getState().swingAt }
        })
        await page.keyboard.up('f'); await sleep(300)
        check(!f.message && f.since === null && f.swingAt === null, `bare hand: F does nothing and says nothing (${JSON.stringify(f)})`)
      }
    } else {
      check(r.shown, `${hand}: SMASH is shown`)
      check(hand === 'pod' ? /LAUNCH/.test(r.text) : /SMASH/.test(r.text), `${hand}: it reads ${hand === 'pod' ? 'LAUNCH' : 'SMASH'}`)
      check(JSON.stringify(r.slot) === JSON.stringify(base.slot), `${hand}: SMASH stands in the bare hand's empty place`)
      const moved = Object.keys(base.others).filter((k) => k in r.others && JSON.stringify(r.others[k]) !== JSON.stringify(base.others[k]))
      const gone = Object.keys(base.others).filter((k) => !(k in r.others))
      check(moved.length === 0, `${hand}: no other button moved (${Object.keys(base.others).length} compared${moved.length ? `; moved: ${moved.map((k) => `${k} ${JSON.stringify(base.others[k])} -> ${JSON.stringify(r.others[k])}`).join(', ')}` : ''})`)
      if (gone.length) console.log(`${size.name}: ${hand}: not on screen now (left out of the comparison): ${gone.join(', ')}`)
    }
  }
  console.log(`${size.name}: buttons compared: ${Object.keys(base?.others ?? {}).join(' | ')}`)
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
