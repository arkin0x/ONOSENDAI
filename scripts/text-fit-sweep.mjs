/**
 * text-fit-sweep.mjs: every main screen, drawn with text as wide as people's phones and computers draw it, and read for
 * words that do not fit (2026-12-21: the server's own font is a sixth narrower than any real device's, and hid them).
 *
 * At 360x740, 390x844, 844x390 and 1440x900 it opens the HUD in MAIN (GO), VIEW, SCAN and placing, the bag's tabs, the
 * survey card, the item, chest and key cards, the composers, the menu with Settings, chat, the blueprint tool, the
 * windows from the menu and the tutorial's steps, saves a picture of each, and prints per picture, for words on screen:
 *   cut    clipped by a box of its own or one round it (a "..." included), sideways or down
 *   off    past the edge of the screen
 *   over   on top of other words, or a button on another button
 *   wrap   a button's or tab's words on more than one line
 *   side   a box that scrolls sideways
 * Not each one is a fault (a long name may end in "..."): look at the picture. Long screens are scrolled through.
 *
 * Nothing reaches a relay: every request but this machine's is refused and every socket is answered here.
 *
 * Usage: start the dev server, then node scripts/text-fit-sweep.mjs [address] [folder]
 *   SIZE=390x844[,...]  these sizes (any)   ONLY=bag,menu  only states whose name holds one of these
 *   FLAT=1              no scene and no blur: a big window drawn in software waits on them, the words do not
 *   FONT=narrow         the old 0.5 em font, to compare
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { finalizeEvent, generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL_ = process.argv[2] ?? 'http://localhost:5400/'
const OUT = process.argv[3] ?? 'shots'
mkdirSync(OUT, { recursive: true })
const NARROW = process.env.FONT === 'narrow'
const only = process.env.ONLY?.split(',')
const SIZES = process.env.SIZE?.split(',') ?? ['360x740', '390x844', '844x390', '1440x900']

const { FONTCONFIG_FILE: _drop, ...env } = process.env
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  env: NARROW ? env : { ...env, FONTCONFIG_FILE: fileURLToPath(new URL('../.github/suite/fonts.conf', import.meta.url)) },
})

/** Runs in the page: what does not fit, of the words on top of the screen now. */
function audit() {
  const W = innerWidth, H = innerHeight
  const all = document.createElement('style')
  all.textContent = '*{pointer-events:auto!important}'
  document.head.append(all)
  const out = []
  const label = (e) => { const c = e.closest('[class]'); return c ? '.' + String(c.getAttribute('class')).trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase() }
  const words = []
  const hidden = (e) => { for (let a = e; a; a = a.parentElement) { const s = getComputedStyle(a); if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.08) return true } return false }
  const onTop = (x, y, e) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t) || t.contains(e)) }
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const n = walk.currentNode, e = n.parentElement
    const text = (n.data ?? '').trim()
    if (!text || !e || /^(STYLE|SCRIPT|NOSCRIPT|OPTION)$/.test(e.tagName)) continue
    const range = document.createRange(); range.selectNodeContents(n)
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1)
    if (!rects.length || hidden(e)) continue
    // Its lines, as the pieces of each row put together.
    const lines = []
    for (const r of rects) { const l = lines.find((q) => Math.abs(q.top - r.top) < 3); if (l) { l.left = Math.min(l.left, r.left); l.right = Math.max(l.right, r.right) } else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }) }
    const said = text.replace(/\s+/g, ' ').slice(0, 60)
    let seen = false
    for (const l of lines) {
      // What the boxes round it leave of it.
      let c = { ...l }, scrolled = false, cut = ''
      for (let a = e; a && a !== document.documentElement; a = a.parentElement) {
        const s = getComputedStyle(a)
        if (s.display === 'inline' || s.display === 'contents') continue
        const b = a.getBoundingClientRect()
        const sx = /auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1, sy = /auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1
        if (s.overflowX !== 'visible') {
          if (!cut && !sx && (l.right > b.right + 1 || l.left < b.left - 1)) cut = `${Math.round(Math.max(l.right - b.right, b.left - l.left))}px sideways by ${label(a)}${s.textOverflow === 'ellipsis' ? ' ...' : ''}`
          if (sx) scrolled = true
          c.left = Math.max(c.left, b.left); c.right = Math.min(c.right, b.right)
        }
        if (s.overflowY !== 'visible') {
          if (!cut && !sy && (l.bottom > b.bottom + 3 || l.top < b.top - 3)) cut = `${Math.round(Math.max(l.bottom - b.bottom, b.top - l.top))}px down by ${label(a)}`
          if (sy) scrolled = true
          c.top = Math.max(c.top, b.top); c.bottom = Math.min(c.bottom, b.bottom)
        }
        if (s.position === 'fixed') break
      }
      const vis = c.right - c.left > 2 && c.bottom - c.top > 4
      const mx = Math.min(W - 1, Math.max(0, (Math.max(c.left, 0) + Math.min(c.right, W)) / 2)), my = Math.min(H - 1, Math.max(0, (c.top + c.bottom) / 2))
      if (!vis || c.top > H || c.bottom < 0 || c.left > W || c.right < 0 || !onTop(mx, my, e)) continue
      seen = true
      if (cut) out.push(`cut  "${said}" ${cut} (${label(e)})`)
      if (!scrolled && (l.left < -1 || l.right > W + 1 || l.top < -1 || l.bottom > H + 1)) out.push(`off  "${said}" ${label(e)} at ${[l.left, l.top, l.right, l.bottom].map(Math.round)}`)
      words.push({ e, said, ...c })
    }
    if (seen && lines.length > 1) { const b = e.closest('button, [role="tab"], .chip'); if (b && b.textContent.trim().length < 40) out.push(`wrap "${said}" on ${lines.length} lines (${label(e)})`) }
  }
  const hit = (a, b, by) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
    const a = words[i], b = words[j]
    if (a.e === b.e || !hit(a, b, 3)) continue
    out.push(`over "${a.said}" (${label(a.e)}) and "${b.said}" (${label(b.e)})`)
  }
  const btns = [...document.querySelectorAll('button, input, select, textarea')].filter((b) => !hidden(b)).map((b) => { const r = b.getBoundingClientRect(); return { b, left: r.left, right: r.right, top: r.top, bottom: r.bottom } })
    .filter((r) => r.right - r.left > 4 && r.bottom - r.top > 4 && r.right - r.left < W * 0.95 && r.left < W && r.top < H && r.right > 0 && r.bottom > 0 && onTop((r.left + r.right) / 2, (r.top + r.bottom) / 2, r.b))
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
    const a = btns[i], b = btns[j]
    if (a.b.contains(b.b) || b.b.contains(a.b) || !hit(a, b, 4)) continue
    const say = (x) => `${label(x.b)} "${(x.b.textContent || x.b.getAttribute('aria-label') || '').trim().slice(0, 20)}"`
    out.push(`over button ${say(a)} and ${say(b)}`)
  }
  for (const e of document.querySelectorAll('body *')) {
    const s = getComputedStyle(e)
    if (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && !hidden(e)) { const r = e.getBoundingClientRect(); if (r.top < H && r.bottom > 0 && onTop((r.left + r.right) / 2, Math.min(H - 1, (r.top + r.bottom) / 2), e)) out.push(`side ${label(e)} scrolls ${e.scrollWidth - e.clientWidth}px`) }
  }
  if (document.documentElement.scrollWidth > W + 1) out.push(`side the page scrolls ${document.documentElement.scrollWidth - W}px`)
  all.remove()
  return [...new Set(out)]
}

const report = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function session(size, mint, warming = false) {
  const [w, h] = size.split('x').map(Number)
  const touch = w < 1000
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)))
  const sk = generateSecretKey(), other = generateSecretKey()
  await page.exposeFunction('__sign', (tpl, mine) => finalizeEvent(tpl, mine ? sk : other))
  const ns = nip19.nsecEncode(sk), pk = getPublicKey(sk)
  if (process.env.FLAT) await ctx.addInitScript(() => { for (const c of [WebGLRenderingContext, WebGL2RenderingContext]) for (const f of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (c.prototype[f]) c.prototype[f] = () => {} })
  await ctx.addInitScript(([pk, ns, mint]) => {
    try {
      if (sessionStorage.getItem('sweep')) return
      sessionStorage.setItem('sweep', '1')
      localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:menu-open', 'closed')
      if (!mint) { localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) }
    } catch {}
  }, [pk, ns, mint])
  page.setDefaultTimeout(20_000)
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForSelector(mint ? '.tutorial-modal' : '.terrain-hotbar, .touchops__commit', { state: 'attached', timeout: 120_000 }).catch(() => console.log(`${size}: the app did not come up`))
  if (warming) return { ctx, page }
  if (process.env.FLAT) await page.addStyleTag({ content: '*, *::before, *::after { backdrop-filter: none !important }' })
  await sleep(6000)
  if (await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().live)) throw new Error('not LOCAL: stopping')

  const read = async (name) => {
    const bad = await page.evaluate(audit)
    await page.screenshot({ path: `${OUT}/${size}-${name}.png` })
    report.push({ size, name, bad })
    console.log(`\n== ${size} ${name}${bad.length ? '' : ': fits'}`)
    for (const b of bad.slice(0, 40)) console.log(`   ${b}`)
  }
  /** One picture, or the whole of what scrolls down in `scroll` (a selector), a screen at a time. */
  const state = async (name, setup, { wait = 1200, scroll = null, arg = null, after = null } = {}) => {
    if (only && !only.some((o) => name.includes(o))) return
    try {
      if (setup) await page.evaluate(setup, arg)
      await sleep(wait)
      if (scroll) {
        for (let i = 0; i < 16; i++) {
          await read(i ? `${name}-${i + 1}` : name)
          const more = await page.evaluate((sel) => {
            const s = [...document.querySelectorAll(sel)].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 8 && e.clientHeight > 40)
            if (!s) return false
            const was = s.scrollTop
            s.scrollTop += s.clientHeight * 0.85
            return s.scrollTop > was + 4
          }, scroll)
          if (!more) break
          await sleep(500)
        }
      } else await read(name)
    } catch (e) { console.log(`\n== ${size} ${name}: FAILED ${e.message.split('\n')[0]}`); report.push({ size, name, bad: [], failed: e.message.split('\n')[0] }) }
    if (after) await page.evaluate(after).catch(() => {})
    await sleep(300)
  }
  const shut = async () => {
    await page.evaluate(async () => {
      const m = await import('/src/hooks/useEscape.ts')
      ;(await import('/src/hud/stash.ts')).useStash.getState().close()
      ;(await import('/src/store/useShards.ts')).useShards.getState().selectSecret(null)
      ;(await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false)
      for (let i = 0; i < 6 && m.modalUp(); i++) { m.escapeTop(); await new Promise((r) => setTimeout(r, 120)) }
      ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
    }).catch(() => {})
    await sleep(500)
  }
  return { ctx, page, state, shut, errors, touch }
}

/** What a player has after a while: shards, items, blueprints, blocks, a chunk surveyed, talk in the room. */
async function seed(page) {
  return page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const me = cs.getState().identity.pubkey
    const now = Math.floor(Date.now() / 1000)
    const done = []
    const part = async (what, fn) => { try { await fn(); done.push(what) } catch (e) { done.push(`${what} FAILED ${e.message}`) } }
    await part('shards', async () => {
      const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
      const cube = (id, name, c) => ({ id, name, unit: 0, extent: 16, mode: 'solid', up: false, spin: 0, updatedAt: now, vertices: [[0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0], [0, 0, 4], [4, 0, 4], [4, 4, 4], [0, 4, 4]].map((p) => ({ p, c })), faces: [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [3, 2, 6], [3, 6, 7], [1, 5, 6], [1, 6, 2], [0, 3, 7], [0, 7, 4]] })
      ws.setState({ shards: [cube('s0', 'Lantern', [0.5, 1, 0.8]), cube('s1', 'Silver Key', [1, 0.8, 0.5]), cube('s2', 'Basilica Arch, west wing', [0.5, 0.9, 1]), cube('s3', 'Torch', [1, 0.6, 0.7]), cube('s4', 'Pillar', [0.8, 0.6, 1]), cube('s5', 'Skyway court gate', [1, 1, 1])] })
    })
    await part('items', async () => {
      const H = await import('/src/lib/hidden.ts'), C = await import('/src/lib/chests.ts'), I = await import('/src/lib/inventory.ts')
      const at = { x: 1n, y: 2n, z: 3n }
      const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 }
      const taken = async (type, name, i) => { const ev = await window.__sign(H.messageInnerTemplate(`${name} text`, at, 0, now - 3600 * i), false); return { rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type, name, event: ev, author: ev.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Abandoned Crate' }, at: now - 3600 * i, ...(type === 'message' ? { text: `${name} text` } : {}) } }
      const items = []
      for (const [i, [t, n]] of [['message', 'deliver to the skyway court'], ['shard', 'basilica-prop-candle-stand'], ['audio', 'Night Drive'], ['seed', 'Moss seed'], ['dna', 'Fern DNA'], ['chest', 'Little chest']].entries()) items.push(await taken(t, n, i + 1))
      for (const n of ['Silver Key', 'Gold Key of the west wing']) { const lock = C.forgeKey(n); items.push(I.heldFromForged(me, await window.__sign(H.keyInnerTemplate(lock, at, 0, now - 90000), true), lock, place, now - 90000)) }
      ;(await import('/src/store/useInventory.ts')).useInventory.setState({ owner: me, items: Object.fromEntries(items.map((it) => [it.id, it])) })
    })
    await part('blueprints', async () => {
      const B = (await import('/src/store/useBlueprints.ts')).useBlueprints
      const { compilerRecord, COMPILER_LOOKUP } = await import('/src/lib/blueprint/gameBlueprint.ts')
      const record = await compilerRecord({})
      const named = (id, title) => ({ ...record, id: id.repeat(64), pubkey: 'c'.repeat(64), tags: record.tags.map((t) => (t[0] === 'title' ? ['title', title] : t)) })
      const card = (id, title, source) => ({ rowKey: `${me}/${id.repeat(64)}`, owner: me, lookup: COMPILER_LOOKUP, record: named(id, title), source, at: now - 50 })
      B.setState({ owner: me, cards: [{ rowKey: `${me}/game:compiler`, owner: me, lookup: COMPILER_LOOKUP, record, source: 'game', at: now, prizeKind: 'tool' }, card('e', 'A Found Blueprint of the Skyway', 'found'), card('d', 'Low Gate', 'made')] })
    })
    await part('chat', async () => {
      const { useChat } = await import('/src/store/useChat.ts')
      const { regionAt } = await import('/src/store/useChat.ts')
      const line = (i, from, text, mine) => ({ id: String(i).repeat(64).slice(0, 64), from, text, at: now - 4000 + i * 600, region: regionAt ? String(regionAt) : 'r', height: 12, mine, plane: cs.getState().plane })
      useChat.setState({ lines: [line(1, 'a'.repeat(64), 'Anyone surveyed the ridge past the black sun yet?', false), line(2, me, 'Two Glowcore under the arch, take one.', true), line(3, 'b'.repeat(64), 'https://www.onosendai.tech/C/529d6e3 is where the gate goes up tonight, bring Cinderrock', false)] })
    })
    return done
  })
}

/**
 * Every module the states ask for, loaded once in a page thrown away: the first time a cold dev server meets a new
 * package it reloads every page open, and what was on screen is gone.
 */
async function warm() {
  const S = await session(SIZES[0], false, true)
  const wanted = [...new Set([...readFileSync(fileURLToPath(import.meta.url), 'utf8').matchAll(/import\('(\/src\/[^']+)'\)/g)].map((m) => m[1]))]
  for (let i = 0; i < 3; i++) {
    await S.page.evaluate(async (list) => { for (const m of list) await import(/* @vite-ignore */ m).catch(() => {}) }, wanted).catch(() => {})
    await sleep(6000)
  }
  await S.ctx.close()
}

const goMain = async () => (await import('/src/store/padMode.ts')).enterTerrainMode()
const goHop = async () => { const p = await import('/src/store/padMode.ts'); const c = (await import('/src/store/useCyberspace.ts')).useCyberspace; if (p.currentPadMode() === 'terrain') p.leaveTerrain(); c.getState().cancel?.() }
const tab = async ([t, chip]) => { (await import('/src/terrain/openBag.ts')).openBagOn(t, { ...(t === 'items' && chip ? { chip } : {}), ...(t === 'shards' && chip ? { source: chip } : {}) }) }

await warm()
for (const size of SIZES) {
  // Someone who has played for a while.
  if (!only || only.some((o) => !o.startsWith('tutorial'))) {
    const S = await session(size, false)
    const { page, state, shut } = S
    await state('go-toast', null)
    await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
    await page.evaluate(async () => { const t = await import('/src/store/useTutorial.ts'); if (t.tutorialRunFor()) t.useTutorial.setState({ active: false }) }).catch(() => {})
    await state('go', null)
    await page.keyboard.press('d'); await page.keyboard.press('w'); await page.keyboard.press('q')
    await state('go-cursor', null)
    await state('view', async () => { const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); c.cancel?.(); c.viewHere() })
    await page.keyboard.press('d')
    await state('view-moved', null)
    // The tutorial's box over VIEW: with the cursor moved (HOP HERE), then with NUDGE's pad open.
    const box = async (on) => { const t = (await import('/src/store/useTutorial.ts')).useTutorial; t.setState({ active: on, index: t.getState().script.steps.findIndex((s) => s.id === 'survey'), minimized: false, explaining: on, done: false }) }
    for (const pad of ['', '-nudge']) await state(`view-tutorial${pad}`, box, { arg: true, after: pad ? null : async () => { document.querySelector('.nudgebtn:not(.is-on)')?.click() } })
    await page.evaluate(box, false).catch(() => {})
    await state('scan', async () => { (await import('/src/store/useScan.ts')).useScan.getState().enter?.() }, { wait: 2500, after: async () => { (await import('/src/store/useScan.ts')).useScan.getState().exit?.() } })
    await page.evaluate(goHop).catch(() => {}); await sleep(600)
    console.log(size, 'seeded:', (await seed(page)).join(', '))
    await state('chat', async () => { (await import('/src/store/useChat.ts')).useChat.getState().setOpen(true) }, { after: async () => { (await import('/src/store/useChat.ts')).useChat.getState().setOpen(false) } })

    // MAIN, its chunk surveyed with rare blocks in it, a hotbar with a shard in hand.
    await page.evaluate(goMain).catch(() => {}); await sleep(5000)
    console.log(size, 'chunk:', JSON.stringify(await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      const s = t.terrainSession; if (!s) return 'no field'
      const [hx, hy, hz] = t.offsetOf(s, t.headNow())
      const here = s.world.slotAtCs(hx, hy, hz); if (!here) return 'no chunk'
      const b = new Uint8Array(32768)
      for (let i = 0; i < 32768; i++) if (32 * here.off[1] + (i >> 10) < hy - 1) b[i] = i % 97 === 0 ? 42 : i % 41 === 0 ? 40 : i % 7 === 0 ? 5 : 1
      s.world.setBlocks(here.key, b.slice(), b)
      here.ground = { family: 'volcanic', maxK: 14, meanK: 11.2, top: 7 }; here.revision = 2
      s.surveyedKeys.add(here.key); s.revisions.set(here.key, { revision: 2, surveyed: Math.floor(Date.now() / 1000) - 3600 }); s.version++
      window.__chunk = here.key
      const inv = t.useTerrain.getState().inventory
      t.useTerrain.setState({ inventory: { ...inv, counts: { 1: 1234, 2: 300, 5: 4096, 9: 7, 40: 12, 42: 2 }, hotbar: [1, 2, 5, 0, 0, 0, 0, 0, 0], held: [null, null, null, { kind: 'shard', id: 's0', name: 'Lantern' }, null, null, null, null, null], slot: 0 } })
      return here.key
    }).catch((e) => e.message)))
    await state('main', null, { wait: 2500 })
    // The tutorial's blocks steps over MAIN and its cross, each with EXPLAIN open too.
    for (const id of ['survey', 'mine', 'place-blocks']) for (const explaining of [false, true]) await state(`main-tutorial-${id}${explaining ? '-explain' : ''}`, async ([id, explaining]) => { const t = (await import('/src/store/useTutorial.ts')).useTutorial; t.setState({ active: true, index: t.getState().script.steps.findIndex((s) => s.id === id), minimized: false, explaining, done: false }) }, { arg: [id, explaining], wait: 900 })
    await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.setState({ active: false, explaining: false }) }).catch(() => {})
    await state('main-says', async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().say('No relay answered, so only blueprints on this device were checked. No blueprint matches. The blocks are spent.') }, { wait: 500 })
    await state('main-smash', async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().say(null); (await import('/src/terrain/smashHold.ts')).startSmashHold([0, 0, 0], 600000, false, () => {}) }, { wait: 500, after: async () => { (await import('/src/terrain/smashHold.ts')).cancelSmashHold() } })
    await state('main-shard', async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSlot?.(3) })
    for (const [t, chip] of [['resources'], ['blueprints'], ['shards', 'mine'], ['shards', 'feed'], ['items', 'keys'], ['items', 'loot'], ['codex'], ['badges'], ['make'], ['crew'], ['advanced']]) {
      await state(`bag-${t}${chip ? `-${chip}` : ''}`, tab, { arg: [t, chip], scroll: '.terrain-sheet__body, .terrain-sheet__body *' })
      // A row or tile picked: the line over the list with its name and buttons.
      if (['blueprints', 'shards', 'items'].includes(t) && chip !== 'feed') await state(`bag-${t}${chip ? `-${chip}` : ''}-picked`, async () => { const b = document.querySelector('.terrain-sheet__body'); for (const e of [b, ...b.querySelectorAll('*')]) e.scrollTop = 0; (b.querySelector('.bagshard button, button.bagshard, li[data-actions-row] button, li[data-actions-row]'))?.click() })
      if (t === 'codex') {
        const n = await page.evaluate(() => document.querySelectorAll('.codex [role="tab"], .codex__tab, .codex__chip').length)
        for (let i = 1; i < n; i++) await state(`bag-codex-tab${i}`, (i) => { document.querySelectorAll('.codex [role="tab"], .codex__tab, .codex__chip')[i]?.click() }, { arg: i, scroll: '.terrain-sheet__body, .terrain-sheet__body *' })
      }
    }
    await shut()
    await state('survey-card', async () => { (await import('/src/terrain/surveyCard.ts')).openSurveyCard(window.__chunk) }, { scroll: '.survey-card *, .survey-card' })
    await shut()
    await page.evaluate(goHop).catch((e) => console.log(size, 'GO:', e.message.split('\n')[0])); await sleep(1000)

    for (const [name, how] of [['message', 'openMessage'], ['cashu', 'openCashu'], ['key', 'openKey'], ['audio', 'openAudio'], ['seed', 'openSeed'], ['bags', 'openBags']]) {
      await state(`make-${name}`, async (how) => { (await import('/src/hud/stash.ts')).useStash.getState()[how]() }, { arg: how, scroll: '.modal__card, .modal__card *' })
      await shut()
    }
    // Placed on this device only (LOCAL), then opened as a tap in the world opens it; the placing cards on the way.
    const placing = {
      message: async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployMessage('Meet me at the black sun. Bring the Silver Key and two Glowcore.') },
      shard: async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployShard('s2') },
      key: async () => { const { forgeKey } = await import('/src/lib/chests.ts'); (await import('/src/store/useShards.ts')).useShards.getState().startDeployKey(forgeKey('Gold Key of the west wing')) },
      chest: async () => { (await import('/src/store/useShards.ts')).useShards.getState().startPlaceChest({ name: 'Cache under the third arch', lock: null, requires: '', contents: [] }) },
      door: async () => { (await import('/src/store/useShards.ts')).useShards.getState().startPlaceDoor() },
    }
    for (const [name, how] of Object.entries(placing)) {
      await state(`place-${name}`, async (src) => { await (0, eval)(`(${src})`)() }, { arg: how.toString(), wait: 2000 })
      const n = await page.evaluate(() => document.querySelectorAll('.dcards__tile[data-card]').length)
      if (name === 'message' || name === 'door') for (let i = 0; i < n; i++) await state(`place-${name}-card${i}`, (i) => { document.querySelectorAll('.dcards__tile[data-card]')[i]?.click() }, { arg: i, wait: 700 })
      if (name === 'message' || name === 'shard' || name === 'key') {
        await page.locator('.deploybar__deploy').first().click({ timeout: 3000 }).catch(() => {})
        await sleep(6000)
        await state(`card-${name}`, async () => { const s = (await import('/src/store/useShards.ts')).useShards.getState(); s.cancelDeploy?.(false); const it = s.worldItems().filter((i) => !i.ghost).pop(); if (!it) throw new Error('nothing placed'); s.selectSecret(it.key) }, { wait: 2000, scroll: '.modal__card, .modal__card *' })
        await shut()
      }
      if (name === 'chest' || name === 'door') {
        await state(`card-${name}-seal`, async () => { (await import('/src/store/useShards.ts')).useShards.getState().placeChest() }, { wait: 1500, scroll: '.modal__card, .modal__card *' })
        const sealed = await page.evaluate(async (door) => {
          const sh = (await import('/src/store/useShards.ts')).useShards
          const { forgeKey } = await import('/src/lib/chests.ts')
          const lock = forgeKey('Silver key')
          await sh.getState().sealPlacedChest({ name: door ? 'Vault of the west wing' : 'Cache under the third arch', lock: { pubkey: lock.itemPubkey, label: 'Silver key' }, requires: 'the Silver key', contents: [] })
          sh.getState().cancelDeploy?.(false); sh.setState({ deployInto: null })
          return true
        }, name === 'door').catch((e) => e.message.split('\n')[0])
        if (sealed !== true) console.log(size, name, 'not sealed:', sealed)
        await shut()
        await state(`card-${name}`, async () => { const s = (await import('/src/store/useShards.ts')).useShards.getState(); const it = s.worldItems().filter((i) => !i.ghost).pop(); if (!it) throw new Error('nothing placed'); s.selectSecret(it.key) }, { wait: 2000, scroll: '.modal__card, .modal__card *' })
        await shut()
      }
      await page.evaluate(async () => { const s = (await import('/src/store/useShards.ts')).useShards; s.setState({ deployAsk: null, deployStatus: 'idle' }); s.getState().cancelDeploy?.(false); const b = (await import('/src/store/useBuilder.ts')).useBuilder.getState(); if (b.active) b.exit() }).catch(() => {})
      await sleep(500)
    }
    await page.evaluate(goHop).catch(() => {}); await sleep(600)

    await state('menu', async () => {
      const l = (await import('/src/store/usePanelLayout.ts')).usePanelLayout
      for (const [k, v] of Object.entries(l.getState().collapsed)) if (v) l.getState().toggle(k)
      for (const id of (await import('/src/store/usePanelLayout.ts')).PANEL_IDS) if (l.getState().collapsed[id]) l.getState().toggle(id)
      ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(true)
    }, { wait: 2500, scroll: 'body *' })
    // On a wide screen the menu is two columns, each with its own scroll.
    if (!S.touch) await state('menu-right', () => { const c = [...document.querySelectorAll('body *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 8 && e.clientHeight > 40); if (c[0]) c[0].style.overflowY = 'hidden' }, { scroll: 'body *' })
    await state('menu-item-card', () => { [...document.querySelectorAll('.items__tile, .itemsgrid button, .items-grid button')][0]?.click() })
    await shut()
    for (const [name, how] of [
      ['login', async () => { (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(true); await new Promise((r) => setTimeout(r, 900)); document.querySelector('.identity__change')?.click() }],
      ['notifications', async () => { (await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(true); await new Promise((r) => setTimeout(r, 900)); document.querySelector('.identity__notif')?.click() }],
      ['person', async () => { (await import('/src/store/usePersonCard.ts')).usePersonCard.getState().open('a'.repeat(64)) }],
    ]) { await state(`window-${name}`, how, { wait: 1800, scroll: '.modal__card, .modal__card *' }); await shut() }

    await state('blueprint-list', async () => { (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.getState().openTool() }, { wait: 2500, scroll: '.bpt, .bpt *' })
    await state('blueprint-compose', async () => { const T = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool; T.getState().createNew(); T.getState().set({ composing: true, step: 0 }); for (const [x, y, z, id] of [[6, 0, 6, 1], [7, 0, 6, 40], [7, 1, 6, 42]]) { T.getState().set({ layer: y, brush: id }); T.getState().paint(x, z) } }, { scroll: '.bpt, .bpt *' })
    await state('blueprint-prize', async () => { (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.getState().takeCage({ lo: { x: 1000n, y: 1000n, z: 1000n }, plane: 0 }) }, { scroll: '.bpt, .bpt *' })
    await state('blueprint-settings', async () => { const T = (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool; const s = (await import('/src/store/useWorkshop.ts')).useWorkshop.getState().shards[0]; T.getState().set({ prize: { name: s.name, shard: s, from: 'workshop' } }); T.getState().setStep(2) }, { scroll: '.bpt, .bpt *' })
    await state('blueprint-seal', async () => { (await import('/src/store/useBlueprintTool.ts')).useBlueprintTool.getState().setStep(3) }, { scroll: '.bpt, .bpt *' })
    if (S.errors.length) console.log(`${size} page errors:`, [...new Set(S.errors)].slice(0, 8).join(' | '))
    await S.ctx.close()
  }

  // A first arrival: the welcome, then each step's box over the HUD it teaches.
  if (!only || only.some((o) => o.startsWith('tutorial'))) {
    const T = await session(size, true)
    await T.state('tutorial-welcome', null, { scroll: '.tutorial-modal *' })
    const n = await T.page.evaluate(async () => (await import('/src/store/useTutorial.ts')).useTutorial.getState().script?.steps.length ?? 0).catch(() => 0)
    console.log(size, 'tutorial steps:', n)
    for (let i = 0; i < n; i++) await T.state(`tutorial-${String(i).padStart(2, '0')}`, async (i) => { (await import('/src/store/useTutorial.ts')).useTutorial.setState({ index: i, minimized: false, explaining: false, done: false }) }, { arg: i, wait: 900 })
    if (T.errors.length) console.log(`${size} page errors:`, [...new Set(T.errors)].slice(0, 8).join(' | '))
    await T.ctx.close()
  }
}
await browser.close()
writeFileSync(`${OUT}/report-${SIZES.join('_')}${NARROW ? '-narrow' : ''}.json`, JSON.stringify(report, null, 1))
console.log(`\n${report.length} pictures, ${report.filter((r) => r.bad.length).length} with something to look at, ${report.filter((r) => r.failed).length} not reached`)
