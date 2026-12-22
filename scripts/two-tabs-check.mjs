/**
 * two-tabs-check.mjs: one identity in two tabs of one real browser, and what
 * the relay has afterwards against what both tabs show.
 *
 * A throwaway key, one browser profile (the tabs share its storage and its
 * database), and a relay in this script: every WebSocket is answered here and
 * every other host is refused, so nothing can reach a real relay.
 *
 * | ONLY | What the tabs do |
 * |---|---|
 * | turn | hop in turn |
 * | same | hop at the same moment |
 * | walk | WALK in turn, then in both at once, then WALK in one and a hop in the other |
 * | close | one is closed in the middle of a send: the move arrived, then the move was lost |
 * | gone | both move at the same moment, and the one that sends first closes while the other waits |
 * | reload | one reloads while the other sends |
 * | off | the relay goes away and comes back; then again in the middle of sending moves made LOCAL in both |
 * | full | the browser's storage for the site is full, both move, one is closed, then there is room |
 * | fullsame | storage full, both move at the same moment |
 * | fullwarn | storage full, both move at the same moment, then there is room: is a fork spoken of, and does each move on |
 * | slow | the database is kept busy 5 s, then 14 s, while both hop at the same moment |
 * | walkleft | a move of the other tab that a tab shows as unsent after WALK in both: how long, and can it move |
 * | build | both build on one plot, in turn and at once |
 * | held | pictures of the CHAIN HELD line, 390x844 and 1440x900 |
 *
 * After each: both tabs and a tab opened afresh show the relay's chain; no two
 * moves from one place are on the relay; every move a tab signed is on the
 * relay, or kept as set aside; no relay is sent a move again after its OK.
 *
 *   node scripts/two-tabs-check.mjs http://localhost:5400/ shots      (ONLY=turn,same ROUNDS=3)
 */
import * as playwright from 'playwright'
import { generateSecretKey, getPublicKey, nip19, matchFilter } from 'nostr-tools'
import fs from 'node:fs'

const url = process.argv[2] ?? 'http://localhost:5400/'
const out = process.argv[3] ?? 'shots'
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null
const ROUNDS = Number(process.env.ROUNDS ?? 3)
fs.mkdirSync(out, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const short = (id) => (id ?? 'none').slice(0, 6)
const prevOf = (e) => e.tags.find((t) => t[0] === 'e' && t[3] === 'previous')?.[1]
const T0 = Date.now()
const log = (...x) => console.log(`${((Date.now() - T0) / 1000).toFixed(1)}s`, ...x)

// BROWSER=firefox or webkit: the same cases there, but for those that need Chromium to limit the storage.
const BROWSER = process.env.BROWSER ?? 'chromium'
const browser = await playwright[BROWSER].launch(BROWSER === 'chromium' ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : BROWSER === 'firefox' ? { headless: false, env: { ...process.env, DISPLAY: ':99', LIBGL_ALWAYS_SOFTWARE: '1' }, firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false } } : {})
console.log(`${BROWSER} ${browser.version()}`)
const results = []
const ok = (name, pass, detail = '') => { results.push({ name, pass }); log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`) }

/** A profile with its own key and its own relay. */
async function world(label, view = { width: 1000, height: 700 }, phone = false) {
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const nsec = nip19.nsecEncode(sk)
  const w = { label, pk, sk, store: [], subs: new Set(), sockets: new Set(), sends: [], signed: new Map(), says: [], tabs: [], down: false, onMove: null, errors: [], notes: [], mute: false }
  w.ctx = await browser.newContext({ viewport: view, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) })
  w.ctx.setDefaultTimeout(120_000); w.ctx.setDefaultNavigationTimeout(120_000)
  await w.ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  // Every move a tab's chain ever held, and every word it showed.
  await w.ctx.exposeBinding('__signed', (src, ev) => { if (!w.signed.has(ev.id)) w.signed.set(ev.id, { ...ev, by: w.tabs.find((t) => t.page === src.page)?.name }) })
  await w.ctx.exposeBinding('__said', (src, text) => { const t = w.tabs.find((x) => x.page === src.page)?.name ?? '?'; w.says.push(`${t}: ${text}`); log(`   ${label} tab ${t} says: ${text}`) })
  await w.ctx.exposeBinding('__note', (src, n) => { w.notes.push({ ...n, tab: w.tabs.find((t) => t.page === src.page)?.name }) })
  await w.ctx.addInitScript(([pk, ns]) => {
    const put = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      const mine = this === localStorage && k.startsWith('onosendai:chain-unsaved:')
      let others = null
      if (mine) { others = []; for (let i = 0; i < this.length; i++) { const x = this.key(i); if (x.startsWith('onosendai:chain-unsaved:')) others.push(x.split(':').slice(3).join(':').slice(0, 24) + '=' + (this.getItem(x).match(/"sent":\d/)?.[0] ?? '')) } }
      put.call(this, k, v)
      if (mine) window.__note?.({ t: Date.now(), key: k.split(':').slice(3).join(':').slice(0, 24), ids: [...String(v).matchAll(/"id":"([0-9a-f]{6})/g)].map((m) => m[1]), sent: String(v).match(/"sent":(\d)/)?.[1] ?? null, others })
    }
    // How long a write in one tab takes to be read in the other.
    window.__poll = (key, ms) => new Promise((res) => { const end = Date.now() + ms; const go = () => { const v = localStorage.getItem(key); if (v !== null) return res(Date.now() - Number(v)); if (Date.now() > end) return res(null); setTimeout(go, 0) }; go() })
    try {
      if (!localStorage.getItem('onosendai:signer')) {
        localStorage.setItem('onosendai:live', '1'); localStorage.setItem('onosendai:nsec', ns)
        localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
      }
    } catch { /* no storage */ }
    const t = setInterval(() => {
      const st = window.__store
      if (!st) return
      clearInterval(t)
      let had = []
      const note = (s) => {
        if (s.events === had) return
        const known = new Set(had.map((e) => e.id)); had = s.events
        for (const e of had) if (!known.has(e.id)) window.__signed({ id: e.id, prev: e.tags.find((g) => g[3] === 'previous')?.[1] ?? null })
      }
      note(st.getState()); st.subscribe(note)
      import('/src/store/useToast.ts').then(({ useToast }) => { let last = null; useToast.subscribe((s) => { const x = s.toast; const text = x ? `${x.label}. ${x.meta ?? ''}` : null; if (text && text !== last) window.__said(text); last = text }) })
      import('/src/store/useWalk.ts').then(({ useWalk }) => { window.__walk = useWalk })
      import('/src/store/useTutorial.ts').then(({ useTutorial }) => { if (useTutorial.getState().active) useTutorial.getState().end('skipped') }).catch(() => {})
    }, 20)
  }, [pk, nsec])

  w.answer = (filters) => {
    const hit = w.store.filter((e) => filters.some((f) => matchFilter(f, e)))
    hit.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
    return hit.slice(0, Math.min(500, ...filters.map((f) => f.limit ?? Infinity)))
  }
  w.keep = (ev) => {
    if (w.store.some((e) => e.id === ev.id)) return
    if (ev.kind >= 30000 && ev.kind < 40000) {
      const d = (e) => e.tags.find((t) => t[0] === 'd')?.[1] ?? ''
      const i = w.store.findIndex((e) => e.kind === ev.kind && e.pubkey === ev.pubkey && d(e) === d(ev))
      if (i >= 0) { if (w.store[i].created_at > ev.created_at) return; w.store.splice(i, 1) }
    }
    w.store.push(ev)
    // Kept, and told only to who asks: a tab whose live feed is behind.
    if (w.quiet) return
    for (const s of w.subs) if (s.filters.some((f) => matchFilter(f, ev))) { try { s.ws.send(JSON.stringify(['EVENT', s.id, ev])) } catch { /* gone */ } }
  }
  w.relayOff = async () => { w.down = true; for (const ws of [...w.sockets]) await ws.close({ code: 1001, reason: 'going away' }).catch(() => {}); w.sockets.clear(); w.subs.clear(); log(`${label} relay off`) }
  w.relayOn = () => { w.down = false; log(`${label} relay on`) }

  w.open = async (name) => {
    const tab = { name, page: await w.ctx.newPage(), closed: false }
    w.tabs = w.tabs.filter((t) => t.name !== name).concat(tab)
    tab.page.on('pageerror', (e) => w.errors.push(`${name}: ${e.message}`))
    let loads = 0
    tab.page.on('framenavigated', (f) => { if (f === tab.page.mainFrame() && loads++ > 0) log(`   ${label} tab ${name} loaded again`) })
    tab.page.on('console', (m) => { if (/\[chain\]/.test(m.text())) log(`   ${label} tab ${name} notes: ${m.text().slice(0, 150)}`); if (/reload|optimized|\[vite\]/i.test(m.text())) log(`   ${label} tab ${name} console: ${m.text().slice(0, 160)}`) })
    await tab.page.routeWebSocket(/.*/, (ws) => {
      if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
      if (w.down) { ws.close({ code: 1001, reason: 'off' }).catch(() => {}); return }
      w.sockets.add(ws)
      const mine = new Map(); const at = ws.url().replace(/\/$/, '')
      ws.onClose(() => { w.sockets.delete(ws); for (const s of mine.values()) w.subs.delete(s) })
      ws.onMessage((raw) => {
        if (w.down) return
        let m; try { m = JSON.parse(String(raw)) } catch { return }
        const say = (x) => { try { ws.send(JSON.stringify(x)) } catch { /* closed */ } }
        if (m[0] === 'REQ') {
          if (w.mute) return
          const [, id, ...filters] = m
          for (const ev of w.answer(filters)) say(['EVENT', id, ev])
          say(['EOSE', id])
          const old = mine.get(id); if (old) w.subs.delete(old)
          const s = { ws, id, filters }; mine.set(id, s); w.subs.add(s)
        } else if (m[0] === 'CLOSE') { const s = mine.get(m[1]); if (s) { w.subs.delete(s); mine.delete(m[1]) } }
        else if (m[0] === 'EVENT') {
          const ev = m[1]
          const send = { id: ev.id, kind: ev.kind, tab: name, at, t: Date.now(), ok: null }
          w.sends.push(send)
          // What a case does with a move on its way: 'lost' (never arrives), 'silent' (arrives, no OK), or the usual.
          const fate = ev.kind === 3333 && w.onMove ? w.onMove(ev, tab, at) : 'ok'
          if (ev.kind === 3333) log(`   ${label} ${name} sends ${short(ev.id)} from ${short(prevOf(ev))} to ${at.slice(6, 22)}${fate === 'ok' ? '' : ` (${fate})`}`)
          if (fate === 'lost') return
          w.keep(ev)
          if (fate === 'silent') return
          send.ok = Date.now(); say(['OK', ev.id, true, ''])
        } else if (m[0] === 'AUTH') say(['OK', m[1].id, true, ''])
        else if (m[0] === 'COUNT') say(['COUNT', m[1], { count: w.store.filter((e) => m.slice(2).some((f) => matchFilter(f, e))).length }])
      })
    })
    if (!LOCAL.test(url)) throw new Error('only a server on this machine'); await tab.page.goto(url, { waitUntil: 'domcontentloaded' })
    await ready(tab)
    return tab
  }
  w.close = async (tab) => { tab.closed = true; await tab.page.close(); w.tabs = w.tabs.filter((t) => t !== tab) }
  return w
}
const ready = (tab) => tab.page.waitForFunction(() => !!window.__store && !!window.__walk, null, { timeout: 120_000 })
/** Asked of the page; asked again when the page was loaded anew under the question. Only for what changes nothing. */
async function ask(tab, fn, arg) {
  for (let i = 0; ; i++) {
    try { return await tab.page.evaluate(fn, arg) } catch (e) { if (i > 4 || tab.closed || !/garbage collected|context was destroyed|undefined \(reading/.test(e.message)) throw e; await sleep(500); await ready(tab) }
  }
}

const state = (tab) => ask(tab, async () => {
  const s = window.__store.getState()
  const rows = await import('/src/lib/chainStore.ts')
  return {
    fresh: s.proof !== window.__proof0, head: s.prevEventId, ids: s.events.map((e) => e.id), msg: s.proof.message, status: s.proof.status, conflict: s.chainConflict?.kind ?? null, fork: s.actions()[0]?.fork !== undefined, live: s.live,
    unsent: s.events.filter((e) => s.published[e.id] !== 'ok').length, asking: rows.askingRelays?.(s.identity.pubkey) ?? false, back: rows.takingBack(s.identity.pubkey), holds: rows.chainHeld(s.identity.pubkey), sync: s.chainSync?.status ?? null, walking: s.walking,
  }
})
const until = async (tab, pred, ms) => { const end = Date.now() + ms; for (;;) { const s = await state(tab); if (pred(s)) return s; if (Date.now() > end) return null; await sleep(200) } }
/** A hop pressed; the app starts in WALK, which is left first. */
const press = (tab, axis = 'x', dir = 1) => tab.page.evaluate(([axis, dir]) => { if (window.__store.getState().walking) window.__walk.getState().exit(); window.__proof0 = window.__store.getState().proof; const s = window.__store.getState(); s.moveCursor({ axis, dir }); void s.commit() }, [axis, dir])
/** A press, and what came of it: a move signed, or the words it was refused with. */
async function hop(tab, axis = 'x', dir = 1, ms = 60_000) {
  const had = new Set((await state(tab)).ids)
  await press(tab, axis, dir)
  const s = await until(tab, (s) => s.status !== 'computing' && s.status !== 'signing' && (s.ids.some((id) => !had.has(id)) || (s.fresh && s.status === 'infeasible')), ms)
  if (!s) { log(`   tab ${tab.name}: nothing came of the press in ${ms} ms: ${JSON.stringify({ ...(await state(tab)), ids: undefined })}`); return null }
  const id = s.ids.find((id) => !had.has(id)) ?? null
  if (!id) log(`   tab ${tab.name} refused: ${s.msg}`)
  return id
}
const chain = (w) => w.store.filter((e) => e.kind === 3333 && e.pubkey === w.pk)
const tips = (w) => { const c = chain(w); const named = new Set(c.map(prevOf)); return c.filter((e) => !named.has(e.id)).map((e) => e.id) }
/** Both tabs on the relay's one head with nothing unsent. */
const inStep = async (w, ms = 45_000) => {
  const end = Date.now() + ms; let last = '', since = Date.now()
  for (;;) {
    const t = tips(w); const ss = await Promise.all(w.tabs.map(state))
    const now = `${t} ${chain(w).length} ${w.signed.size}`
    if (now !== last || ss.some((s) => s.status === 'computing')) { last = now; since = Date.now() }
    if (t.length === 1 && ss.every((s) => s.head === t[0] && s.unsent === 0) && Date.now() - since > 4000) return true
    if (Date.now() > end) return false
    await sleep(400)
  }
}

/** What the relay has against what the tabs show, and a tab opened afresh. */
async function compare(w, name) {
  const step = await inStep(w)
  const c = chain(w)
  const froms = new Map(); const forks = []
  for (const e of c) { const p = prevOf(e); if (!p) continue; if (froms.has(p)) forks.push(`from ${short(p)}: ${[froms.get(p), e.id].map((id) => `${short(id)} (${w.sends.filter((x) => x.id === id).slice(0, 3).map((x) => `${x.tab} ${x.t - T0} ms`).join(', ')})`).join(' and ')}`); froms.set(p, e.id) }
  ok(`${name}: no fork on the relay`, forks.length === 0, forks.join(', ') || `${c.length} moves in one line`)
  const ss = await Promise.all(w.tabs.map(state))
  ok(`${name}: both tabs show the relay's chain`, step && ss.every((s) => s.ids.length === c.length && s.ids.every((id) => c.some((e) => e.id === id)) && !s.fork && !s.conflict && !s.asking && !s.back && !s.holds), ss.map((s, i) => `${w.tabs[i].name} ${s.ids.length} moves, head ${short(s.head)}, unsent ${s.unsent}${s.fork ? ', FORK' : ''}${s.conflict ? `, asks ${s.conflict}` : ''}${s.asking ? ', asking' : ''}${s.back ? ', taking back' : ''}${s.holds ? ', held' : ''}`).join('; ') + `; relay ${c.length}, head ${tips(w).map(short)}`)
  const fresh = await w.open('fresh')
  const f = await until(fresh, (s) => s.head === tips(w)[0] && s.unsent === 0, 45_000) ?? await state(fresh)
  ok(`${name}: a tab opened afresh shows it too`, f.ids.length === c.length && f.head === tips(w)[0] && !f.fork, `${f.ids.length} moves, head ${short(f.head)}`)
  const aside = new Set(await fresh.page.evaluate(async () => (await (await import('/src/lib/chainStore.ts')).rowsSetAside(window.__store.getState().identity.pubkey)).flatMap((b) => b.events.map((e) => e.id))))
  await w.close(fresh)
  const gone = [...w.signed.values()].filter((e) => !c.some((x) => x.id === e.id) && !aside.has(e.id))
  const put = [...w.signed.keys()].filter((id) => !c.some((x) => x.id === id) && aside.has(id))
  ok(`${name}: no move is lost`, gone.length === 0, gone.length ? gone.map((e) => `${short(e.id)} of tab ${e.by} from ${short(e.prev)}`).join(', ') : `${w.signed.size} signed, ${put.length} set aside`)
  // The same move to the same relay after that relay had said OK.
  const okAt = new Map(); const twice = []; let both = 0; const firstTab = new Map()
  for (const s of w.sends.filter((x) => x.kind === 3333)) {
    const k = `${s.id} ${s.at}`
    if (okAt.has(k) && s.t > okAt.get(k).t + 50) twice.push(`${short(s.id)} to ${s.at.replace('wss://', '')} by ${okAt.get(k).tab}, again by ${s.tab} ${s.t - okAt.get(k).t} ms after its OK`)
    else if (firstTab.has(k) && firstTab.get(k) !== s.tab) both++
    if (!firstTab.has(k)) firstTab.set(k, s.tab)
    if (s.ok && !okAt.has(k)) okAt.set(k, { t: s.ok, tab: s.tab })
  }
  ok(`${name}: no move is sent again after its OK`, twice.length === 0, `${twice.slice(0, 6).join('; ')}${twice.length ? ` (${twice.length})` : ''}${both ? ` ${both} sent by both tabs before an OK` : ''}`)
  if (w.errors.length) log(`   page errors: ${w.errors.splice(0).slice(0, 5).join(' | ')}`)
}

/** Two tabs, a few moves in. */
async function pair(label) {
  const w = await world(label)
  const a = await w.open('A')
  await sleep(4000)
  for (let i = 0; i < 2; i++) if (!(await hop(a, 'x', 1, 120_000))) log(`   ${label}: move ${i} did not land`)
  const b = await w.open('B')
  log(`${label}: ready ${await inStep(w)}, ${chain(w).length} moves`)
  return { w, a, b }
}

const cases = {
  async turn() {
    const { w, a, b } = await pair('turn')
    for (let i = 0; i < ROUNDS; i++) for (const t of [a, b]) { await t.page.bringToFront(); const id = await hop(t, i % 2 ? 'y' : 'x'); log(`   turn ${i} tab ${t.name}: ${short(id)}`) }
    await compare(w, 'in turn')
    // Not waiting for the other tab to have heard.
    for (let i = 0; i < ROUNDS; i++) { const x = await hop(a, 'z'); const y = await hop(b, 'z'); log(`   quick ${i}: A ${short(x)}, B ${short(y)}`) }
    await compare(w, 'in turn, at once after each other')
  },
  async same() {
    const { w, a, b } = await pair('same')
    for (let i = 0; i < ROUNDS * 2; i++) {
      const [x, y] = await Promise.all([hop(a, 'x', i % 2 ? -1 : 1), hop(b, 'y', i % 2 ? -1 : 1)])
      log(`   round ${i}: A ${short(x)}, B ${short(y)}`)
      if (i % 2 === 0) await sleep(1500)
    }
    await compare(w, 'at the same moment')
  },
  async walk() {
    const { w, a, b } = await pair('walk')
    const enter = (t) => ask(t, () => { window.__walk.getState().setGravity(false); if (!window.__store.getState().walking) window.__walk.getState().enter(); return window.__store.getState().walking })
    const leave = (t) => ask(t, () => { window.__walk.getState().exit({ land: true }) })
    const steps = async (t, names) => { for (const n of names) { await ask(t, (n) => { window.__walk.getState().press(n) }, n); await sleep(250) } await ask(t, () => { window.__walk.getState().settle() }) }
    const n0 = chain(w).length
    log('   A walks', await enter(a)); await steps(a, ['away', 'away', 'left']); await sleep(8000); await leave(a); await inStep(w)
    log('   B walks', await enter(b)); await steps(b, ['away', 'right', 'away']); await sleep(8000); await leave(b)
    await compare(w, 'WALK in turn')
    ok('WALK in turn: both walks made moves', chain(w).length >= n0 + 2, `${chain(w).length - n0} moves`)
    await Promise.all([enter(a), enter(b)])
    await Promise.all([steps(a, ['away', 'left', 'away', 'left']), steps(b, ['toward', 'right', 'toward', 'right'])])
    await sleep(12_000); await Promise.all([leave(a), leave(b)])
    await compare(w, 'WALK in both at once')
    await enter(a)
    await Promise.all([steps(a, ['away', 'away', 'left', 'left']), hop(b, 'y')])
    await sleep(8000); await leave(a)
    await compare(w, 'WALK in one, a hop in the other')
  },
  async close() {
    for (const fate of ['silent', 'lost']) {
      const { w, a, b } = await pair(`close-${fate}`)
      let hit = null
      w.onMove = (ev, tab) => { if (tab !== b) return 'ok'; if (!hit) { hit = ev.id; void w.close(b) } return fate }
      const from = tips(w)[0]
      await press(b, 'y')
      for (let i = 0; i < 300 && !hit; i++) await sleep(100)
      await sleep(500); w.onMove = null
      log(`   B closed in the middle of sending ${short(hit)} from ${short(from)}, ${fate === 'lost' ? 'which never arrived' : 'which arrived'}`)
      ok(`closed mid-send (${fate}): it was`, !!hit && b.closed)
      const id = await hop(a, 'x'); log(`   A moves: ${short(id)}, ${(await state(a)).msg ?? ''}`)
      const b2 = await w.open('B'); await sleep(3000)
      const id2 = await hop(b2, 'x'); log(`   B, opened again, moves: ${short(id2)}`)
      await compare(w, `closed mid-send, the move ${fate === 'lost' ? 'never arrived' : 'arrived with no answer'}`)
    }
  },
  async gone() {
    let met = 0, forked = 0
    for (let i = 0; i < ROUNDS * 2; i++) {
      const { w, a, b } = await pair(`gone-${i}`)
      let first = null
      const from2 = (p) => [...w.signed.values()].filter((e) => e.prev === p)
      // The one that sent closes 600 ms later, when the other has signed another move from the same place.
      w.quiet = true
      w.onMove = (ev, tab) => { const p = prevOf(ev); setTimeout(() => { if (!first && from2(p).length > 1) { first = { id: ev.id, tab, from: p }; void w.close(tab) } }, 600); return 'ok' }
      // Right after another hop the two tabs sign apart; from rest one mostly has the other's move before it signs.
      for (let k = 0; k < 8 && !first; k++) await Promise.all([hop(a, 'x', k % 2 ? -1 : 1, 8000).catch(() => null), hop(b, 'y', k % 2 ? -1 : 1, 8000).catch(() => null)])
      for (let k = 0; k < 20 && !first?.tab.closed; k++) await sleep(100)
      if (!first) { log(`   round ${i}: the tabs never signed apart`); w.quiet = false; w.onMove = null; await w.ctx.close(); continue }
      const from = first.from
      const left = first?.tab === a ? b : a
      await sleep(12_000)
      const two = from2(from)
      const out = chain(w).filter((e) => prevOf(e) === from)
      if (two.length > 1) met++
      if (out.length > 1) forked++
      const s = await state(left)
      log(`   round ${i}: ${first?.tab.name} sent ${short(first?.id)} and closed; ${two.length} moves signed from ${short(from)}, ${out.length} on the relay; ${left.name}: head ${short(s.head)}, unsent ${s.unsent}${s.conflict ? `, asks ${s.conflict}` : ''}`)
      w.onMove = null; w.quiet = false
      await w.ctx.close()
    }
    ok('the first closes while the other waits: met', met > 0, `${met} of ${ROUNDS * 2} rounds with a move each`)
    ok('the first closes while the other waits: no fork on the relay', forked === 0, `${forked} forked`)
  },
  async reload() {
    const { w, a, b } = await pair('reload')
    for (let i = 0; i < ROUNDS; i++) {
      const [mover, other] = i % 2 ? [b, a] : [a, b]
      const moving = hop(mover, i % 2 ? 'y' : 'x')
      await sleep(i * 400)
      await other.page.reload({ waitUntil: 'domcontentloaded' })
      const x = await moving
      // And its own reload with a move just pressed.
      await ready(other); const y = await hop(other, 'z')
      log(`   round ${i}: ${mover.name} ${short(x)} while ${other.name} reloads, then ${other.name} ${short(y)}`)
      await press(mover, 'x'); await sleep(300 + i * 500); await mover.page.reload({ waitUntil: 'domcontentloaded' }); await ready(mover)
    }
    await sleep(5000)
    await compare(w, 'a reload while the other sends')
  },
  async off() {
    const { w, a, b } = await pair('off')
    await w.relayOff()
    await sleep(1500)
    const n = w.signed.size
    const [x, y] = await Promise.all([hop(a, 'x', 1, 40_000), hop(b, 'y', 1, 40_000)])
    log(`   LIVE with the relay away: A ${short(x)} (${(await state(a)).msg ?? ''}), B ${short(y)} (${(await state(b)).msg ?? ''}), ${w.signed.size - n} signed`)
    for (const t of [a, b]) await ask(t, () => window.__store.getState().setLive(false))
    for (const t of [a, b, a, b]) { const id = await hop(t, 'z', 1, 40_000); log(`   LOCAL, tab ${t.name}: ${short(id)}, ${(await state(t)).msg ?? ''}`) }
    const [p, q] = await Promise.all([hop(a, 'x', 1, 40_000), hop(b, 'y', 1, 40_000)])
    log(`   LOCAL, both at once: A ${short(p)}, B ${short(q)}`)
    w.relayOn()
    for (const t of [a, b]) await ask(t, () => { const s = window.__store.getState(); s.setLive(true); s.publishNow() })
    await sleep(15_000)
    const [r, s] = [await hop(a, 'x'), await hop(b, 'x')]
    log(`   back, LIVE: A ${short(r)}, B ${short(s)}`)
    await compare(w, 'the relay away and back')
    const n1 = chain(w).length
    for (const t of [a, b]) await ask(t, () => window.__store.getState().setLive(false))
    await sleep(1000); const m = w.signed.size
    // LOCAL moves are signed only while a relay answers, and sent to none.
    for (const t of [a, b]) { const id = await hop(t, 'z', 1, 40_000); await sleep(2000); log(`   LOCAL, tab ${t.name}: ${short(id)}`) }
    const [c, d] = await Promise.all([hop(a, 'x', 1, 40_000), hop(b, 'y', 1, 40_000)])
    log(`   LOCAL, both at once: A ${short(c)}, B ${short(d)}`)
    ok('LOCAL: moves were made and none was sent', w.signed.size >= m + 2 && chain(w).length === n1, `${w.signed.size - m} signed, ${chain(w).length - n1} sent`)
    // The relay goes away as the first of them is on its way: it arrived, and nobody heard so.
    let cut = false; w.onMove = () => { if (!cut) { cut = true; setTimeout(() => void w.relayOff(), 0) } return 'silent' }
    await Promise.all([a, b].map((t) => ask(t, () => { const s = window.__store.getState(); s.setLive(true); s.publishNow() })))
    for (let i = 0; i < 100 && !cut; i++) await sleep(200)
    await sleep(3000); w.onMove = null
    ok('the relay went away in the middle of a send', cut, `${chain(w).length - n1} had arrived`)
    // The browser refuses a reload that meets another one on its way.
    for (let i = 0; i < 4; i++) { try { await b.page.reload({ waitUntil: 'domcontentloaded' }); break } catch (e) { log(`   reload again: ${e.message.split('\n')[0]}`); await sleep(2000) } }
    await ready(b); await sleep(4000)
    w.relayOn()
    await Promise.all([a, b].map((t) => ask(t, () => { const s = window.__store.getState(); s.setLive(true); s.publishNow() })))
    await sleep(15_000)
    log(`   back, LIVE: A ${short(await hop(a, 'x'))}, B ${short(await hop(b, 'x'))}`)
    await compare(w, 'LOCAL moves in both, sent when the relay is back')
  },
  async full() {
    const { w, a, b } = await pair('full')
    const cdp = await w.ctx.newCDPSession(a.page)
    const origin = new URL(url).origin
    const room = async (bytes) => { await cdp.send('Storage.overrideQuotaForOrigin', bytes === null ? { origin } : { origin, quotaSize: bytes }); log(`   quota ${bytes ?? 'as usual'}: ${JSON.stringify(await a.page.evaluate(() => navigator.storage.estimate().then((e) => ({ usage: e.usage, quota: e.quota }))))}`) }
    const spare = () => a.page.evaluate(() => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k.startsWith('onosendai:chain-unsaved:')).map((k) => k.split(':').slice(3).join(':').slice(0, 14)))
    await room(1)
    const x = await hop(a, 'x'); const y = await hop(b, 'x'); log(`   full, in turn: A ${short(x)}, B ${short(y)}, spare key ${JSON.stringify(await spare())}`)
    await sleep(3000); const p = await hop(a, 'y'); await sleep(3000); log(`   full, A again: ${short(p)}, spare key ${JSON.stringify(await spare())}`)
    ok('full: the browser really refused the saves', (await spare()).length > 0 || w.says.some((s) => /STORAGE FULL/.test(s)), w.says.filter((s) => /STORAGE|SAVED/.test(s)).slice(0, 2).join(' | '))
    // LOCAL moves nothing but this device has, then the tab that made them is closed.
    for (const t of [a, b]) await ask(t, () => window.__store.getState().setLive(false))
    const l1 = await hop(b, 'x', 1, 40_000); const l2 = await hop(b, 'x', 1, 40_000); log(`   full, LOCAL in B: ${short(l1)} ${short(l2)}, then B is closed`)
    await w.close(b)
    await room(null)
    const l3 = await hop(a, 'y', 1, 40_000); log(`   room again, A moves: ${short(l3)}, ${(await state(a)).msg ?? ''}`)
    const b2 = await w.open('B'); await sleep(3000)
    for (const t of [a, b2]) await ask(t, () => { const s = window.__store.getState(); s.setLive(true); s.publishNow() })
    await sleep(8000)
    log(`   B opened again: ${short(await hop(b2, 'z'))}, then A: ${short(await hop(a, 'z'))}`)
    await compare(w, 'storage full and room again')
  },
  async fullwarn() {
    let rounds = 0, warned = 0, asked = 0, stuck = 0, forked = 0
    for (let i = 0; i < ROUNDS * 2 && rounds < ROUNDS; i++) {
      const { w, a, b } = await pair(`fullwarn-${i}`)
      const cdp = await w.ctx.newCDPSession(a.page)
      await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: 1 })
      // The browser takes a while to go by it: full is when it refuses a write.
      const refused = await ask(a, async () => {
        const db = await new Promise((ok, no) => { const q = indexedDB.open('two-tabs-check'); q.onupgradeneeded = () => q.result.createObjectStore('x', { autoIncrement: true }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) }).catch(() => null)
        if (!db) return true
        for (let n = 0; n < 40; n++) { const said = await new Promise((done) => { const t = db.transaction('x', 'readwrite'); t.objectStore('x').add('.'.repeat(200_000)); t.oncomplete = () => done(null); t.onabort = () => done(t.error?.name ?? 'aborted') }); if (said) { db.close(); return said } await new Promise((r) => setTimeout(r, 500)) }
        db.close(); return false
      })
      for (let k = 0; k < 3; k++) { const [x, y] = await Promise.all([hop(a, 'x'), hop(b, 'y')]); log(`   ${i}.${k}: A ${short(x)}, B ${short(y)}`); await sleep(500) }
      await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin })
      const out = w.says.filter((x) => /STORAGE FULL/.test(x)).length
      if (!refused || out === 0) { log(`   ${i}: no save was refused`); await w.ctx.close(); continue }
      rounds++
      // A refused save is tried again after 30 s.
      await sleep(40_000)
      const fork = new Set(chain(w).map(prevOf)).size < chain(w).length; if (fork) forked++
      for (const t of [a, b]) {
        const s = await state(t)
        log(`   ${i}: tab ${t.name}: head ${short(s.head)}, unsent ${s.unsent}${s.conflict ? `, asks ${s.conflict}` : ''}${s.asking ? ', asking' : ''}${s.holds ? ', held' : ''}; relay ${chain(w).length} moves${fork ? ', FORK' : ''}`)
        if (s.conflict) asked++
        if (s.holds && !fork) {
          warned++
          await t.page.reload({ waitUntil: 'domcontentloaded' }); await ready(t); await sleep(4000)
          const r = await state(t); const id = await hop(t, 'z', 1, 30_000)
          log(`   ${i}: tab ${t.name} loaded again: ${r.holds ? 'still held' : 'not held'}${r.conflict ? `, asks ${r.conflict}` : ''}, moves: ${short(id)}`)
        } else if (!s.conflict && !fork) { const id = await hop(t, 'z', 1, 30_000); if (!id) stuck++; log(`   ${i}: tab ${t.name} moves on: ${short(id)}`); await sleep(1500) }
      }
      await sleep(3000)
      if (new Set(chain(w).map(prevOf)).size < chain(w).length && !fork) forked++
      await w.ctx.close()
    }
    log(`   ${rounds} rounds, ${forked} forked, ${asked} tabs were asked which to keep`)
    ok('storage full and room again: there were rounds', rounds > 0)
    ok('storage full and room again: no fork on the relay', forked === 0, `${forked}`)
    ok('storage full and room again: no tab says the chain may have forked', warned === 0, `${warned} did`)
    ok('storage full and room again: a tab that is not asked moves on', stuck === 0, `${stuck} did not`)
  },
  async fullsame() {
    let rounds = 0, forked = 0
    for (let i = 0; i < ROUNDS * 2 && rounds < ROUNDS; i++) {
      const { w, a, b } = await pair(`fullsame-${i}`)
      const cdp = await w.ctx.newCDPSession(a.page)
      await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: 1 })
      // The browser takes a while to go by it: full is when it refuses a write.
      const refused = await ask(a, async () => {
        const db = await new Promise((ok, no) => { const q = indexedDB.open('two-tabs-check'); q.onupgradeneeded = () => q.result.createObjectStore('x', { autoIncrement: true }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) }).catch(() => null)
        if (!db) return true
        for (let n = 0; n < 40; n++) { const said = await new Promise((done) => { const t = db.transaction('x', 'readwrite'); t.objectStore('x').add('.'.repeat(200_000)); t.oncomplete = () => done(null); t.onabort = () => done(t.error?.name ?? 'aborted') }); if (said) { db.close(); return said } await new Promise((r) => setTimeout(r, 500)) }
        db.close(); return false
      })
      const from = w.says.length
      for (let k = 0; k < 3; k++) { const [x, y] = await Promise.all([hop(a, 'x'), hop(b, 'y')]); log(`   ${i}.${k}: A ${short(x)}, B ${short(y)}`); await sleep(2000) }
      await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin })
      const seen = new Map()
      for (const e of chain(w)) { const p = prevOf(e); if (p && seen.has(p)) { const two = [seen.get(p), short(e.id)]; for (const n of w.notes.filter((n) => two.some((id) => n.ids.includes(id) || n.key.includes(id)))) log(`   note ${n.tab} at ${n.t - T0} ms: ${n.key} sent ${n.sent} moves ${n.ids}; it could read: ${n.others.join(' ')}`) } if (p) seen.set(p, short(e.id)) }
      const full = refused && ['A', 'B'].every((t) => w.says.some((s) => s.startsWith(`${t}: STORAGE FULL`))); void from
      log(`   ${i}: a write was refused: ${refused}; both tabs were out of room: ${full}`)
      if (full) { rounds++; if (new Set(chain(w).map(prevOf)).size < chain(w).length) forked++ }
      await compare(w, `storage ${full ? 'full' : 'NOT full'}, at the same moment, ${i}`)
      await w.ctx.close()
    }
    log(`   ${rounds} rounds with storage full in both tabs, ${forked} forked`)
    ok('storage full: there were rounds', rounds > 0)
  },
  async lag() {
    const { w, a, b } = await pair('lag')
    const got = []
    for (let i = 0; i < 30; i++) {
      const seen = b.page.evaluate((k) => window.__poll(k, 20000), `lag-${i}`).catch(() => null)
      await sleep(100)
      if (i >= 15) await Promise.all([press(a, 'x', i % 2 ? 1 : -1), press(b, 'y', i % 2 ? 1 : -1)]).catch(() => {})
      await ask(a, (k) => localStorage.setItem(k, String(Date.now())), `lag-${i}`)
      got.push(await seen)
    }
    log(`   ms until the other tab reads a write, both idle: ${got.slice(0, 15)}`); log(`   and with both moving: ${got.slice(15)}`)
    ok('lag: measured', got.filter((x) => x !== null).length > 20); void w
  },
  async slow() {
    // Another page of the site reads the chain's database for that long: the tabs can read it too, and their commits wait.
    for (const [name, ms, hops] of [['slow', 5000, 1], ['silent', 14_000, 2]]) for (let i = 0; i < ROUNDS; i++) {
      const { w, a, b } = await pair(`${name}-${i}`)
      const busy = await w.ctx.newPage(); await busy.route('**/blank-page', (x) => x.fulfill({ contentType: 'text/html', body: '<p>blank' })); await busy.goto(new URL('/blank-page', url).href)
      const keep = busy.evaluate((ms) => new Promise((done, no) => {
        const q = indexedDB.open('onosendai:events'); q.onerror = () => no(q.error)
        q.onsuccess = () => { const db = q.result; const names = [...db.objectStoreNames]; const t = db.transaction(names, 'readonly'); const end = performance.now() + ms; let had = null; const more = () => { had ??= performance.now(); if (performance.now() < end) t.objectStore(names[0]).get('none').onsuccess = more }; more(); t.oncomplete = () => { db.close(); done(Math.round(performance.now() - had)) } }
      }), ms)
      await sleep(300)
      for (let k = 0; k < hops; k++) { const [x, y] = await Promise.all([hop(a, 'x'), hop(b, 'y')]); log(`   ${name} ${i}.${k}: A ${short(x)}, B ${short(y)}`) }
      log(`   the database was kept for ${await keep} ms`); await busy.close(); await sleep(3000)
      await compare(w, `the database ${name}, at the same moment, ${i}`)
      await w.ctx.close()
    }
  },
  async walkleft() {
    // A tab that goes on showing the other tab's move as unsent: for how long, and whether it can move.
    const { w, a, b } = await pair('walkleft')
    const enter = (t) => ask(t, () => { window.__walk.getState().setGravity(false); if (!window.__store.getState().walking) window.__walk.getState().enter(); return window.__store.getState().walking })
    const steps = async (t, names) => { for (const n of names) { await ask(t, (n) => { window.__walk.getState().press(n) }, n); await sleep(250) } await ask(t, () => { window.__walk.getState().settle() }) }
    let left = null
    for (let i = 0; i < 8 && !left; i++) {
      await Promise.all([enter(a), enter(b)])
      await Promise.all([steps(a, ['away', 'left', 'away', 'left']), steps(b, ['toward', 'right', 'toward', 'right'])])
      await sleep(12_000); await Promise.all([a, b].map((t) => ask(t, () => { window.__walk.getState().exit({ land: true }) })))
      await sleep(15_000)
      for (const t of [a, b]) { const s = await state(t); if (s.unsent > 0 && s.head === tips(w)[0]) left = t }
      log(`   try ${i}: ${left ? `tab ${left.name} shows ${(await state(left)).unsent} unsent that the relay has` : 'both show all sent'}`)
    }
    if (!left) { ok('WALK leftover: met', false); return }
    const said = () => ask(left, () => { const s = window.__store.getState(); return s.events.filter((e) => s.published[e.id] !== 'ok').map((e) => `${e.id.slice(0, 6)} ${s.published[e.id] ?? 'none'}`).join(', ') })
    log(`   it says: ${await said()}`)
    const t0 = Date.now(); const by = await until(left, (s) => s.unsent === 0, 240_000)
    log(`   by itself: ${by ? `cleared after ${Math.round((Date.now() - t0) / 1000)} s more` : 'still there after 4 minutes more'}`)
    const id = await hop(left, 'z'); const after = await until(left, (s) => s.unsent === 0, 30_000)
    log(`   a hop in that tab: ${short(id)}, ${id && chain(w).some((e) => e.id === id) ? 'on the relay' : 'not on the relay'}; then ${after ? 'all sent' : `still unsent: ${await said()}`}`)
    ok('WALK leftover: that tab can move meanwhile', !!id)
    await compare(w, 'WALK leftover')
  },
  async build() {
    const { w, a, b } = await pair('build')
    const plot = (t) => t.page.evaluate(async () => {
      await (await import('/src/store/padMode.ts')).enterTerrainMode()
      const m = await import('/src/store/useTerrain.ts')
      for (let i = 0; i < 100 && !m.terrainSession; i++) await new Promise((r) => setTimeout(r, 200))
      const s = m.terrainSession; const at = m.offsetOf(s, m.headNow())
      const slot = s.world.slotAtCs(at[0], at[1], at[2])
      return { key: slot?.key ?? null, at }
    })
    const pa = await plot(a); const pb = await plot(b)
    await sleep(8000)
    log('   the plot', JSON.stringify({ pa, pb }))
    const claim = await a.page.evaluate(async (key) => { const t = (await import('/src/store/useTerrain.ts')); await t.useTerrain.getState().develop(key); return { msg: t.useTerrain.getState().message, rev: t.terrainSession.revisions.get(key) ?? null } }, pa.key)
    log('   A develops it', JSON.stringify(claim))
    await sleep(8000)
    if (!claim.rev) { const c2 = await a.page.evaluate(async (key) => { const t = (await import('/src/store/useTerrain.ts')); await t.useTerrain.getState().survey(key); return { msg: t.useTerrain.getState().message, rev: t.terrainSession.revisions.get(key) ?? null } }, pa.key); log('   A surveys it instead', JSON.stringify(c2)); await sleep(5000) }
    const sb = await b.page.evaluate(async (key) => { const t = (await import('/src/store/useTerrain.ts')); const had = t.terrainSession.revisions.get(key) ?? null; if (!had) await t.useTerrain.getState().survey(key); return { had, msg: t.useTerrain.getState().message, rev: t.terrainSession.revisions.get(key) ?? null } }, pa.key)
    log('   B surveys it', JSON.stringify(sb)); await sleep(5000)
    const place = (t, cells) => t.page.evaluate(async (cells) => {
      const m = await import('/src/store/useTerrain.ts'); const st = () => m.useTerrain.getState(); const s = m.terrainSession
      st().carry(3, cells.length); if (!st().inventory.hotbar.includes(3)) st().assignSlot(3, 8); st().selectSlot(st().inventory.hotbar.indexOf(3))
      const o = s.world.origin; const h = m.headNow(); const at = m.offsetOf(s, h); const done = []
      for (const [x, y, z] of cells) if (st().place(null, { cell: [at[0] + x, at[1] + y, at[2] + z], eye: null })) done.push(`${o.x + BigInt(at[0] + x)},${o.y + BigInt(at[1] + y)},${o.z + BigInt(at[2] + z)}`)
      return { done, msg: st().message }
    }, cells)
    const has = (t, cells) => t.page.evaluate(async (cells) => { const m = await import('/src/store/useTerrain.ts'); const s = m.terrainSession; const o = s.world.origin; return cells.filter((c) => { const [x, y, z] = c.split(',').map(BigInt); return s.world.blockCs(Number(x - o.x), Number(y - o.y), Number(z - o.z)) !== 3 }) }, cells)
    const all = []
    const put = async (t, cells) => { const r = await place(t, cells); log(`   ${t.name} placed ${r.done.length} of ${cells.length}: ${r.msg ?? ''}`); all.push(...r.done); return r.done.length }
    // Cells towards the middle of the chunk, off the walker's own.
    const side = (n, c = 32) => (((n % c) + c) % c < c / 2 ? 1 : -1)
    const [sx, sy, sz] = pa.at.map((n) => side(n))
    const row = (y, z, from, n) => Array.from({ length: n }, (_, i) => [sx * (from + i), sy * y, sz * z])
    let n = await put(a, row(1, 3, 0, 4)); await sleep(6000)
    n += await put(b, row(2, 3, 0, 4)); await sleep(6000)
    n += (await Promise.all([put(a, row(3, 4, 0, 4)), put(b, row(4, 4, 0, 4))])).reduce((x, y) => x + y, 0)
    ok('build: both tabs placed blocks', n >= 12, `${n} placed`)
    // A move in one while the other builds: the chain and the blocks do not mix.
    await Promise.all([put(b, row(5, 5, 0, 3)), hop(a, 'x')])
    // Shared after a pause; then each tab shows the other's.
    let missA = [], missB = []
    for (let i = 0; i < 30; i++) { [missA, missB] = await Promise.all([has(a, all), has(b, all)]); if (!missA.length && !missB.length && i > 8) break; await sleep(3000) }
    ok('build: both tabs show every block of both', missA.length === 0 && missB.length === 0, `${all.length} blocks, A lacks ${missA.length}, B lacks ${missB.length}`)
    const layers = w.store.filter((e) => e.kind === 33339)
    ok('build: the relay has the plot', layers.length > 0, `${layers.length} layer events, ${w.sends.filter((s) => s.kind === 33339).length} sends`)
    // A device with nothing but the relay.
    const ctx0 = w.ctx
    const fresh = await w.open('C'); await plot(fresh); await sleep(15_000)
    const missC = await has(fresh, all); ok('build: a tab opened afresh shows every block', missC.length === 0, `lacks ${missC.length}`)
    void ctx0
    await a.page.screenshot({ path: `${out}/build-a.png` }); await b.page.screenshot({ path: `${out}/build-b.png` })
    await w.close(fresh)
    await compare(w, 'building in both')
  },
  async held() {
    for (const [size, view, phone] of [['desktop', { width: 1440, height: 900 }, false], ['phone' , { width: 390, height: 844 }, true]]) {
      const w = await world(`held-${size}`, view, phone)
      const a = await w.open('A'); await sleep(4000)
      for (let i = 0; i < 2; i++) await hop(a, 'x', 1, 120_000)
      await inStep(w)
      // Two tabs that are gone each handed a relay a move from this head and heard nothing: what they leave behind.
      const two = await a.page.evaluate(async () => {
        const ev = await import('/src/lib/events.ts'); const ph = await import('/src/store/fixtures/provedHop.ts')
        const s = window.__store.getState(); const head = s.events[s.events.length - 1]; const at = ev.parseAction(head)
        const out = []
        for (const axis of ['x', 'y']) {
          const to = { ...at.position, [axis]: at.position[axis] % 2n === 0n ? at.position[axis] + 1n : at.position[axis] - 1n }
          const p = ph.provedHop({ position: at.position, pendingTarget: to, plane: at.plane, prevEventId: head.id })
          out.push(await s.signEvent(ev.hopTemplate({ createdAt: Math.floor(Date.now() / 1000) + out.length, genesisId: s.events[0].id, previousId: head.id, prevCoordHex: head.tags.find((t) => t[0] === 'C')[1], to, plane: at.plane, proofHash: p.proofHash, mn: p.hop.mnHex, mp: p.hop.mpHex })))
        }
        return out
      })
      await w.close(a)
      const helper = await w.ctx.newPage(); await helper.route('**/blank-page', (x) => x.fulfill({ contentType: 'text/html', body: '<p>blank' })); await helper.goto(new URL('/blank-page', url).href)
      await helper.evaluate(([pk, two]) => { two.forEach((e, i) => localStorage.setItem(`onosendai:chain-unsaved:${pk}:gone${i}.1`, JSON.stringify({ sent: 1, moves: [e] }))) }, [w.pk, two])
      await helper.close()
      w.mute = true
      const b = await w.open('B')
      const s = await until(b, (s) => s.asking, 30_000)
      await sleep(5000)
      await b.page.getByRole('button', { name: 'LATER' }).click({ timeout: 5000 }).catch(() => {}); await sleep(800)
      const line = await b.page.evaluate(async () => { const t = (await import('/src/store/useToast.ts')).useToast.getState().toast; return t ? `${t.label}. ${t.meta}` : null })
      ok(`${size}: the CHAIN HELD line shows`, !!s && /^CHAIN HELD/.test(line ?? ''), line ?? 'no line')
      await b.page.screenshot({ path: `${out}/chain-held-${size}.png` })
      const before = w.signed.size; const id = await hop(b, 'z', 1, 15_000)
      ok(`${size}: a move is not signed meanwhile`, id === null && w.signed.size === before && !chain(w).some((e) => two.some((x) => x.id === e.id)), (await state(b)).msg ?? '')
      await b.page.screenshot({ path: `${out}/chain-held-${size}-after-a-press.png` })
      // The relay answers: it has the second one only.
      w.store.push(two[1]); w.mute = false
      await w.relayOff(); w.relayOn()
      const done = await until(b, (s) => !s.asking && s.head === two[1].id, 60_000)
      await sleep(1500)
      ok(`${size}: once a relay answers, the move it has goes on, and no fork is spoken of`, !!done && !done.fork, JSON.stringify({ ...(done ?? await state(b)), ids: undefined }))
      await ready(b); await b.page.screenshot({ path: `${out}/chain-held-${size}-answered.png`, timeout: 30_000 }).catch((e) => log(`   no picture: ${e.message.split('\n')[0]}`))
      await compare(w, `${size}, answered`)
      await w.ctx.close()
    }
  },
}

// The dev server finds what the app needs on its first load, and reloads the page for it: that is over before a case starts.
{
  const w = await world('warm'); const t = await w.open('W'); await sleep(8000); await ready(t)
  for (const m of ['store/useWalk.ts', 'store/padMode.ts', 'store/useTerrain.ts', 'store/fixtures/provedHop.ts', 'lib/chainStore.ts', 'lib/events.ts']) await t.page.evaluate((m) => import(`/src/${m}`).then(() => {}), m).catch(async () => { await sleep(3000); await ready(t) })
  await hop(t, 'x', 1, 90_000).catch(() => null)
  for (let i = 0, quiet = 0; i < 6 && quiet < 2; i++) { let again = 0; const n = () => { again++ }; await t.page.reload({ waitUntil: 'domcontentloaded' }); t.page.on('framenavigated', n); await ready(t).catch(() => {}); await sleep(9000); t.page.off('framenavigated', n); quiet = again ? 0 : quiet + 1 }
  await w.ctx.close()
}
for (const [name, run] of Object.entries(cases)) {
  if (ONLY && !ONLY.has(name)) continue
  log(`== ${name}`)
  try { await run() } catch (e) { ok(`${name}: ran to its end`, false, String(e.stack ?? e).slice(0, 600)) }
  for (const c of browser.contexts()) await c.close().catch(() => {})
}
await browser.close()
const failed = results.filter((r) => !r.pass)
console.log(failed.length ? `${failed.length} of ${results.length} FAILED:\n${failed.map((f) => `  ${f.name}`).join('\n')}` : `ALL ${results.length} PASS`)
process.exit(failed.length ? 1 : 0)
