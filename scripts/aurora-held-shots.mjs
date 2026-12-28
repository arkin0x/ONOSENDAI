/**
 * aurora-held-shots.mjs - the Aurora in hand (owner, 2026-12-28: "selecting aurora in the hotbar doesnt show you
 * carrying anything. make it consistent with carrying other stuff"; terrain/HeldAurora.tsx), beside what else is held
 * the same way (the Quarry Charge, a block), with the View panel's LOOK ball on so the hand is seen over it.
 *
 *   node scripts/aurora-held-shots.mjs <app address> <out folder> [after|before]
 *
 * At a 390x844 phone upright and a 915x412 phone on its side (touch), and a 1440x900 desktop. Each shot checks the
 * hand is drawn (a held box with a canvas or the cube, not hidden) and that the LOOK ball's button is still the one a
 * finger finds at its middle. "before" hides the Aurora's hand by a style, as v2 drew nothing for it, so the same
 * build shows both. Every socket is answered here; nothing is sent.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?compiler=0'
const OUT = process.argv[3] ?? '/tmp/aurora-held'
const TAG = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })
const SK = Uint8Array.from(Buffer.from('6e2b0c9a8f7e6d5c4b3a291807f6e5d4c3b2a19080f7e6d5c4b3a29180f7e6d4', 'hex'))
const PK = getPublicKey(SK); const NS = nip19.nsecEncode(SK)
const SIZES = (process.env.SIZES ? process.env.SIZES.split(',') : ['390x844', '1440x900', '915x412'])
  .map((n) => { const [w, h] = n.split('x').map(Number); return { name: n, w, h, touch: !(w >= 1200 && h >= 700) } })
const ITEMS = process.env.ITEMS ? process.env.ITEMS.split(',') : ['aurora', 'charge', 'block']
const lines = []
let failed = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) }) })
  const page = await ctx.newPage()
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const errors = []
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${size.name} page error: ${e.message}`) })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [PK, NS])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  if (!entered) { console.log(`FAIL ${size.name}: TERRAIN did not open`); failed++; await ctx.close(); continue }
  await page.waitForTimeout(4000)
  await page.evaluate(async () => {
    (await import('/src/store/useLayers.ts')).useLayers.getState().setLayer('walkLookSphere', true)
    ;(await import('/src/store/usePad.ts')).usePad.getState().setOpen(true)
  })
  // An Aurora, three Quarry Charges and a stack of blocks, one slot each, nothing else on the bar.
  const slots = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    let inv = db.withCharges(t.useTerrain.getState().inventory, 3)
    inv = { ...inv, auroras: 1, held: [], hotbar: inv.hotbar.map((id) => (id === db.QUARRY_ID ? id : 0)) }
    const free = () => inv.hotbar.findIndex((id, i) => !id && !(inv.held ?? [])[i])
    const put = (id, n) => { const at = free(); inv = { ...inv, hotbar: inv.hotbar.map((x, i) => (i === at ? id : x)), counts: n ? { ...inv.counts, [id]: n } : inv.counts } }
    if (!inv.hotbar.includes(db.QUARRY_ID)) put(db.QUARRY_ID)
    put(db.AURORA_ID)
    put(5, 9)
    t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(5) } })
    inv = t.useTerrain.getState().inventory
    return { aurora: inv.hotbar.indexOf(db.AURORA_ID), charge: inv.hotbar.indexOf(db.QUARRY_ID), block: inv.hotbar.indexOf(5) }
  })
  console.log(`${size.name}: slots ${JSON.stringify(slots)}`)
  if (TAG === 'before') await page.addStyleTag({ content: '.terrain-held--aurora { display: none !important; }' })
  const choose = (slot) => page.evaluate(async (n) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(n) }, slot)
  for (const item of ITEMS) {
    if (!(slots[item] >= 0)) { console.log(`FAIL ${size.name} ${item}: no slot for it`); failed++; continue }
    await choose(slots[item])
    await page.waitForTimeout(4000)
    await page.evaluate(() => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = 0 } })
    await page.waitForTimeout(400)
    const check = await page.evaluate(() => {
      const held = [...document.querySelectorAll('.terrain-held, .terrain-compiler')].filter((e) => getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length > 0 && e.querySelector('canvas, .terrain-held__cube'))
      const b = document.querySelector('button.walklook')
      const r = b?.getBoundingClientRect()
      const top = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null
      return { held: held.map((e) => e.className.toString().split(' ').filter((c) => c.startsWith('terrain-held--')).join(' ') || 'terrain-held'), ball: !!b, finger: !!b && !!top && b.contains(top) }
    })
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-${item}.png`, timeout: 180_000 })
    const ok = (TAG === 'before' && item === 'aurora' ? check.held.length === 0 : check.held.length > 0) && (!check.ball || check.finger)
    if (!ok) failed++
    const line = `${ok ? 'ok  ' : 'FAIL'} ${size.name} ${item}: in hand ${check.held.length ? check.held.join(', ') : 'NOTHING'}; LOOK ball ${check.ball ? (check.finger ? 'shown, a finger finds it' : 'shown, a finger finds something else') : 'not shown'}`
    console.log(line); lines.push(line)
  }
  if (errors.length) { failed++; lines.push(`FAIL ${size.name}: page errors: ${[...new Set(errors)].join('; ')}`) }
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/${TAG}-checks.txt`, lines.join('\n') + '\n')
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
