/**
 * held-shard-probe.mjs: a shard in hand in MAIN (owner, 2026-12-05: "I should see an appropriately sized version of it
 * held in the bottom right just like the blocks and compiler and quarry charges are held"). On a phone held upright
 * with a finger (412 by 915) and a desktop with a mouse (1280 by 800): three shards of your own make, a tall candle
 * stand, a wide platform and a small gem, each chosen in turn and shot, a block for comparison, then the frame time
 * over a few seconds with a shard in hand against an empty hand.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set before
 * load, and nothing is placed or sent.
 *
 * Usage: start the dev server (npx vite --port 5311), then
 *   node scripts/held-shard-probe.mjs [http://localhost:5311/] [out dir] [label]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5311/'
const OUT = process.argv[3] ?? '/tmp/held-shard-probe'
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
  // Three shards of your own make, on slots 4, 5 and 6: a cuboid each, coloured, of very different shapes.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    const { withHeld } = await import('/src/lib/terrain/hotbarSlots.ts')
    const F = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
    const cuboids = (list) => {
      const v = [], f = []
      for (const { at, size, c } of list) {
        const base = v.length
        for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [at[0] + x * size[0], at[1] + y * size[1], at[2] + z * size[2]], c })
        for (const tri of F) f.push(tri.map((k) => k + base))
      }
      return { v, f }
    }
    const shapes = [
      // A candle stand: a foot, a tall stem, a flame on top.
      ['Candle Stand', [{ at: [-3, 0, -3], size: [6, 1, 6], c: [0.55, 0.45, 0.35] }, { at: [-1, 1, -1], size: [2, 26, 2], c: [0.9, 0.85, 0.7] }, { at: [-1, 27, -1], size: [2, 3, 2], c: [1, 0.6, 0.15] }]],
      // A platform: wide and flat, with a rim.
      ['Platform', [{ at: [-30, 0, -30], size: [60, 2, 60], c: [0.35, 0.6, 0.9] }, { at: [-30, 2, -30], size: [60, 1, 3], c: [0.9, 0.9, 1] }]],
      // A gem: tiny.
      ['Gem', [{ at: [0, 0, 0], size: [1, 1, 1], c: [0.9, 0.2, 0.6] }]],
    ]
    let inv = t.useTerrain.getState().inventory
    let slot = 3
    for (const [label, parts] of shapes) {
      const { v, f } = cuboids(parts)
      const made = useWorkshop.getState().addShard({ unit: 0, extent: 64, mode: 'solid', vertices: v, faces: f, up: false, spin: 0 }, label)
      if (made) await made.saved
      inv = withHeld(inv, { kind: 'shard', id: made.id, name: label }, slot++)
    }
    t.useTerrain.setState({ inventory: { ...inv, slot: 3 }, hint: 3 })
  })
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await page.waitForTimeout(1500)

  const choose = (slot) => page.evaluate(async (slot) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(slot) }, slot)
  const held = () => page.evaluate(() => {
    const el = [...document.querySelectorAll('.terrain-held')].find((h) => getComputedStyle(h).visibility !== 'hidden') ?? document.querySelector('.terrain-held')
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { cls: String(el.className), kind: el.getAttribute('data-held'), visible: getComputedStyle(el).visibility, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), canvases: document.querySelectorAll('canvas').length }
  })
  // Frame time over `ms`: rAF deltas, their median and 95th percentile.
  const frames = (ms) => page.evaluate((ms) => new Promise((done) => {
    const d = []; let last = performance.now(); const end = last + ms
    const tick = (now) => { d.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else { d.sort((a, b) => a - b); done({ n: d.length, p50: +d[Math.floor(d.length / 2)].toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1) }) } }
    requestAnimationFrame(tick)
  }), ms)
  const shot = async (step) => { await page.screenshot({ path: `${OUT}/${LABEL}-${name}-${step}.png`, timeout: 120000 }) }

  for (const [slot, step] of [[3, 'tall'], [4, 'wide'], [5, 'small']]) {
    await choose(slot)
    await page.waitForTimeout(2500)
    console.log(`[${name}] ${step}`, JSON.stringify(await held()))
    await shot(step)
  }
  // A seed and a blueprint: no 3D form, so their icon on a card held there.
  await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { withHeld } = await import('/src/lib/terrain/hotbarSlots.ts')
    let inv = t.getState().inventory
    inv = withHeld(inv, { kind: 'seed', id: 'probe-seed', name: 'Seed' }, 6)
    inv = withHeld(inv, { kind: 'blueprint', id: 'probe-blueprint', name: 'Blueprint' }, 7)
    t.setState({ inventory: inv })
  })
  for (const [slot, step] of [[6, 'seed'], [7, 'blueprint']]) {
    await choose(slot)
    await page.waitForTimeout(1500)
    console.log(`[${name}] ${step}`, JSON.stringify(await held()))
    await shot(step)
  }
  // A block for comparison: the same corner, the same size.
  const block = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const inv = t.getState().inventory
    t.setState({ inventory: { ...inv, hotbar: inv.hotbar.map((v, i) => (i === 2 ? 5 : v)), counts: { ...inv.counts, 5: 9 }, slot: 2 } })
    return true
  })
  await page.waitForTimeout(1500)
  console.log(`[${name}] block`, block, JSON.stringify(await held()))
  await shot('block')
  // Frame time: an empty slot in hand, then a shard.
  await choose(8)
  await page.waitForTimeout(1500)
  const empty = await frames(4000)
  await choose(3)
  await page.waitForTimeout(1500)
  const shard = await frames(4000)
  console.log(`[${name}] frames empty ${JSON.stringify(empty)} shard ${JSON.stringify(shard)}`)
  await ctx.close()
}
await browser.close()
