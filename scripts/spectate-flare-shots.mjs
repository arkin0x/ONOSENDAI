/**
 * spectate-flare-shots.mjs: what a brand-new identity sees of someone else's
 * beacon flare, and how soon SPECTATE shows that someone where they stand
 * (lib/spectator.ts; scene/Flares.tsx). A timed sequence of shots, headless.
 *
 * The page reads the relays as any visitor does (REQ, CLOSE and COUNT go
 * through), but nothing it would publish leaves: every EVENT and AUTH is
 * answered OK here and dropped. The flare is never published anywhere: it is
 * made here for the spectated pubkey at its newest action's coordinate, at 8
 * bits of work (the page is told to accept 8 for the shots only), and handed
 * straight to the page's flare store, as scripts/flare-shots.mjs does.
 *
 * Usage: start the dev server (npx vite --port 5431), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/spectate-flare-shots.mjs http://localhost:5431 <out dir> <newest action json> [label]
 * where the newest action is the spectated pubkey's newest kind 3333 event
 * (nak req -k 3333 -a <hex> -l 1 wss://relay.onosendai.tech).
 */
import { chromium } from 'playwright'
import { getEventHash } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5431'
const OUT = process.argv[3] ?? 'spectate-shots'
const HEAD = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'))
const LABEL = process.argv[5] ?? 'run'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const BITS = 8
const lz = (hex) => { let n = 0; for (const c of hex) { const v = parseInt(c, 16); if (v === 0) { n += 4; continue } n += Math.clz32(v) - 28; break } return n }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
const blocked = { events: 0, auth: 0, posts: 0 }
// Reads only: anything but a GET to another host is refused.
await ctx.route((u) => !LOCAL.test(u.toString()), (r) => {
  if (r.request().method() !== 'GET') { blocked.posts++; return r.abort() }
  return r.continue()
})
await ctx.routeWebSocket(/.*/, (ws) => {
  const server = ws.connectToServer()
  if (LOCAL.test(ws.url())) return
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'EVENT') { blocked.events++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])); return }
    if (m[0] === 'AUTH') { blocked.auth++; return }
    server.send(raw)
  })
})
const page = await ctx.newPage()
/** A shot, or a line saying it could not be taken (a busy machine can hold the page's frame past the timeout). */
const shot = (path) => page.screenshot({ path, timeout: 60_000 }).catch((e) => console.log(`no shot ${path}: ${e.message.split('\n')[0]}`))
page.setDefaultNavigationTimeout(120_000)
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
// The page's own instance of an app module: the dev server may serve the app a module under a ?t= stamp, and a
// plain import of the path would load a second copy whose stores the app never reads.
await page.addInitScript(() => {
  window.__mod = (p) => {
    const seen = performance.getEntriesByType('resource').map((e) => e.name).find((n) => { try { return new URL(n).pathname === p } catch { return false } })
    return import(seen ?? p)
  }
})
// A fresh private tab: nothing stored, so the app makes a new key on this load (a first arrival).
await page.goto(`${BASE}/`)
await page.waitForSelector('canvas', { timeout: 90_000 })
await page.waitForTimeout(12_000)

const state = () => stateOnce().catch(() => stateOnce())
const stateOnce = () => page.evaluate(async (pk) => {
  const cs = (await window.__mod('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const fl = await window.__mod('/src/store/useFlares.ts')
  const sc = await window.__mod('/src/scene/Flares.tsx')
  const tut = (await window.__mod('/src/store/useTutorial.ts')).useTutorial.getState()
  const shown = tut.active ? [] : sc.plumesFrom(fl.shownNow(), cs.anchor, cs.anchorPlane)
  return {
    me: cs.identity.pubkey.slice(0, 8),
    tutorial: tut.active,
    anchor: `${cs.anchor.x},${cs.anchor.y},${cs.anchor.z}`,
    anchorPlane: cs.anchorPlane,
    spectate: cs.spectate ? { status: cs.spectate.status, actions: cs.spectate.actions.length } : null,
    flaresLive: fl.useFlares.getState().live.length,
    plumes: shown.filter((f) => f.pubkey === pk).length,
    flareMarker: !!document.querySelector('.target--flare'),
    farLine: !!document.querySelector('.target--flare-far'),
    chip: !!document.querySelector('.statchip--flare'),
    row: [...document.querySelectorAll('.instruments .statchip, .instruments [class*=statchip-wrap]')].map((e) => e.className.split(' ')[0] + (e.style.display === 'none' ? ':hidden' : '')).join(' '),
    instruments: document.querySelector('.instruments')?.className ?? null,
    walking: cs.walking,
    terrain: (await window.__mod('/src/store/useTerrain.ts')).useTerrain.getState().active,
    targets: document.querySelectorAll('.target').length,
    statusrows: [...document.querySelectorAll('.statusrow')].map((r) => [...r.children].map((c) => (typeof c.className === 'string' ? c.className.split(' ').slice(0, 2).join('.') : '') + (getComputedStyle(c).display === 'none' ? ':none' : '')).join(',')).join(' | '),
  }
}, HEAD.pubkey)

// The flare, at the spectated pubkey's newest action.
const t = await page.evaluate(async (head) => {
  const ev = await window.__mod('/src/lib/events.ts')
  const fe = await window.__mod('/src/lib/flare/flareEvent.ts')
  ;(await window.__mod('/src/store/useFlares.ts')).setFlareBitsForTest(8)
  const a = ev.parseAction(head)
  return { t: fe.flareTemplate({ at: a.position, plane: a.plane, block: 42, chainId: head.id, createdAt: Math.floor(Date.now() / 1000) - 5 }), at: `${a.position.x},${a.position.y},${a.position.z}`, plane: a.plane }
}, HEAD)
let flare
for (let n = 0; ; n++) {
  const e = { ...t.t, pubkey: HEAD.pubkey, tags: [...t.t.tags, ['nonce', String(n), String(BITS)]] }
  const id = getEventHash(e)
  if (lz(id) >= BITS) { flare = { ...e, id, sig: '0'.repeat(128) }; break }
}
const took = await page.evaluate(async (ev) => { const m = await window.__mod('/src/store/useFlares.ts'); const r = m.takeFlareEvent(ev); m.flushFlares(); return r }, flare)
console.log(`flare taken: ${took}; their head ${t.at} plane ${t.plane}`)
await page.waitForTimeout(2500)
console.log('fresh identity, flare burning:', JSON.stringify(await state()))
await shot(`${OUT}/${LABEL}-1-fresh-flare.png`)

// The tutorial closed on its welcome (its ✕), as a player who declines it does, once it is up (on a busy machine
// it can take a while to start).
for (let i = 0; i < 60 && !(await state()).tutorial; i++) await page.waitForTimeout(500)
await page.evaluate(() => { void window.__mod('/src/tutorial/decline.ts').then((m) => m.closeTutorialCard()) }).catch((e) => console.log(`skip: ${e.message}`))
await page.waitForSelector('.statchip--flare', { timeout: 30_000 }).catch(() => console.log('no flare chip'))
await page.waitForTimeout(2500)
console.log('tutorial skipped:', JSON.stringify(await state()))
await shot(`${OUT}/${LABEL}-2-after-skip.png`)
// The page times itself (its main thread is busy while a chain is read, so asking it from here would lag): from
// the tap on the row, when the view first stands at their newest action (within a few thousand gibsons, in its
// plane), when their plume is first drawn, and when their chain is in.
await page.evaluate(async ([pk, head]) => {
  const cs = await window.__mod('/src/store/useCyberspace.ts')
  const fl = await window.__mod('/src/store/useFlares.ts')
  const sc = await window.__mod('/src/scene/Flares.tsx')
  const fv = await window.__mod('/src/lib/flare/flareView.ts')
  const ev = await window.__mod('/src/lib/events.ts')
  const a = ev.parseAction(head)
  const marks = { t0: null, atHead: null, plume: null, loaded: null }
  window.__marks = marks
  document.addEventListener('click', (e) => { if (marks.t0 === null && e.target.closest?.('.flarelist__view')) marks.t0 = performance.now() }, true)
  const check = () => {
    if (marks.t0 === null) return
    const s = cs.useCyberspace.getState()
    const ms = Math.round(performance.now() - marks.t0)
    if (marks.atHead === null && s.anchorPlane === a.plane && fv.within(s.anchor, a.position)) marks.atHead = ms
    if (marks.plume === null && sc.plumesFrom(fl.shownNow(), s.anchor, s.anchorPlane).some((f) => f.pubkey === pk)) marks.plume = ms
    if (marks.loaded === null && s.spectate && s.spectate.status !== 'loading') marks.loaded = ms
  }
  cs.useCyberspace.subscribe(check)
  fl.useFlares.subscribe(check)
}, [HEAD.pubkey, HEAD])

// SPECTATE from the flare chip's list, as the owner did; where the chip is not drawn, the same call its row makes
// (store/flareView.ts spectateFlare).
const viaChip = await page.locator('.statchip--flare').click({ timeout: 5000 }).then(() => page.locator('.flarelist__view').first().click({ timeout: 5000 })).then(() => true, () => false)
if (!viaChip) {
  await page.evaluate(async (id) => {
    const f = (await window.__mod('/src/store/useFlares.ts')).useFlares.getState().live.find((x) => x.id === id)
    window.__marks.t0 = performance.now()
    ;(await window.__mod('/src/store/flareView.ts')).spectateFlare(f)
  }, flare.id)
}
console.log(`spectate started (${viaChip ? 'the chip' : 'spectateFlare, no chip drawn'})`)
const t0 = Date.now()
for (const at of [500, 1000, 2000, 4000, 8000, 12000, 16000, 24000]) {
  await page.waitForTimeout(Math.max(0, at - (Date.now() - t0)))
  await shot(`${OUT}/${LABEL}-3-spectate-${String(at).padStart(5, '0')}ms.png`)
}
const m = await page.evaluate(() => window.__marks).catch(() => page.evaluate(() => window.__marks))
console.log('after spectating:', JSON.stringify(await state()))
console.log(`from the tap: at their position ${m.atHead} ms; their plume drawn ${m.plume} ms; their chain in ${m.loaded} ms`)
console.log(`kept from the relays: ${blocked.events} EVENT, ${blocked.auth} AUTH, ${blocked.posts} non-GET requests`)
await browser.close()
