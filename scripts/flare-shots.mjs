/**
 * flare-shots.mjs: beacon flares (store/useFlares.ts, scene/Flares.tsx) shot
 * headless at a phone's size and a desktop's, in LOCAL with a throwaway key.
 * Nothing reaches a relay: every other host is aborted and every socket is
 * answered here (REQ gets EOSE, or the recorded TV tape on /tv). Other
 * people's flares are made here with throwaway keys, at 8 bits of work (the
 * page is told to accept 8 for the shots only, setFlareBitsForTest), and fed
 * straight to the page; your own is lit with a miner that never finishes, so
 * the fuse shows.
 *
 * Usage: start the dev server (npx vite --port 5317), then
 *   SIZE=phone PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/flare-shots.mjs http://localhost:5317 <out dir> <tape.jsonl>
 * (NOTV=1 leaves out the TV shots, TVONLY=1 shoots only them; start a fresh
 * dev server first, as modules hot-reloaded twice can split TV's state.)
 */
import { chromium } from 'playwright'
import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, matchFilter, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5317'
const OUT = process.argv[3] ?? 'flare-shots'
const TAPE = process.argv[4]
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const PROBE = process.env.PROBE === '1'
// SIZE=phone or SIZE=desktop shoots one size (a run of both can outlast the machine's 20 min job limit).
const SIZES = (PROBE ? [{ name: 'phone', w: 390, h: 844, touch: true }] : [
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
]).filter((s) => !process.env.SIZE || s.name === process.env.SIZE)
// One of each tier: a common block, then the rare band's effects.
const ALL_TIERS = [
  { name: 'ferrovein', block: 40 }, { name: 'glowcore', block: 42 }, { name: 'chronite', block: 195 }, { name: 'gibsonite', block: 43 },
  { name: 'singularity', block: 196 }, { name: 'relic', block: 192 }, { name: 'genesis', block: 197 }, { name: 'voidpearl', block: 193 },
]
const TIERS = PROBE ? ALL_TIERS.filter((t) => ['ferrovein', 'gibsonite', 'singularity', 'relic', 'voidpearl', 'chronite'].includes(t.name)) : ALL_TIERS
const BITS = 8
const lz = (hex) => { let n = 0; for (const c of hex) { const v = parseInt(c, 16); if (v === 0) { n += 4; continue } n += Math.clz32(v) - 28; break } return n }
/** A template the page made, mined to BITS here and signed with `sk`. */
function mined(t, sk) {
  const pubkey = getPublicKey(sk)
  for (let n = 0; ; n++) {
    const e = { ...t, pubkey, tags: [...t.tags, ['nonce', String(n), String(BITS)]] }
    if (lz(getEventHash(e)) >= BITS) return finalizeEvent({ kind: e.kind, created_at: e.created_at, content: e.content, tags: e.tags }, sk)
  }
}

const tape = TAPE ? fs.readFileSync(TAPE, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.kind === 3333) : []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
const stats = { aborted: 0, published: 0, kinds: {} }

async function context(size, held = []) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => { stats.aborted++; return r.abort() })
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') {
        const [, id, ...filters] = m
        for (const f of filters) for (const ev of held.filter((e) => matchFilter(f, e)).sort((a, b) => b.created_at - a.created_at).slice(0, f.limit ?? 500)) ws.send(JSON.stringify(['EVENT', id, ev]))
        ws.send(JSON.stringify(['EOSE', id]))
      } else if (m[0] === 'EVENT') { stats.published++; stats.kinds[m[1].kind] = (stats.kinds[m[1].kind] ?? 0) + 1; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  const page = await ctx.newPage()
  page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  return { ctx, page, pk }
}

/** Someone else's flare of `block`, `dx`/`dz` gibsons from where the view is, fed to the page. Returns its pubkey. */
async function theirFlare(page, block, dx, dz) {
  const sk = generateSecretKey()
  const t = await page.evaluate(async ([block, dx, dz]) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const fe = await import('/src/lib/flare/flareEvent.ts')
    const a = cs.anchor
    const t = fe.flareTemplate({ at: { x: a.x + BigInt(dx), y: a.y, z: a.z + BigInt(dz) }, plane: cs.anchorPlane, block, chainId: 'c'.repeat(64), createdAt: Math.floor(Date.now() / 1000) - 5 })
    return t
  }, [block, dx, dz])
  const ev = mined(t, sk)
  const r = await page.evaluate(async (ev) => (await import('/src/store/useFlares.ts')).takeFlareEvent(ev), ev)
  if (r !== 'lit') console.log(`flare ${block} not taken: ${r}`)
  keys.set(ev.pubkey, sk)
  return ev.pubkey
}
const keys = new Map()

/** `pubkey`'s flare put out, as its lighter's out marker does. */
async function putOut(page, pubkey) {
  const t = await page.evaluate(async () => (await import('/src/lib/flare/flareEvent.ts')).outTemplate(Math.floor(Date.now() / 1000)))
  const ev = finalizeEvent(t, keys.get(pubkey))
  await page.evaluate(async (ev) => (await import('/src/store/useFlares.ts')).takeFlareEvent(ev), ev)
}

/** The view turned to look level along the plane, a little from above, as a player standing near sees a plume. */
async function levelView(page) {
  await page.evaluate(async () => {
    const m = await import('/src/store/useCyberspace.ts')
    const q = m.useCyberspace.getState().view.clone().setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.22)
    m.useCyberspace.setState({ view: q })
  })
}

/**
 * VIEW beside a flare: the view's own focus ring stands to one side of the column, `dx` gibsons across and `dy` up,
 * so the shot shows the canister and the plume clear of it. The app's own tap goes to the flare itself (viewFlare).
 */
async function viewTheFlare(page, pubkey, dx = -40, dy = 45, scale = 2) {
  await page.evaluate(async ([pubkey, dx, dy, scale]) => {
    const f = (await import('/src/store/useFlares.ts')).useFlares.getState().live.find((x) => x.pubkey === pubkey)
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    cs.viewAt({ x: f.at.x + BigInt(dx), y: f.at.y + BigInt(dy), z: f.at.z }, f.plane, 'FLARE', scale)
  }, [pubkey, dx, dy, scale])
}

for (const size of process.env.TVONLY === '1' ? [] : SIZES) {
  const { ctx, page, pk } = await context(size)
  await page.goto(`${BASE}/?flare=all`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async (bits) => { (await import('/src/store/useFlares.ts')).setFlareBitsForTest(bits) }, BITS)
  await levelView(page)

  // Plumes, one per tier, each alone, framed in VIEW, then put out.
  for (const tier of TIERS) {
    const pk1 = await theirFlare(page, tier.block, 200, 0)
    await viewTheFlare(page, pk1)
    await levelView(page)
    await page.waitForTimeout(tier.block === 196 ? 6000 : 3500)
    await page.screenshot({ path: `${OUT}/plume-${tier.name}-${size.w}x${size.h}.png` })
    await putOut(page, pk1)
  }

  if (PROBE) { await ctx.close(); continue }
  // Far lines: flares a long way off in four directions, seen from where you stand (the chip shows the newest).
  const far = []
  for (const [dx, dz, b] of [[200000, 0, 194], [-200000, 0, 41], [0, 200000, 7], [0, -200000, 12]]) far.push(await theirFlare(page, b, dx, dz))
  await page.keyboard.press('Escape')
  await page.evaluate(async () => { const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); cs.clearFocus() })
  await levelView(page)
  await page.waitForTimeout(4000)
  await page.screenshot({ path: `${OUT}/far-lines-chip-${size.w}x${size.h}.png` })

  // The far ones out, so the next shots show only what they are of.
  for (const k of far) await putOut(page, k)
  // Where you stand: your own flare lit a few gibsons ahead, its work running (a miner that never finishes): the fuse.
  await page.evaluate(async () => {
    const fl = await import('/src/store/useFlares.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    fl.setFlareMiner(() => ({ done: new Promise(() => {}), cancel: () => {} }))
    const a = cs.anchor
    return fl.lightFlare(42, { x: a.x, y: a.y, z: a.z + 3n }, cs.anchorPlane)
  }).then((r) => r && console.log(`light refused: ${r}`))
  await page.waitForTimeout(3000)
  await page.screenshot({ path: `${OUT}/fuse-${size.w}x${size.h}.png` })
  await page.evaluate(async () => { (await import('/src/store/useFlares.ts')).putOutFlare() })
  // And someone's Glowcore flare burning 60 gibsons ahead, as you see it standing in the sector.
  const near = await theirFlare(page, 42, 0, 60)
  await page.waitForTimeout(3500)
  await page.screenshot({ path: `${OUT}/plume-standing-${size.w}x${size.h}.png` })
  await putOut(page, near)

  // The notifications: each flare lit by someone else is an entry.
  // The toast first (a flare is a new notification), then the modal as the identity panel's NOTIFICATIONS opens it.
  await page.screenshot({ path: `${OUT}/notification-toast-${size.w}x${size.h}.png` })
  await page.evaluate(async () => { (await import('/src/store/useNotifications.ts')).useNotifications.getState().setOpen(true) })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${OUT}/notifications-${size.w}x${size.h}.png` })
  await page.evaluate(async () => { (await import('/src/store/useNotifications.ts')).useNotifications.getState().setOpen(false) })

  // The bag's MINING tab: a tile per flare held (here every colour, granted by ?flare=all), under MINING TOOLS.
  await page.evaluate(async () => { (await import('/src/terrain/openBag.ts')).openBagOn('resources') })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `${OUT}/bag-flares-${size.w}x${size.h}.png` })
  await ctx.close()
}

// TV: a recorded tape playing, then a flare lit: its segment, the chiron and the LIVE mark.
if (tape.length && !PROBE && process.env.NOTV !== '1') {
  for (const size of SIZES) {
    const { ctx, page } = await context(size, tape)
    const starts = tape.map((e) => e.created_at).sort((a, b) => a - b)
    await page.addInitScript((t) => { try { localStorage.setItem('onosendai:tvNextStart', String(t)) } catch {} }, starts[Math.floor(starts.length / 3)])
    await page.goto(`${BASE}/tv`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('canvas', { timeout: 90_000 })
    // The tape answered in the page itself (useTv setTvAsk), so TV plays it without a relay or a socket.
    const tapeAsk = async () => page.evaluate(async (tape) => {
      const tv = await import('/src/store/useTv.ts')
      tv.setTvAsk(async (f) => {
        const events = tape.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (f.since === undefined || e.created_at >= f.since) && (f.until === undefined || e.created_at <= f.until)
          && Object.keys(f).filter((k) => k.startsWith('#')).every((k) => e.tags.some((t) => t[0] === k.slice(1) && f[k].includes(t[1]))))
          .sort((a, b) => b.created_at - a.created_at).slice(0, f.limit ?? 500)
        return [{ url: 'wss://tape.invalid/', outcome: 'answered', events }]
      })
    }, tape)
    await tapeAsk()
    const playing = async () => page.evaluate(async () => { const s = (await import('/src/store/useTv.ts')).useTv.getState(); return s.on && s.status === 'playing' && s.shot !== null })
    for (let i = 0; i < 240 && !(await playing()); i++) {
      await sleep(1000)
      // With the network blocked the throwaway key's hyperspace sync keeps retrying, and TV refuses to start during
      // hyperspace (tvBlocked): for the shot only, the transit is let go and TV asked again (or told to tune again).
      if (i % 10 === 9) await page.evaluate(async (start) => {
        const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
        const tv = (await import('/src/store/useTv.ts')).useTv
        if (!tv.getState().on) { if (cs.getState().transit !== null) cs.setState({ transit: null }); tv.getState().start() }
        else if (tv.getState().status !== 'playing') { localStorage.setItem('onosendai:tvNextStart', String(start)); tv.getState().retune() }
      }, starts[Math.floor(starts.length / 3)])
      if (i % 30 === 29) console.log(`${size.name} TV at ${i + 1} s: ${await page.evaluate(async () => { const s = (await import('/src/store/useTv.ts')).useTv.getState(); return JSON.stringify({ on: s.on, status: s.status, shot: !!s.shot }) })}`)
    }
    console.log(`${size.name} TV playing: ${await playing()} ${await page.evaluate(async () => { const s = (await import('/src/store/useTv.ts')).useTv.getState(); return JSON.stringify({ on: s.on, status: s.status, shot: !!s.shot }) })}`)
    // TV listens for flares once its first shot is up; asked here too, so a slow first shot never misses the one lit next.
    await page.evaluate(async (bits) => {
      (await import('/src/store/useFlares.ts')).setFlareBitsForTest(bits)
      ;(await import('/src/store/useTvFlares.ts')).listenForFlares()
    }, BITS)
    await theirFlare(page, 43, 0, 0)
    let on = false
    for (let i = 0; i < 360 && !on; i++) { await sleep(500); on = await page.evaluate(async () => (await import('/src/store/useTv.ts')).useTv.getState().shot?.item?.kind === 'flare') }
    console.log(`${size.name} TV flare segment: ${on}`)
    await sleep(2500)
    await page.screenshot({ path: `${OUT}/tv-chiron-${size.w}x${size.h}.png` })
    await sleep(3000)
    await page.screenshot({ path: `${OUT}/tv-chiron-b-${size.w}x${size.h}.png` })
    await ctx.close()
  }
}
console.log(JSON.stringify(stats))
await browser.close()
