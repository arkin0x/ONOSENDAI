/**
 * materials-shots.mjs: the seven materials, end to end in a page as anyone opens it: the ingredients (given here), a Hullplate
 * sandwich placed in the air with PLACE itself, the words at the cross, a real SMASH, the prize taken, the seven stood
 * in a row, then the bag, the CODEX, the BLUEPRINT tool's blocks and a material's card. At 390x844 and 1440x900, in
 * LOCAL with a throwaway key; every socket is answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/materials-shots.mjs http://localhost:5341 <out dir> [tag]
 * Run on a build without materials (tag `before`) it takes the same views of what that build has.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'materials-shots'
const TAG = process.argv[4] ?? 'after'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ w: 1440, h: 900, touch: false }, { w: 390, h: 844, touch: true }].filter((s) => !process.env.W || Number(process.env.W) === s.w)
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${TAG}-${name}-${s}.png` }); console.log(`${s} ${name}`) }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(6000)
  // Open air all round, yours to build in.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
  })
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; for (const [id, n] of (await import('/src/lib/materials/materialGrant.ts')).KIT) t.getState().carry(id, n) })
  await page.waitForTimeout(6000)
  console.log(s, 'bag', JSON.stringify(await page.evaluate(async () => { const i = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory; return [i.counts, i.hotbar] })))
  await shot('start')
  if (TAG !== 'before') {
    // The blueprints the ingredients earned together: one notice, and what its OPEN shows.
    console.log(s, 'notice', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.bp-unlock__kicker, .bp-unlock__name')].map((e) => e.textContent))))
    await page.locator('.bp-unlock__open').click()
    // The dev server mounts everything twice (StrictMode), which empties the bag's choice of tab; the live build does not.
    await page.waitForTimeout(600)
    await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('blueprints'))
    await page.waitForTimeout(2000)
    await shot('notice-open')
    console.log(s, 'notices left', await page.evaluate(async () => { const n = (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.getState().queue.length; (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false); return n }))
    await page.waitForTimeout(800)
  }
  // Chips put away, so the scene is in view.
  await page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }))
  const place = (blocks) => page.evaluate(async (blocks) => {
    const t = await import('/src/store/useTerrain.ts')
    const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    const st = () => t.useTerrain.getState()
    let n = 0
    for (const [x, y, z, id] of blocks) {
      if (!st().inventory.hotbar.includes(id)) st().assignSlot(id, 8)
      st().selectSlot(st().inventory.hotbar.indexOf(id))
      if (st().place(null, { cell: [hx + x, hy + y, hz + z], eye: null })) n++
    }
    return `${n} of ${blocks.length} placed: ${st().message ?? ''}`
  }, blocks)
  if (TAG !== 'before') {
    const sandwich = []
    for (const [y, id] of [[0, 1], [1, 40], [2, 2]]) for (let z = 5; z < 8; z++) for (let x = -1; x <= 1; x++) sandwich.push([x, y, z, id])
    console.log(s, 'sandwich', await place(sandwich))
    await page.evaluate(async () => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.yaw = 0; ti.pitch = 0; const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.getState().selectSlot(inv.hotbar.indexOf(1000)) })
    await page.waitForTimeout(4000)
    console.log(s, 'cross', await page.evaluate(async () => (await import('/src/lib/blueprint/smashPreview.ts')).useSmashPreview.getState().label))
    await shot('sandwich')
    await page.evaluate(async () => (await import('/src/lib/blueprint/smashRun.ts')).holdSmash())
    await page.waitForFunction(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().toys.length > 0, null, { timeout: 60000 }).catch(() => console.log(s, 'NO PRIZE'))
    await page.waitForTimeout(12000)
    await shot('prize')
    // What the prize's label has laid out: its name and the line under it, never one still waiting for a font.
    console.log(s, 'prize label', JSON.stringify(await page.evaluate(() => { const out = []; window.__scene.getObjectByName('prize-toys')?.traverse((o) => { if (typeof o.text === 'string') out.push({ text: o.text, laidOut: o.textRenderInfo?.parameters?.text ?? null, waiting: !!o._isSyncing }) }); return out })))
    await page.evaluate(async () => { const b = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState(); (await import('/src/store/usePrizePick.ts')).usePrizePick.getState().select(b.toys[0]?.rowKey ?? null) })
    await page.waitForTimeout(800)
    await shot('prize-card')
    await page.locator('.prize-card__take').click()
    await page.waitForTimeout(400)
    console.log(s, 'took', await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); return `${t.message} | ${t.inventory.counts[64]}` }))
    // One or two of each material, stood in a row (the rest given here: only the look is asked).
    await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (let id = 65; id <= 70; id++) t.carry(id, 12) })
    const row = []
    for (let i = 0; i < 7; i++) for (const [dx, y] of [[0, 1], [0, 2]]) row.push([(i - 3) * 2 + dx, y, 7, 64 + i])
    for (let x = -7; x <= 7; x++) row.push([x, 0, 7, 1])
    console.log(s, 'row', await place(row))
    await page.waitForTimeout(4000)
    await shot('row')
    console.log(s, 'held back', await page.evaluate(async () => (await import('/src/lib/swarm/swarmGrant.ts')).swarmHeld()))
  }
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await page.waitForTimeout(1500)
  await page.evaluate(() => { const g = [...document.querySelectorAll('.terrain-sheet__grid')].pop(); g?.lastElementChild?.scrollIntoView({ block: 'center' }) })
  await page.waitForTimeout(500)
  await shot('bag')
  const tap = async (sel) => { const l = page.locator(sel).first(); if (await l.count()) { await l.click({ force: true }); await page.waitForTimeout(1200); return true } console.log(s, 'no', sel); return false }
  await tap('.terrain-sheet__icontab[aria-label*="odex" i], .terrain-sheet__icontab[title*="odex" i]')
  await page.evaluate(() => { document.querySelector('.codex__scroll')?.scrollTo(0, 9999) })
  await page.waitForTimeout(800)
  await shot('codex')
  if (await page.locator('.terrain-sheet__tab', { hasText: 'BLUEPRINTS' }).count()) {
    await page.locator('.terrain-sheet__tab', { hasText: 'BLUEPRINTS' }).first().click({ force: true })
    await page.waitForTimeout(1500)
    await page.locator('button', { hasText: /^\s*ALL\b/ }).first().click({ force: true }).catch(() => {})
    await page.waitForTimeout(1500)
    await shot('blueprints')
    if (TAG !== 'before') {
      await page.evaluate(() => { const r = [...document.querySelectorAll('[data-blueprint]')].find((e) => e.getAttribute('data-blueprint').endsWith('game:hullplate')); r?.scrollIntoView({ block: 'center' }); [...(r?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'EXAMINE')?.click() })
      await page.waitForTimeout(2500)
      if (!(await page.locator('.bp-ex, [class*="bp-ex"]').count())) { await page.evaluate(async () => { const m = await import('/src/store/blueprintUnlock.ts'); const b = (await import('/src/store/useBlueprints.ts')).useBlueprints.getState(); m.noteExamineFor(b.cards.find((c) => c.rowKey.endsWith('game:hullplate')).rowKey) }); await page.waitForTimeout(2500) }
      await shot('examine')
      await page.keyboard.press('Escape'); await page.waitForTimeout(500)
    }
  }
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false); const b = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.getState(); b.openTool(); b.createNew(); b.set({ composing: true }) })
  await page.waitForTimeout(2500)
  await page.evaluate(async () => { const b = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool; const cage = new Uint16Array(4096); for (let i = 0; i < 7; i++) cage[4 + i + 16 * 8] = 64 + i; b.setState({ cage, brush: 64 }) })
  await page.evaluate(() => { const p = document.querySelector('.bpt-palette'); if (p) p.scrollLeft = p.scrollWidth })
  await page.waitForTimeout(1200)
  await shot('tool')
  await ctx.close()
}
await browser.close()
console.log('events sent to the stand-in relay:', sent)
