/**
 * held-under-look-shots.mjs - what you hold in TERRAIN, drawn over the LOOK ball, both where they stand (owner,
 * 2026-12-27: "I like the position, but I don't like them being covered"; hud/WalkLookSphere.tsx LookBallPicture).
 *
 *   node scripts/held-under-look-shots.mjs <app address> <out folder> [after|before]
 *
 * Each held thing in turn (the Compiler, the Hammer, the Quarry Charge, the swarm pod, a Glowcore flare, a Genesis
 * shard, a shard of your own, a block, a crafted material) at rest, the View panel's LOOK ball on,, at a 412x915 phone upright, a 2000x1248 tablet and a
 * 915x412 phone on their sides, all touch. "before" puts back how the ball was drawn (its own picture over the hand) by
 * a style on the page, so the same build shows both. Each shot is checked: the button is still the one a finger finds
 * at the ball's middle, the picture stands exactly in the button's box, and nothing else a finger takes or an eye
 * reads (a button, a hotbar slot, the compass, the line by the cross) is under the ball's box. PANELS=1 then opens,
 * in turn, each panel that can stand over the ball's place (the menu, the chain chip, a blueprint, the chat, the view
 * menu, the survey card, the bag, its codex) and checks the ball's button steals no tap from any of them.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?compiler=0'
const OUT = process.argv[3] ?? '/tmp/held-under-look'
const TAG = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })
const SK = Uint8Array.from(Buffer.from('7f3c1d0b9a8e6f5d4c3b2a1908f7e6d5c4b3a29180f7e6d5c4b3a29180f7e6d5', 'hex'))
const PK = getPublicKey(SK); const NS = nip19.nsecEncode(SK)
// SIZES=WxH,WxH... for others (phones on their sides of every height up to 520, where the ball stands beside the column).
const SIZES = (process.env.SIZES ? process.env.SIZES.split(',') : ['412x915', '2000x1248', '915x412'])
  .map((n) => { const [w, h] = n.split('x').map(Number); return { name: n, w, h } })
  .filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name))
const ITEMS = (process.env.ITEMS ? process.env.ITEMS.split(',') : ['compiler', 'hammer', 'charge', 'pod', 'flare', 'genesis', 'shard', 'block', 'material'])
// How the ball was drawn before: its own picture, over everything with the button; no copy under the hand.
const BEFORE = '.orbsquare.walklook.is-under > .benchorb--inside { visibility: visible !important; } .walklook--picture { display: none !important; }'

/**
 * In the page: whether the LOOK button takes a finger anywhere something else is (a 7x7 grid over the ball): where the
 * button is the first thing hit, the next thing hit under it (pointer-events none never counts: the picture, the hand)
 * must be only the scene, or a box the whole screen wide (the page itself). Anything else (a button, a slot, an open
 * panel) is a tap the invisible button steals. Where the button is not first (a panel over it), it takes nothing there.
 */
const STOLEN = () => {
  const b = document.querySelector('button.walklook')
  if (!b || getComputedStyle(b).visibility === 'hidden' || b.getClientRects().length === 0) return { ball: false, stolen: [] }
  const r = b.getBoundingClientRect(), W = innerWidth, H = innerHeight
  const page = (e) => { const k = e.getBoundingClientRect(); return k.width >= W - 1 && k.height >= H - 1 }
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('title') || e.className?.toString().split(' ')[0] || e.tagName).slice(0, 48)
  const stolen = new Set()
  let takes = 0
  for (let i = 1; i <= 7; i++) for (let j = 1; j <= 7; j++) {
    const x = r.left + (r.width * i) / 8, y = r.top + (r.height * j) / 8
    const hits = document.elementsFromPoint(x, y)
    if (!hits.length || !b.contains(hits[0])) continue
    takes++
    const under = hits.find((e) => !b.contains(e) && e.tagName !== 'CANVAS' && e !== document.documentElement && e !== document.body && !page(e))
    if (under) stolen.add(name(under))
  }
  return { ball: true, takes, stolen: [...stolen] }
}
const lines = []
let failed = 0
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: probe'])) }) })
  const page = await ctx.newPage()
  await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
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
  // The View panel's "Look sphere in WALK" on (off for a new device; on, as on the owner's tablet), the controls out.
  await page.evaluate(async () => {
    (await import('/src/store/useLayers.ts')).useLayers.getState().setLayer('walkLookSphere', true)
    ;(await import('/src/store/usePad.ts')).usePad.getState().setOpen(true)
  })
  // Everything held made yours, one slot each (as scripts/held-canvas-shots.mjs), plus the Hammer and a Darkglass.
  const slots = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const hs = await import('/src/lib/terrain/hotbarSlots.ts')
    const fi = await import('/src/lib/flare/flareItem.ts')
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    let inv = db.withCharges(db.withCompiler(t.useTerrain.getState().inventory, 'made'), 3)
    if (!inv.hotbar.some(db.isPod)) inv = db.withMissiles(db.withPod(inv, 'granted'), 24)
    t.useTerrain.setState({ inventory: inv })
    if (!t.useTerrain.getState().inventory.hotbar.includes(fi.flareSlotOf(42))) t.useTerrain.getState().gainFlare(42)
    inv = t.useTerrain.getState().inventory
    // One slot each, nothing else on the bar: the Compiler, the Charge, the pod and the flare where they are, the rest emptied.
    const keep = [db.COMPILER_ID, db.QUARRY_ID, fi.flareSlotOf(42)]
    inv = { ...inv, held: [], hotbar: inv.hotbar.map((id) => (keep.includes(id) || db.isPod(id) ? id : 0)) }
    const free = () => inv.hotbar.findIndex((id, i) => !id && !(inv.held ?? [])[i])
    const put = (id, n) => { const at = free(); inv = { ...inv, hotbar: inv.hotbar.map((x, i) => (i === at ? id : x)), counts: n ? { ...inv.counts, [id]: n } : inv.counts } }
    put(197, 5)
    put(db.HAMMER_ID); inv = { ...inv, hammer: 'found' }
    put(66, 5)
    const F = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
    const v = [], f = []
    for (const { at: o, size, c } of [{ at: [-3, 0, -3], size: [6, 1, 6], c: [0.55, 0.45, 0.35] }, { at: [-1, 1, -1], size: [2, 26, 2], c: [0.9, 0.85, 0.7] }, { at: [-1, 27, -1], size: [2, 3, 2], c: [1, 0.6, 0.15] }]) {
      const base = v.length
      for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [o[0] + x * size[0], o[1] + y * size[1], o[2] + z * size[2]], c })
      for (const tri of F) f.push(tri.map((k) => k + base))
    }
    const made = useWorkshop.getState().addShard({ unit: 0, extent: 64, mode: 'solid', vertices: v, faces: f, up: false, spin: 0 }, 'Candle Stand')
    if (made) await made.saved
    inv = hs.withHeld(inv, { kind: 'shard', id: made.id, name: 'Candle Stand' }, free())
    if (!inv.hotbar.includes(5)) put(5, 9)
    else inv = { ...inv, counts: { ...inv.counts, 5: 9 } }
    t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(5) } })
    inv = t.useTerrain.getState().inventory
    return {
      compiler: inv.hotbar.indexOf(db.COMPILER_ID), hammer: inv.hotbar.indexOf(db.HAMMER_ID), charge: inv.hotbar.indexOf(db.QUARRY_ID), pod: inv.hotbar.findIndex(db.isPod),
      flare: inv.hotbar.indexOf(fi.flareSlotOf(42)), genesis: inv.hotbar.indexOf(197), shard: (inv.held ?? []).findIndex((h) => h?.kind === 'shard'),
      block: inv.hotbar.indexOf(5), material: inv.hotbar.indexOf(66),
    }
  })
  console.log(`${size.name}: slots ${JSON.stringify(slots)}`)
  if (TAG === 'before') await page.addStyleTag({ content: BEFORE })
  const choose = (slot) => page.evaluate(async (n) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(n) }, slot)
  for (const item of ITEMS) {
    if (slots[item] < 0) { console.log(`FAIL ${size.name} ${item}: no slot for it`); failed++; continue }
    // The Hammer is held only before the Compiler is yours (it takes the Hammer's place): for its shot the Compiler is
    // set aside, then given back.
    await page.evaluate(async (h) => {
      const t = await import('/src/store/useTerrain.ts')
      const inv = t.useTerrain.getState().inventory
      if (h && inv.compiler) { window.__compilerAside = inv.compiler; t.useTerrain.setState({ inventory: { ...inv, compiler: undefined } }) }
      if (!h && window.__compilerAside) { t.useTerrain.setState({ inventory: { ...inv, compiler: window.__compilerAside } }); window.__compilerAside = undefined }
    }, item === 'hammer')
    await choose(slots[item])
    await page.waitForTimeout(3500)
    await page.evaluate(() => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = 0 } })
    await page.waitForTimeout(400)
    const drawn = await page.evaluate(() => [...document.querySelectorAll('.terrain-held, .terrain-compiler')].some((e) => getComputedStyle(e).visibility !== 'hidden' && e.querySelector('canvas, .terrain-held__cube')))
    const check = await page.evaluate(() => {
      const b = document.querySelector('button.walklook'), p = document.querySelector('.walklook--picture')
      if (!b) return { ball: false }
      const r = b.getBoundingClientRect(), q = p?.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      // Whatever else on the page takes a finger or is read, under the ball's box: it would draw over the ball's
      // picture while the ball's button took its taps.
      const seen = (e) => { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false; const k = e.getBoundingClientRect(); return k.width > 0 && k.height > 0 }
      const under = [...document.querySelectorAll('button, .terrain-slot, .compass-3d:not(.compass-3d--hidden), .terrain-hint > *, .hudline, .walkstick-home, .chatdock__chip')]
        .filter((e) => !b.contains(e) && !e.contains(b) && seen(e))
        .map((e) => { const k = e.getBoundingClientRect(); const x = Math.min(r.right, k.right) - Math.max(r.left, k.left), y = Math.min(r.bottom, k.bottom) - Math.max(r.top, k.top); return x > 0.5 && y > 0.5 ? `${(e.getAttribute('aria-label') || e.className.toString().split(' ')[0] || e.tagName).slice(0, 40)} ${x.toFixed(0)}x${y.toFixed(0)}` : null })
        .filter(Boolean)
      return { ball: true, box: [r.left, r.top, r.width, r.height].map((x) => +x.toFixed(1)), finger: !!top && b.contains(top), picture: q ? [q.left, q.top, q.width, q.height].map((x) => +x.toFixed(1)) : null, under }
    })
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-${item}.png`, timeout: 180_000 })
    const same = check.picture && check.box && check.picture.every((x, i) => Math.abs(x - check.box[i]) < 0.6)
    const st = await page.evaluate(STOLEN)
    if (st.stolen.length) check.under.push(...st.stolen.map((x) => `${x} (taken by LOOK)`))
    const ok = check.ball && check.finger && drawn && (TAG === 'before' || (same && check.under.length === 0))
    if (!ok) failed++
    const line = `${ok ? 'ok  ' : 'FAIL'} ${size.name} ${item}: LOOK ball ${check.ball ? `at ${check.box}` : 'not shown'}; a finger at its middle ${check.finger ? 'finds the ball' : 'finds something else'}; picture ${check.picture ? (same ? 'in the same box' : `at ${check.picture}`) : 'none'}; the hand ${drawn ? 'drawn' : 'NOT drawn'}; under the ball ${check.under?.length ? check.under.join(', ') : 'nothing'}`
    console.log(line); lines.push(line)
  }
  // PANELS=1: with the Compiler in hand, each panel that can open over the ball's place, in turn.
  if (process.env.PANELS) {
    await choose(slots.compiler)
    await page.waitForTimeout(2500)
    const esc = async () => { for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250) } }
    const tapIf = async (loc) => { if (!(await loc.count())) return false; await loc.first().click({ force: true, timeout: 3000 }).catch(() => {}); return true }
    const PANELS = {
      base: { open: async () => true, close: async () => {} },
      menu: { open: () => tapIf(page.getByRole('button', { name: 'Show panels' })), close: async () => { await tapIf(page.getByRole('button', { name: 'Hide panels' })); await esc() } },
      chain: { open: () => tapIf(page.locator('.chipfold, .chainchip, [aria-label*="chain" i]').filter({ hasText: 'CHAIN' })), close: esc },
      blueprint: { open: () => tapIf(page.locator('.bp-unlock__open')), close: async () => { await esc(); await tapIf(page.locator('.terraindock__btn--bag.is-on')) } },
      chat: { open: () => tapIf(page.locator('.chatdock__chip')), close: esc },
      view: { open: () => tapIf(page.locator('.compass-3d')), close: esc },
      card: { open: async () => { if (await tapIf(page.getByRole('button', { name: 'Survey card (G)' }))) return true; await page.keyboard.press('g'); return true }, close: esc },
      bag: { open: () => tapIf(page.locator('.terraindock__btn--bag')), close: async () => { await tapIf(page.locator('.terraindock__btn--bag.is-on')); await esc() } },
      codex: { open: async () => { await tapIf(page.locator('.terraindock__btn--bag')); await page.waitForTimeout(800); return tapIf(page.locator('[role="tab"][data-tab="codex"]')) }, close: async () => { await tapIf(page.locator('.terraindock__btn--bag.is-on')); await esc() } },
    }
    for (const [pn, pv] of Object.entries(PANELS)) {
      const opened = await pv.open()
      await page.waitForTimeout(1500)
      const c = await page.evaluate(STOLEN)
      await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-panel-${pn}.png`, timeout: 180_000 })
      const ok = !c.ball || c.stolen.length === 0
      if (!ok) failed++
      const line = `${ok ? 'ok  ' : 'FAIL'} ${size.name} panel ${pn}${opened ? '' : ' (no way to open it here)'}: LOOK ${c.ball ? `takes ${c.takes}/49 points of its box` : 'not shown'}; taps it would steal: ${c.stolen.length ? c.stolen.join(', ') : 'none'}`
      console.log(line); lines.push(line)
      await pv.close()
      await page.waitForTimeout(800)
    }
  }
  if (errors.length) { failed++; lines.push(`FAIL ${size.name}: page errors: ${[...new Set(errors)].join('; ')}`) }
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/${TAG}-checks.txt`, lines.join('\n') + '\n')
console.log(failed ? `${failed} checks FAILED` : 'all checks ok')
process.exit(failed ? 1 : 0)
