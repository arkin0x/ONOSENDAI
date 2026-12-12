/**
 * flare-two-device.mjs: a beacon flare lit by one pubkey and seen by another
 * (owner, 2026-12-11: "I got the notification, and I see the persistent HUD
 * chip ... what I don't see is the visual").
 *
 * Two throwaway keys, two browser contexts (the LIGHTER and the WITNESS, each
 * with its own storage), both LIVE, and one fake relay here that keeps every
 * event and sends each to the subscriptions it matches. Every WebSocket is
 * answered by it and every other non-localhost request is aborted: nothing
 * reaches a real relay. The work asked of a flare is lowered to BITS on both
 * pages (setFlareBitsForTest), so the real miner finishes in a moment.
 *
 * | Case | What is checked |
 * |---|---|
 * | tutorial | a fresh witness, the first-arrival tutorial running: the flare reaches it, and its plume is drawn where it burns once VIEW takes it there |
 * | after | the same once the tutorial is set aside (LATER) |
 *
 * For each: the flare in the witness's store, the chip, whether the scene
 * draws its plume (the beacon-flares group's children), from where the
 * witness stands and after VIEW from the chip; a shot of each.
 *
 *   node scripts/flare-two-device.mjs http://localhost:5317 /path/to/out
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19, matchFilter } from 'nostr-tools'
import fs from 'node:fs'

const url = process.argv[2] ?? 'http://localhost:5317'
const out = process.argv[3] ?? '/tmp/flare-two-device'
const BITS = Number(process.env.BITS ?? 12)
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//

// ---- the relay ----
const store = []
const subs = new Set()
const stats = { aborted: 0, published: {} }
function answer(filters) {
  const hit = store.filter((e) => filters.some((f) => matchFilter(f, e)))
  hit.sort((a, b) => b.created_at - a.created_at)
  return hit.slice(0, Math.min(500, ...filters.map((f) => f.limit ?? Infinity)))
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = []
const ok = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`) }

async function device(name) {
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  const nsec = nip19.nsecEncode(sk)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => { stats.aborted++; return r.abort() })
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    const mine = new Map()
    ws.onClose(() => { for (const s of mine.values()) subs.delete(s) })
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') {
        const [, id, ...filters] = m
        for (const ev of answer(filters)) ws.send(JSON.stringify(['EVENT', id, ev]))
        ws.send(JSON.stringify(['EOSE', id]))
        const s = { ws, id, filters }; mine.set(id, s); subs.add(s)
      } else if (m[0] === 'CLOSE') { const s = mine.get(m[1]); if (s) { subs.delete(s); mine.delete(m[1]) } }
      else if (m[0] === 'EVENT') {
        const ev = m[1]
        stats.published[ev.kind] = (stats.published[ev.kind] ?? 0) + 1
        if (!store.some((e) => e.id === ev.id)) store.push(ev)
        ws.send(JSON.stringify(['OK', ev.id, true, '']))
        for (const s of subs) if (s.filters.some((f) => matchFilter(f, ev))) s.ws.send(JSON.stringify(['EVENT', s.id, ev]))
      } else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: store.filter((e) => m.slice(2).some((f) => matchFilter(f, e))).length }]))
    })
  })
  await ctx.addInitScript(([pk, ns]) => {
    try {
      localStorage.setItem('onosendai:live', '1')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch {}
  }, [pk, nsec])
  const d = { name, pk, ctx, page: await ctx.newPage() }
  d.page.on('pageerror', (e) => console.log(`${name} pageerror: ${e.message}`))
  d.page.setDefaultNavigationTimeout(120_000)
  // A loaded machine draws slowly in software GL: a shot may take a while.
  d.page.setDefaultTimeout(120_000)
  return d
}

/** What the witness's scene makes of the flares: the store, the tutorial, the plumes the scene holds. */
async function seen(d) {
  return d.page.evaluate(async () => {
    const fl = await import('/src/store/useFlares.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const tut = (await import('/src/store/useTutorial.ts')).useTutorial.getState()
    const { plumesFrom } = await import('/src/scene/Flares.tsx')
    const { drawnAnchor } = await import('/src/scene/TerrainLayer.tsx')
    const shown = fl.shownNow()
    const reach = plumesFrom(shown, drawnAnchor(), cs.anchorPlane)
    const chip = !!document.querySelector('.statchip--flare')
    const group = window.__scene?.getObjectByName?.('beacon-flares')
    const drawn = group ? group.children.length : -1
    return { live: fl.useFlares.getState().live.length, shown: shown.length, inReach: reach.length, drawn, tutorial: tut.active, chip, anchor: `${cs.anchor.x},${cs.anchor.y},${cs.anchor.z}`, plane: cs.anchorPlane, at: fl.useFlares.getState().live[0] ? `${fl.useFlares.getState().live[0].at.x},${fl.useFlares.getState().live[0].at.y},${fl.useFlares.getState().live[0].at.z} p${fl.useFlares.getState().live[0].plane}` : null }
  })
}

async function open(d, path = '/?flare=all') {
  await d.page.goto(url + path, { waitUntil: 'domcontentloaded' })
  await d.page.waitForFunction(() => !!document.querySelector('canvas'), null, { timeout: 120_000 })
  await sleep(10_000)
  await d.page.evaluate(async (bits) => { (await import('/src/store/useFlares.ts')).setFlareBitsForTest(bits) }, BITS)
}

async function light(d) {
  const why = await d.page.evaluate(async () => {
    const fl = await import('/src/store/useFlares.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const a = cs.position
    return fl.lightFlare(42, { x: a.x, y: a.y, z: a.z + 3n }, cs.plane)
  })
  if (why) throw new Error(`${d.name} could not light: ${why}`)
  const end = Date.now() + 120_000
  while (Date.now() < end) {
    if (store.some((e) => e.kind === 13334 && e.pubkey === d.pk)) return
    await sleep(500)
  }
  throw new Error(`${d.name}: no flare reached the relay`)
}

async function caseOf(label, setAside) {
  const lighter = await device(`lighter-${label}`)
  const witness = await device(`witness-${label}`)
  await open(witness)
  if (setAside) {
    await witness.page.keyboard.press('Escape')
    await witness.page.getByRole('button', { name: 'LATER' }).click({ timeout: 3000 }).catch(() => {})
    await sleep(1000)
  }
  await open(lighter)
  await lighter.page.keyboard.press('Escape')
  await lighter.page.getByRole('button', { name: 'LATER' }).click({ timeout: 3000 }).catch(() => {})
  await light(lighter)
  await sleep(4000)
  const where = await seen(witness)
  console.log(`${label} witness where it stands:`, JSON.stringify(where))
  ok(`${label}: the flare reaches the witness`, where.live === 1 && where.chip, JSON.stringify(where))
  await witness.page.screenshot({ path: `${out}/${label}-witness-standing.png` })
  // Stood beside it: the witness's view put at the flare, as if it walked there.
  await witness.page.evaluate(async () => {
    const f = (await import('/src/store/useFlares.ts')).useFlares.getState().live[0]
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    cs.viewAt({ x: f.at.x + 6n, y: f.at.y, z: f.at.z + 6n }, f.plane, 'beside')
  })
  await sleep(5000)
  const beside = await seen(witness)
  console.log(`${label} witness beside it:`, JSON.stringify(beside))
  ok(`${label}: beside it its plume is drawn`, beside.drawn === 1, JSON.stringify(beside))
  await witness.page.screenshot({ path: `${out}/${label}-witness-beside.png` })
  // SPECTATE, as the chip's own tap does (store/flareView.ts spectateFlare).
  await witness.page.evaluate(async () => {
    const f = (await import('/src/store/useFlares.ts')).useFlares.getState().live[0]
    ;(await import('/src/store/flareView.ts')).spectateFlare(f)
  })
  await sleep(5000)
  const viewed = await seen(witness)
  console.log(`${label} witness after VIEW:`, JSON.stringify(viewed))
  ok(`${label}: after VIEW its plume is drawn`, viewed.drawn === 1, JSON.stringify(viewed))
  await witness.page.screenshot({ path: `${out}/${label}-witness-view.png` })
  await lighter.page.screenshot({ path: `${out}/${label}-lighter.png` })
  await lighter.ctx.close()
  await witness.ctx.close()
}

try {
  if (!process.env.ONLY || process.env.ONLY === 'tutorial') await caseOf('tutorial', false)
  if (!process.env.ONLY || process.env.ONLY === 'after') await caseOf('after', true)
} catch (e) {
  console.log('ERROR', e.message)
}
console.log('published kinds', JSON.stringify(stats.published), 'aborted requests', stats.aborted)
await browser.close()
const failed = results.filter((r) => !r.pass)
console.log(failed.length ? `${failed.length} FAILED` : 'ALL PASS')
process.exit(failed.length ? 1 : 0)
