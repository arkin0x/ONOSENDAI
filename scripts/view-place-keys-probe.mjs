/**
 * view-place-keys-probe.mjs: what VIEW's flying keys move while a shard is lined up in VIEW (owner, 2026-12-18: "when
 * i'm trying to place a shard in VIEW mode, my WASDRF moves the camera instead of the object in view flight mode").
 *
 * VIEW opens from MAIN, the cursor three cells off you, PLACE HERE lines a small shard up (the cards up, NUDGE shut).
 * Then each key in KEYS is held for HOLD_MS and let go, and after a pause the probe prints how far the cursor (where
 * the shard stands) and the camera moved. With FLOW=main the shard is lined up over MAIN first and VIEW opened after.
 *
 * Nothing reaches a relay: every non-localhost request is refused, every socket is answered here, LOCAL is set before
 * load, and nothing is placed (CANCEL only).
 *
 * Usage: start the dev server (npx vite --port 5341), then
 *   node scripts/view-place-keys-probe.mjs [http://localhost:5341/] [label]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5341/'
const LABEL = process.argv[3] ?? 'probe'
const KEYS = (process.env.KEYS ?? 'KeyW,KeyS,KeyA,KeyD,KeyR,KeyF,KeyC').split(',')
const HOLD_MS = Number(process.env.HOLD_MS ?? 600)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`[${LABEL}] page error: ${e.message}`))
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
if (!entered) { console.log(`[${LABEL}] TERRAIN did not open`); await browser.close(); process.exit(1) }
await page.waitForTimeout(2500)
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
await page.waitForTimeout(800)

// CLICK=1: before anything is lined up, a mouse's click in VIEW (owner, 2026-12-18: "clicking somewhere with the mouse
// does not put my cursor there. it should, just like tapping does"), then a drag of the same button (the orbit's).
if (process.env.CLICK) {
  await page.evaluate(async () => { (await import('/src/store/viewToggle.ts')).pressView() })
  await page.waitForTimeout(2500)
  const cursor = () => page.evaluate(async () => { const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().cursor; return [c.x, c.y, c.z].map(String) })
  const box = await page.locator('canvas').first().boundingBox()
  const at = { x: box.x + box.width * 0.62, y: box.y + box.height * 0.4 }
  let before = await cursor()
  await page.mouse.click(at.x, at.y)
  await page.waitForTimeout(1500)
  let after = await cursor()
  console.log(`[${LABEL}] click: cursor moved ${before.map((v, i) => String(BigInt(after[i]) - BigInt(v))).join(',')}`)
  await page.screenshot({ path: `/tmp/view-click-${LABEL}.png` })
  before = after
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x - 60, at.y + 20, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(1500)
  after = await cursor()
  console.log(`[${LABEL}] drag: cursor moved ${before.map((v, i) => String(BigInt(after[i]) - BigInt(v))).join(',')}`)
}

const opened = await page.evaluate(async (flow) => {
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
  const hp = await import('/src/store/hotbarPlace.ts')
  const vt = await import('/src/store/viewToggle.ts')
  if (flow === 'main') {
    const p = cs.getState().position
    cs.setState({ placeAim: { x: p.x + 3n, y: p.y, z: p.z } })
    hp.placeHeldFromMain()
    await new Promise((r) => setTimeout(r, 800))
    vt.pressView()
  } else {
    if (!cs.getState().viewing()) vt.pressView()
    await new Promise((r) => setTimeout(r, 1500))
    const s = cs.getState()
    s.aimView({ x: s.cursor.x + 3n, y: s.cursor.y, z: s.cursor.z }, s.anchorPlane)
    await new Promise((r) => setTimeout(r, 600))
    hp.placeHeldFromView(() => {})
  }
  return !!(await import('/src/store/useShards.ts')).useShards.getState().pending
}, process.env.FLOW ?? 'view')
console.log(`[${LABEL}] lined up: ${opened}`)
await page.waitForTimeout(2500)
// The mouse over the scene, nothing focused, as a player's would be.
await page.mouse.move(720, 300)

const state = () => page.evaluate(async () => {
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const pad = await import('/src/store/padMode.ts')
  const b = (await import('/src/store/useBuilder.ts')).useBuilder.getState()
  const nudge = (await import('/src/store/nudge.ts')).useNudge.getState().open
  const rig = window.__rig?.()
  return { mode: pad.currentPadMode(), cursor: [cs.cursor.x, cs.cursor.y, cs.cursor.z].map(String), cam: rig?.position?.map((n) => +n.toFixed(2)), builder: { active: b.active, quiet: b.quiet }, nudge, pending: !!(await import('/src/store/useShards.ts')).useShards.getState().pending, focus: document.activeElement?.className ?? document.activeElement?.tagName }
})
const diff = (a, b) => a.map((v, i) => String(BigInt(b[i]) - BigInt(v))).join(',')
const camDiff = (a, b) => (a && b ? a.map((v, i) => +(b[i] - v).toFixed(2)).join(',') : 'n/a')
const start = await state()
console.log(`[${LABEL}] start ${JSON.stringify(start)}`)
for (const key of KEYS) {
  const before = await state()
  // Sampled while held and after: the cursor's move from where it stood, then the camera's.
  const samples = []
  const sample = async (t) => { const n = await state(); samples.push(`${t}:${diff(before.cursor, n.cursor)}|${camDiff(before.cam, n.cam)}`) }
  await page.keyboard.down(key)
  for (let t = 300; t <= HOLD_MS; t += 300) { await page.waitForTimeout(300); await sample(`h${t}`) }
  await page.keyboard.up(key)
  for (let t = 500; t <= Number(process.env.WAIT_MS ?? 4000); t += 500) { await page.waitForTimeout(500); await sample(`r${t}`) }
  if (process.env.TIMELINE) console.log(`[${LABEL}] ${key} timeline ${samples.join('  ')}`)
  const after = await state()
  console.log(`[${LABEL}] ${key}: cursor moved ${diff(before.cursor, after.cursor)}; camera moved ${camDiff(before.cam, after.cam)}; mode ${after.mode}, pending ${after.pending}, nudge ${after.nudge}`)
}
await page.screenshot({ path: `/tmp/view-place-keys-${LABEL}.png` })
await browser.close()
