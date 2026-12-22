/**
 * tv-live-probe.mjs: Cyberspace TV against the REAL relays, read only, with
 * a timeline of what it read and drew (2026-12-02).
 *
 * For measuring what only the real tape shows: how long the subject's shards
 * take to come in, whether TERRAIN shots are picked and drawn. Every relay
 * question (REQ, CLOSE, COUNT) goes through to the real relay; every EVENT
 * and AUTH the page sends is dropped here and answered "blocked" (TV's
 * anonymous watching pings included), so nothing is ever published. Non-GET
 * HTTP to other origins is aborted. LOCAL is set before the app loads.
 *
 * What it writes to <out>/timeline.jsonl, every POLL_MS:
 *   the shot on screen (id, kind, subject, beats, played, TERRAIN or not),
 *   the subject's place, the shards TV has found (and how many as of the
 *   tape's moment), the census, the TV terrain reader's chunks and drawn set;
 * and to <out>/sockets.jsonl each REQ sent and when its EOSE came, with the
 * bytes it brought. <out>/summary.json counts the EVENT frames blocked.
 *
 * Usage: start a dev server (`npx vite --port 5184`), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   [START=<unix s>] node scripts/tv-live-probe.mjs http://127.0.0.1:5184 '/tv?broadcast=1&tvTerrain=1&start=2026112818' <out dir> [seconds=180] [phone|desktop]
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const [base, route, out, secondsArg = '180', size = 'phone'] = process.argv.slice(2)
const seconds = Number(secondsArg)
const POLL_MS = 250
fs.mkdirSync(out, { recursive: true })
const tl = fs.createWriteStream(path.join(out, 'timeline.jsonl'))
const sk = fs.createWriteStream(path.join(out, 'sockets.jsonl'))
const t0 = Date.now()
const ms = () => Date.now() - t0

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const phone = size === 'phone'
const ctx = await browser.newContext(phone
  ? { viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
  : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const stats = { blockedEvents: 0, blockedKinds: {}, blockedAuth: 0, nonGetAborted: 0, reqs: 0 }
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => {
  if (r.request().method() === 'GET') return r.continue()
  stats.nonGetAborted++
  return r.abort()
})
let sockN = 0
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
  const relay = ws.url()
  const sock = ++sockN
  const server = ws.connectToServer()
  const subs = new Map()
  ws.onMessage((raw) => {
    let m
    try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'EVENT') {
      stats.blockedEvents++
      const k = m[1]?.kind
      stats.blockedKinds[k] = (stats.blockedKinds[k] ?? 0) + 1
      ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: read-only probe']))
      return
    }
    if (m[0] === 'AUTH') { stats.blockedAuth++; return }
    if (m[0] === 'REQ') {
      stats.reqs++
      const [, id, ...filters] = m
      const brief = filters.map((f) => {
        const o = {}
        for (const [k, v] of Object.entries(f)) o[k] = Array.isArray(v) ? (k.startsWith('#') || k === 'ids' || k === 'authors' ? `${v.length}x` : v) : v
        return o
      })
      subs.set(id, { at: ms(), bytes: 0, events: 0 })
      sk.write(JSON.stringify({ t: ms(), sock, relay, req: id, filters: brief }) + '\n')
    }
    if (m[0] === 'CLOSE') {
      const s = subs.get(m[1])
      if (s && !s.eose) sk.write(JSON.stringify({ t: ms(), sock, relay, closed: m[1], events: s.events, bytes: s.bytes, after: ms() - s.at }) + '\n')
      subs.delete(m[1])
    }
    server.send(raw)
  })
  server.onMessage((raw) => {
    ws.send(raw)
    const str = String(raw)
    const head = str.slice(0, 80)
    const mm = /^\["(EVENT|EOSE|CLOSED)","([^"]*)"/.exec(head)
    if (!mm) return
    const s = subs.get(mm[2])
    if (!s) return
    if (mm[1] === 'EVENT') { s.events++; s.bytes += str.length }
    else if (!s.eose) {
      s.eose = true
      sk.write(JSON.stringify({ t: ms(), sock, relay, [mm[1].toLowerCase()]: mm[2], events: s.events, bytes: s.bytes, after: ms() - s.at }) + '\n')
    }
  })
})
const page = await ctx.newPage()
// START=<unix s>: the tape starts there (store/useTv.ts takeNextStart), so two runs play the same stretch.
await page.addInitScript((start) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    if (start) localStorage.setItem('onosendai:tvNextStart', start)
  } catch {}
}, process.env.START ?? '')
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`) })

await page.goto(base + route, { waitUntil: 'domcontentloaded' })
const end = Date.now() + seconds * 1000
let lastShot = null
let shotShots = 0
const terrainShot = new Set()
while (Date.now() < end) {
  let row
  try {
    row = await page.evaluate(async () => {
      const tv = await import('/src/store/useTv.ts')
      const tt = await import('/src/store/useTvTerrain.ts')
      const ts = await import('/src/lib/tv/terrainShot.ts')
      const s = tv.useTv.getState()
      const shot = s.shot
      const sub = shot ? s.avatars[shot.pubkey] : null
      const r = tt.tvTerrainReader()
      const asOf = tv.foundAsOf(s.found, s.tapeTime)
      const near = sub ? asOf.filter(({ item }) => {
        if (item.plane !== sub.plane || !item.at) return false
        const d = (a, b) => Number(a > b ? a - b : b - a)
        return d(item.at.x, sub.position.x) < 4096 && d(item.at.y, sub.position.y) < 4096 && d(item.at.z, sub.position.z) < 4096
      }).length : 0
      return {
        on: s.on, status: s.status, tapeTime: s.tapeTime,
        shot: shot ? { id: shot.id.slice(0, 16), kind: shot.kind, pk: shot.pubkey.slice(0, 8), beats: shot.beats.length, len: shot.length, terrainBeats: shot.beats.filter((b) => b.terrain).length, stays: shot.beats.filter((b) => b.stay).length, isTerrain: ts.isTerrainShot(shot), mayBe: ts.mayBeTerrain(shot) } : null,
        played: s.played, terrainOn: tt.terrainOn(s), drawn: tt.useTvTerrain.getState().drawn.length,
        sub: sub ? { x: sub.position.x.toString(16), y: sub.position.y.toString(16), z: sub.position.z.toString(16), plane: sub.plane } : null,
        found: Object.keys(s.found).length, foundAsOf: asOf.length, foundNear: near,
        census: s.census !== null, scanBusy: tv.tvScanBusy(), queued: tv.tvQueued().length,
        tvChunks: r ? r.chunks?.size ?? null : null, tvKeys: tt.tvRegionKeysHeld(),
      }
    })
  } catch (e) { row = { err: String(e).slice(0, 200) } }
  row.t = ms()
  if (row.shot && row.shot.id !== lastShot) { lastShot = row.shot.id; row.newShot = true; shotShots = 0 }
  // A picture a few seconds into each shot, and once a TERRAIN shot draws blocks.
  if (row.shot && shotShots < 2 && ((shotShots === 0 && row.played >= 3) || (row.terrainOn && row.drawn > 0 && !terrainShot.has(row.shot.id)))) {
    if (row.terrainOn && row.drawn > 0) terrainShot.add(row.shot.id)
    shotShots++
    await page.screenshot({ path: path.join(out, `t${String(Math.round(row.t / 1000)).padStart(4, '0')}-${row.shot.id}${row.terrainOn ? '-terrain' : ''}.png`) }).catch(() => {})
  }
  tl.write(JSON.stringify(row) + '\n')
  await page.waitForTimeout(POLL_MS)
}
await page.screenshot({ path: path.join(out, 'last.png') })
const summary = { ...stats, errors: errors.slice(0, 20), seconds }
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify({ blockedEvents: stats.blockedEvents, blockedKinds: stats.blockedKinds, nonGetAborted: stats.nonGetAborted, reqs: stats.reqs, errors: errors.length }))
tl.end(); sk.end()
await browser.close()
