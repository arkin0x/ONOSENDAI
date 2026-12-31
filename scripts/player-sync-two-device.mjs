/**
 * player-sync-two-device.mjs: one identity on two devices, one in-process relay, for the player record
 * (store/playerSync.ts): the CODEX's watches and finds and the badges follow you between devices.
 *
 * A throwaway key, two browser contexts (the PHONE and the LAPTOP, each with its own storage), and a fake relay here
 * that keeps the newest of each addressable event. Every WebSocket is answered by it and every other non-localhost
 * request is aborted: nothing reaches a real relay.
 *
 * | Case | What is checked |
 * |---|---|
 * | first | a well watched on the phone is in the laptop's CODEX WELLS after it loads |
 * | follow | the laptop stays open; the phone watches more, earns a badge, finds a landfall; the laptop has them on tab return |
 * | unwatch | the phone unwatches; the laptop, offline with the old mark, watches another; both end with only the new one |
 * | offline | both change things with the relay silent; both come back; both hold everything |
 * | places | starred places added and renamed on the phone are on the laptop; one taken off on the laptop goes from the phone |
 * | targets | a TARGET added on the laptop is tracked on the phone; respawns on both add up; the tutorial's end follows |
 * | prompts | how many record events each device signed (each one is one signature) |
 * | private | the record's events carry only a `d` tag, and no well id in plain text |
 *
 *   node scripts/player-sync-two-device.mjs http://localhost:5391 /tmp/batch/codex-sync
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19, matchFilter } from 'nostr-tools'
import fs from 'node:fs'

const url = process.argv[2] ?? 'http://localhost:5391'
const out = process.argv[3] ?? '/tmp/batch/codex-sync'
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sk = generateSecretKey()
const pk = getPublicKey(sk)
const nsec = nip19.nsecEncode(sk)
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//

// ---- the relay ----
const store = []
const subs = new Set()
const silent = new Set()
const signedBy = { phone: 0, laptop: 0 }
const isRecord = (e) => e.kind === 30078 && e.tags.some((t) => t[0] === 'd' && String(t[1]).startsWith('onosendai/player/'))
function keep(ev) {
  const d = ev.tags.find((t) => t[0] === 'd')?.[1]
  if (ev.kind >= 30000 && ev.kind < 40000) {
    const i = store.findIndex((e) => e.pubkey === ev.pubkey && e.kind === ev.kind && e.tags.find((t) => t[0] === 'd')?.[1] === d)
    if (i >= 0 && store[i].created_at >= ev.created_at) return
    if (i >= 0) store.splice(i, 1)
  }
  if (!store.some((e) => e.id === ev.id)) store.push(ev)
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const results = []
const ok = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`) }

async function device(name, viewport) {
  const ctx = await browser.newContext(viewport)
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    const mine = new Map()
    ws.onClose(() => { for (const s of mine.values()) subs.delete(s) })
    ws.onMessage((raw) => {
      if (silent.has(name)) return
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') {
        const [, id, ...filters] = m
        for (const ev of store.filter((e) => filters.some((f) => matchFilter(f, e)))) ws.send(JSON.stringify(['EVENT', id, ev]))
        ws.send(JSON.stringify(['EOSE', id]))
        const s = { ws, id, filters, name }; mine.set(id, s); subs.add(s)
      } else if (m[0] === 'CLOSE') { const s = mine.get(m[1]); if (s) { subs.delete(s); mine.delete(m[1]) } }
      else if (m[0] === 'EVENT') {
        const ev = m[1]
        if (isRecord(ev) && !store.some((e) => e.id === ev.id)) signedBy[name]++
        keep(ev)
        ws.send(JSON.stringify(['OK', ev.id, true, '']))
        for (const s of subs) if (!silent.has(s.name) && s.filters.some((f) => matchFilter(f, ev))) s.ws.send(JSON.stringify(['EVENT', s.id, ev]))
      } else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  await ctx.addInitScript(([pk, ns]) => {
    try {
      localStorage.setItem('onosendai:live', '1')
      localStorage.setItem('onosendai:nsec', ns)
      localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
    } catch { /* none */ }
  }, [pk, nsec])
  const d = { name, ctx, page: null, errors: [] }
  d.open = async () => {
    d.page = await ctx.newPage()
    d.page.setDefaultTimeout(60_000)
    d.page.on('pageerror', (e) => d.errors.push(`pageerror: ${e.message}`))
    await d.page.goto(url, { waitUntil: 'domcontentloaded' })
    await d.page.waitForFunction(() => !!window.__store, null, { timeout: 180_000 })
    await sleep(6000)
    await d.page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  }
  d.close = async () => { await d.page?.close(); d.page = null }
  /** What the stores hold that the record carries. */
  d.state = () => d.page.evaluate(async (pk) => {
    const ww = (await import('/src/store/wildWatch.ts')).wildWatchFor(pk)
    const sp = (await import('/src/store/spriteWatch.ts')).spriteRecordFor(pk)
    const lad = (await import('/src/store/useLadder.ts')).ladderFor(pk)
    const ft = (await import('/src/store/useFeats.ts')).featsFor(pk)
    const past = (await import('/src/store/codexPast.ts')).pastFinds(pk)
    const cm = (await import('/src/store/craftMarks.ts')).craftMarks(pk)
    const st = (await import('/src/store/playerSync.ts')).playerSync.use.getState()
    const places = (await import('/src/store/useStarred.ts')).useStarred.getState().places.map((p) => `${p.input}|${p.nickname ?? ''}`).sort()
    const cs = await import('/src/store/useCyberspace.ts')
    const targets = Object.keys(cs.useCyberspace.getState().targets).sort()
    const respawns = cs.loadRespawns(pk)
    const tutorial = (await import('/src/tutorial/gate.ts')).readProgress(pk)?.ended ?? null
    return { places, targets, respawns, tutorial, wells: Object.keys(ww.watched).sort(), sprites: Object.keys(sp.watched).sort(), seen: Object.keys(sp.seen).length, rungs: Object.keys(lad.earned).sort(), tiers: Object.keys(ft.earned).sort(), arrivals: Object.keys(past.arrivals).sort(), crafts: Object.keys(cm).sort(), status: st.status, note: st.note }
  }, pk)
  /** The tab coming back: what the app does on visibilitychange to visible. */
  d.tabBack = () => d.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  d.run = (fn, arg) => d.page.evaluate(fn, arg)
  /** The Bag's CODEX on a section, pictured. */
  d.codex = async (section, file) => {
    await d.page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
    await sleep(2500)
    await d.page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
    await sleep(1200)
    await d.page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
    await sleep(1200)
    await d.page.evaluate((word) => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === word); b?.click() }, section)
    await sleep(1200)
    await d.page.screenshot({ path: `${out}/${file}.png` })
    const text = await d.page.evaluate(() => document.querySelector('.codex')?.textContent?.slice(0, 600) ?? '')
    await d.page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
    await sleep(600)
    return text
  }
  /** SAVED on its PLACES tab, pictured. */
  d.saved = async (file) => {
    await d.page.evaluate(async () => (await import('/src/terrain/savedChunksUi.ts')).openSaved('places'))
    await sleep(1500)
    await d.page.screenshot({ path: `${out}/${file}.png` })
    const text = await d.page.evaluate(() => document.querySelector('.saved-modal')?.textContent?.slice(0, 400) ?? '')
    await d.page.evaluate(async () => (await import('/src/terrain/savedChunksUi.ts')).closeSavedChunks())
    await sleep(600)
    return text
  }
  d.badges = async (file, view = 'badges') => {
    await d.page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
    await sleep(2000)
    await d.page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
    await sleep(1200)
    await d.page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('badges'))
    await sleep(1000)
    await d.page.evaluate(async (v) => (await import('/src/hud/badgesView.ts')).showBadgesView(v), view)
    await sleep(1000)
    await d.page.screenshot({ path: `${out}/${file}.png` })
    await d.page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
    await sleep(600)
  }
  return d
}

async function until(fn, ms, every = 1000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return Date.now() - t0 } catch { /* page busy */ }
    await sleep(every)
  }
  return null
}

const phone = await device('phone', { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })
const laptop = await device('laptop', { viewport: { width: 1440, height: 900 } })

// Real wild wells: the first few regions of the smallest tier that hold one.
await phone.open()
const wells = await phone.run(async () => {
  const { wellOf, TIERS } = await import('/src/lib/wildWells/wildWells.ts')
  const out = []
  const size = 2n ** BigInt(TIERS[0].n)
  for (let i = 0n; i < 4000n && out.length < 4; i++) { const w = wellOf(0, i * size, 0n, 0n, 0); if (w) out.push(w.id) }
  return out
})
console.log('wells', wells)
const [W1, W2, W3, W4] = wells
const watchWell = (d, id, on) => d.run(async ([id, on]) => (await import('/src/store/wildWatch.ts')).setWildWatch(id, on), [id, on])
const recordOnRelay = () => store.filter(isRecord)

// ---- first: a watch on the phone reaches the laptop ----
await until(async () => (await phone.state()).status === 'synced', 60_000)
await watchWell(phone, W1, true)
const wrote = await until(() => recordOnRelay().length > 0, 90_000)
ok('phone writes its record after watching a well', wrote !== null, `${wrote} ms, ${recordOnRelay().length} event(s)`)
await laptop.open()
const got = await until(async () => (await laptop.state()).wells.includes(W1), 60_000)
ok('first: the laptop has the phone\'s watched well after loading', got !== null, `${got} ms`)
console.log('laptop CODEX WELLS:', (await laptop.codex('WELLS', '01-laptop-wells-after-phone-watch')).slice(0, 200))
await phone.codex('WELLS', '01-phone-wells')

// ---- follow: the laptop stays open; the phone adds more; the laptop has it on tab return ----
await watchWell(phone, W2, true)
await phone.run(async (pk) => {
  const now = Math.floor(Date.now() / 1000)
  ;(await import('/src/store/useLadder.ts')).adoptLadder(pk, { earned: { 'first-survey': now }, seen: 0 })
  ;(await import('/src/store/useFeats.ts')).adoptFeats(pk, { earned: { 'clean-sweep:1': now }, seen: 0 })
  ;(await import('/src/store/craftMarks.ts')).noteCraft(pk, 'missile_battery', now)
  const sw = await import('/src/store/spriteWatch.ts')
  sw.watchSprite(`${'ab'.repeat(32)}:3`, null)
  sw.noteSpritesSeen([`${'cd'.repeat(32)}:4`])
  ;(await import('/src/store/codexPast.ts')).keepPast(pk, { firsts: { 'block:840000': now - 86400 }, arrivals: { 840000: { height: 840000, first: now - 86400, landfall: true, coordHex: 'ef'.repeat(32) } } })
}, pk)
const before = recordOnRelay()[0]?.id
await until(() => recordOnRelay()[0]?.id !== before, 90_000)
await laptop.tabBack()
const followed = await until(async () => { const s = await laptop.state(); return s.wells.includes(W2) && s.sprites.length === 1 && s.seen >= 2 && s.rungs.includes('first-survey') && s.tiers.includes('clean-sweep:1') && s.crafts.includes('missile_battery') && s.arrivals.includes('840000') }, 60_000)
ok('follow: the open laptop has the new well, watched and seen sprites, badge, feat, craft mark and landfall on tab return', followed !== null, JSON.stringify(await laptop.state()))
await laptop.codex('WELLS', '02-laptop-wells-two')
await laptop.badges('02-laptop-badges-first-survey', 'badges')
await laptop.badges('02-laptop-feats-clean-sweep', 'feats')
await laptop.codex('LANDMARKS', '02-laptop-landmarks-landfall')
await laptop.codex('SPRITES', '02-laptop-sprites')
// The sprite unwatched on the laptop stays off on the phone.
await laptop.run(async () => (await import('/src/store/spriteWatch.ts')).unwatchSprite(`${'ab'.repeat(32)}:3`))
const lb = recordOnRelay()[0]?.id
const laptopWrote = await until(() => recordOnRelay()[0]?.id !== lb, 90_000)
// A tab coming back reads at most once in 20 s: each try is a fresh return.
const spriteOff = await until(async () => { await phone.tabBack(); const p = await phone.state(); return p.sprites.length === 0 && p.seen >= 2 }, 90_000, 5000)
ok('sprite unwatch on the laptop reaches the phone; seen stays', spriteOff !== null, `laptop wrote: ${laptopWrote !== null}; phone ${JSON.stringify(await phone.state())}`)

// ---- unwatch: the phone unwatches W1; the laptop, offline with the old mark, watches W3 ----
silent.add('laptop')
await watchWell(phone, W1, false)
await watchWell(laptop, W3, true)
const b2 = recordOnRelay()[0]?.id
await until(() => recordOnRelay()[0]?.id !== b2, 90_000)
silent.delete('laptop')
await laptop.tabBack()
const settled = await until(async () => { const l = await laptop.state(); return !l.wells.includes(W1) && l.wells.includes(W3) }, 120_000)
await sleep(40_000)
await phone.tabBack()
const phoneSettled = await until(async () => { const p = await phone.state(); return !p.wells.includes(W1) && p.wells.includes(W3) }, 120_000)
ok('unwatch: W1 stays off on both; the laptop\'s offline watch W3 reaches the phone', settled !== null && phoneSettled !== null, `laptop ${JSON.stringify((await laptop.state()).wells)} phone ${JSON.stringify((await phone.state()).wells)}`)
await laptop.codex('WELLS', '03-laptop-wells-after-unwatch')
await phone.codex('WELLS', '03-phone-wells-after-unwatch')

// ---- offline: both change things with the relay silent; both come back ----
silent.add('phone'); silent.add('laptop')
const beforeSilence = recordOnRelay().map((e) => e.id).join()
await watchWell(phone, W4, true)
await watchWell(laptop, W2, false)
await phone.run(async (pk) => (await import('/src/store/craftMarks.ts')).noteCraft(pk, 'shard', Math.floor(Date.now() / 1000)), pk)
await sleep(30_000)
const quiet = recordOnRelay().map((e) => e.id).join()
silent.delete('phone'); silent.delete('laptop')
await phone.tabBack()
await sleep(45_000)
await laptop.tabBack()
await sleep(45_000)
await phone.tabBack()
const both = await until(async () => {
  const [p, l] = [await phone.state(), await laptop.state()]
  return JSON.stringify(p.wells) === JSON.stringify(l.wells) && p.wells.includes(W4) && !p.wells.includes(W2) && l.crafts.includes('shard')
}, 120_000, 3000)
ok('offline: both devices come to the same watches; nothing lost, the unwatch made offline sticks', both !== null, `phone ${JSON.stringify(await phone.state())} laptop ${JSON.stringify(await laptop.state())} (nothing reached the relay while it was silent: ${quiet === beforeSilence ? 'yes' : 'no'})`)
await phone.codex('WELLS', '04-phone-wells-after-offline')
await laptop.codex('WELLS', '04-laptop-wells-after-offline')

// ---- places, targets, respawns, the tutorial's end ----
const place = (d, x, act, name) => d.run(async ([x, act, name]) => {
  const st = await import('/src/lib/starred.ts')
  const spot = st.placeSpot({ x: BigInt(x), y: 7n, z: 9n }, 0)
  const s = (await import('/src/store/useStarred.ts')).useStarred.getState()
  if (act === 'add') s.add(spot)
  else if (act === 'rename') s.rename(spot, name)
  else s.remove(spot)
}, [x, act, name])
await place(phone, 1001, 'add')
await place(phone, 2002, 'add')
await place(phone, 1001, 'rename', 'Base camp')
const OTHER = 'f'.repeat(64)
await laptop.run(async (o) => { const cs = await import('/src/store/useCyberspace.ts'); cs.useCyberspace.getState().addTarget(o, 'friend'); cs.addRespawn(cs.useCyberspace.getState().identity.pubkey); cs.addRespawn(cs.useCyberspace.getState().identity.pubkey) }, OTHER)
await phone.run(async (pk) => { const cs = await import('/src/store/useCyberspace.ts'); cs.addRespawn(pk); (await import('/src/tutorial/gate.ts')).writeProgress(pk, { step: 'last', ended: 'finished' }) }, pk)
// The respawn count and the tutorial's end are not watched for changes: they go with the next change of anything.
await sleep(25_000)
await laptop.tabBack()
await sleep(25_000)
await phone.tabBack()
const listed = await until(async () => {
  await phone.tabBack(); await laptop.tabBack()
  const [p, l] = [await phone.state(), await laptop.state()]
  return l.places.length === 2 && l.places.some((x) => x.endsWith('|Base camp')) && p.targets.includes(OTHER) && p.respawns === 3 && l.respawns === 3 && l.tutorial === 'finished'
}, 150_000, 5000)
ok('places and targets: starred and renamed on the phone, tracked on the laptop, respawns added up, the tutorial\'s end on both', listed !== null, `phone ${JSON.stringify(await phone.state())} laptop ${JSON.stringify(await laptop.state())}`)
console.log('laptop SAVED PLACES:', await laptop.saved('05-laptop-saved-places'))
await place(laptop, 2002, 'remove')
await sleep(25_000)
await phone.tabBack()
const unstarred = await until(async () => { await phone.tabBack(); const p = await phone.state(); return p.places.length === 1 && p.places[0].endsWith('|Base camp') }, 120_000, 5000)
ok('a place taken off on the laptop goes from the phone', unstarred !== null, JSON.stringify((await phone.state()).places))
console.log('phone SAVED PLACES after unstar:', await phone.saved('05-phone-saved-places-after-unstar'))

// ---- prompts and privacy ----
ok('prompts: record signatures stay few', signedBy.phone + signedBy.laptop <= 20, `phone ${signedBy.phone}, laptop ${signedBy.laptop}`)
// The app's signer tags every event it signs with ["client", "ONOSENDAI"]; nothing else may be public.
const leaks = recordOnRelay().filter((e) => e.tags.some((t) => t[0] !== 'd' && !(t[0] === 'client' && t[1] === 'ONOSENDAI')) || wells.some((w) => e.content.includes(w)) || /first-survey|clean-sweep|missile_battery|840000|Base camp|friend/.test(e.content) || e.content.includes(OTHER))
ok('private: only the d tag (and the app\'s client tag) is public; no well, badge or landfall in plain text', leaks.length === 0 && recordOnRelay().length > 0, `${recordOnRelay().length} event(s), tags ${JSON.stringify(recordOnRelay().map((e) => e.tags))}`)
const errors = [...phone.errors, ...laptop.errors]
ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))

fs.writeFileSync(`${out}/results.json`, JSON.stringify({ results, signedBy, wells }, null, 2))
await browser.close()
const failed = results.filter((r) => !r.pass)
console.log(failed.length ? `${failed.length} FAILED` : 'ALL PASSED')
process.exit(failed.length ? 1 : 0)
