/**
 * main-place-probe.mjs: PLACE in MAIN with a shard on the hotbar (store/mainPlace.ts; owner, 2026-12-05: "view mode
 * is for VIEWING"). One page per screen, a phone held upright with a finger (412 by 915) and a desktop with a mouse
 * (1280 by 800):
 *   1. MAIN with a shard in slot 5 chosen, before PLACE;
 *   2. PLACE pressed (the button with a finger; E with a mouse): the cards over MAIN, aimed where the cross looks;
 *   3. CANCEL: MAIN again, as it was.
 * It prints what the stores say at each step (the mode, the aim, what is lined up, the line over the cross, whether
 * the mouse is captured) and writes a shot of each.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set
 * before load, and nothing is placed (CANCEL only).
 *
 * Usage: start the dev server (npx vite --port 5311), then
 *   node scripts/main-place-probe.mjs [http://localhost:5311/] [out dir] [label]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/main-place-probe'
const LABEL = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

const SCREENS = [
  { name: '412x915-touch', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1280x800-mouse', viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  // Sockets answered here: a REQ ends at once; an EVENT is never answered and goes nowhere.
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { console.log(`[${name}] TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(3500)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
  })
  await page.waitForTimeout(2500)
  // A shard of your own make (a small cube) on slot 5, chosen; the first-visit steps done; WHAT CHANGED away.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    const { withHeld } = await import('/src/lib/terrain/hotbarSlots.ts')
    const v = []
    for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [x * 4, y * 4, z * 4], c: [0.4, 0.9, 1] })
    const f = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
    const made = useWorkshop.getState().addShard({ unit: 0, extent: 4, mode: 'solid', vertices: v, faces: f, up: false, spin: 0 }, 'Lantern')
    if (made) await made.saved
    const inv = withHeld(t.useTerrain.getState().inventory, { kind: 'shard', id: made.id, name: 'Lantern' }, 4)
    t.useTerrain.setState({ inventory: { ...inv, slot: 4 }, hint: 3 })
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(1500)

  const state = () => page.evaluate(async () => {
    const pad = await import('/src/store/padMode.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sh = (await import('/src/store/useShards.ts')).useShards.getState()
    const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
    const place = document.querySelector('.terrain-act--place')
    const msg = document.querySelector('.terrain-message__text')
    const hex = (p) => (p ? `${p.x - cs.position.x},${p.y - cs.position.y},${p.z - cs.position.z}` : null)
    return {
      mode: pad.currentPadMode(),
      walking: cs.walking,
      aimFromYou: hex(cs.placeAim),
      lined: sh.pending ? sh.pending.type : null,
      cards: !!document.querySelector('.deploybar'),
      title: document.querySelector('.deploybar__title')?.textContent ?? null,
      placeDim: !!place && place.className.includes('is-dim'),
      line: msg ? { text: msg.textContent, className: msg.className, spacing: getComputedStyle(msg).letterSpacing } : null,
      message: t.message,
      mouseCaptured: !!document.pointerLockElement,
      fps: await new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n) }; requestAnimationFrame(f) }),
    }
  })
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${LABEL}-${name}-${step}.png`, timeout: 120000 }) }

  // The mouse captured first, as MAIN has it on a desktop (a click on the scene).
  if (!opts.hasTouch) { await page.mouse.click(opts.viewport.width / 2, opts.viewport.height / 3); await page.waitForTimeout(600) }
  console.log(`[${name}] 1 held`, JSON.stringify(await state()))
  await shot('1-held')
  // PLACE: the button with a finger, E with a mouse.
  if (opts.hasTouch) {
    const box = await page.locator('.terrain-act--place').boundingBox()
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  } else await page.keyboard.press('KeyE')
  await page.waitForTimeout(2500)
  console.log(`[${name}] 2 PLACE`, JSON.stringify(await state()))
  await shot('2-place')
  // CANCEL (where there are cards).
  const cancel = page.locator('.deploybar__cancel')
  if (await cancel.count()) {
    if (opts.hasTouch) { const b = await cancel.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2) } else await cancel.click()
    await page.waitForTimeout(1500)
    console.log(`[${name}] 3 CANCEL`, JSON.stringify(await state()))
    await shot('3-cancel')
  }
  await ctx.close()
}
await browser.close()
