/**
 * target-places-shots.mjs: the HUD target on a saved place (owner, 2026-12-24), in pictures at 412x915, 915x412 and
 * 1440x900: SAVED's PLACES with the TARGET button, the marker on screen and off it with the distance in chunks beside
 * it, a chunk's marker with the same, and each ship's display with the target above, level and below the
 * nose, and the target's name standing on the other side of its circle where EARTH's would be in its way. In LOCAL
 * with a throwaway key; every socket is answered here. A ship not on the bar is left out and said so.
 *
 * Usage: start the dev server, then node scripts/target-places-shots.mjs [http://localhost:5311/] [out dir]
 * ONLY=412x915 for one size; PART=list,overlay,clash,here,sailfin for some of it; 360x740 only when ONLY asks. The Skiff only when PART asks for it.
 * PART=lever: seated on a phone (360x800 when ONLY asks), the marker at the left edge, ahead and behind you: clear of the throttle and the refuel plate.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/target-places-shots'
mkdirSync(OUT, { recursive: true })
const PARTS = (process.env.PART ?? 'list,overlay,clash,here,sailfin').split(',')
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '915x412', viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  { name: '360x740', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, asked: true },
  { name: '360x800', viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, asked: true },
].filter((s) => (process.env.ONLY ? process.env.ONLY.split(',').includes(s.name) : !s.asked)).map(({ asked, ...s }) => s)
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

for (const screen of SCREENS) {
  const { name, ...opts } = screen
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 600)}`) } })
  // A key that starts in dataspace with EARTH ahead and to the right, where its marker is on screen for the target's
  // name to meet: asked of the app's own code on a first page, then the app is opened with it.
  let sk = generateSecretKey(), pk = getPublicKey(sk)
  if (PARTS.includes('clash')) {
    const keys = Array.from({ length: 64 }, () => { const k = generateSecretKey(); return { k, pk: getPublicKey(k) } })
    const ask = await ctx.newPage()
    await ask.goto(URL); await ask.waitForTimeout(6000)
    let pick = -1
    for (let i = 0; i < 12 && pick < 0; i++) {
      pick = await ask.evaluate(async (pks) => {
        const { spawnPlace } = await import('/src/store/useDemo.ts')
        const mid = 1n << 84n
        return pks.findIndex((p) => { const c = spawnPlace(p); return c.plane === 0 && c.x < mid && c.z < mid && c.y < mid })
      }, keys.map((x) => x.pk)).catch(() => -1)
      if (pick < 0) await ask.waitForTimeout(4000)
    }
    await ask.close()
    if (pick >= 0) { sk = keys[pick].k; pk = keys[pick].pk } else console.log(`[${name}] no key with EARTH ahead found; any key`)
  }
  const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 12; i++) { const ok = await page.evaluate(() => import('/src/store/useTutorial.ts').then(() => true, () => false)).catch(() => false); if (ok) break; await page.waitForTimeout(5000) }
  await page.waitForTimeout(2000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const shot = async (id, folder = OUT) => { mkdirSync(folder, { recursive: true }); await page.screenshot({ path: `${folder}/${id}-${name}.png`, timeout: 90000 }) }

  // A saved place `d` gibsons off along each axis in turn, set as the target: what the projector says of it gives the
  // camera's frame, so a place can then be put at a chosen turn and height from the nose.
  const place = (off, nickname) => page.evaluate(async ([off, nickname]) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    // From where the view is anchored, which is what the projector measures from (in a ship, not where you stood).
    const at = cs.anchor
    const p = { x: at.x + BigInt(off[0]), y: at.y + BigInt(off[1]), z: at.z + BigInt(off[2]) }
    const input = `${p.x}, ${p.y}, ${p.z}`
    const st = (await import('/src/store/useStarred.ts')).useStarred
    const sc = await import('/src/store/starredChunks.ts')
    const { placeKey } = await import('/src/lib/starred.ts')
    const old = st.getState().places.find((q) => q.nickname === nickname)
    if (old) st.getState().remove(old)
    st.getState().add({ position: p, plane: cs.headPlane, label: input, input }, 0)
    const made = st.getState().places.find((q) => q.input === input)
    if (made && nickname) st.getState().rename(made, nickname)
    sc.setPlaceTarget(placeKey({ plane: cs.headPlane, input }), true)
    return input
  }, [off, nickname])
  const seen = () => page.evaluate(async () => {
    const t = (await import('/src/lib/targets.ts')).targetScreens['starred-place']
    return t ? { vx: t.vx, vy: t.vy, vz: t.vz, on: t.onScreen, d: String(t.distance) } : null
  })
  const frameOnce = async () => {
    const M = []
    // What stands in the projector's table now is an older reading (the last probe's, at the same distance).
    const old = await seen()
    let was = old ? `${old.vx},${old.vy},${old.vz}` : ''
    for (const axis of [[4096, 0, 0], [0, 4096, 0], [0, 0, 4096]]) {
      await place(axis, 'PROBE')
      // Until the projector has written this very place: the right distance, and not the reading before it.
      let s = null
      for (let i = 0; i < 12; i++) { await page.waitForTimeout(350); s = await seen(); const now = s ? `${s.vx},${s.vy},${s.vz}` : ''; if (s && s.d === '4096' && now !== was) { was = now; break } }
      if (!s) return null
      M.push([s.vx, s.vy, s.vz])
    }
    return M
  }
  // Read until two readings agree: the view may still be settling (into GO, into a seat).
  const frame = async () => {
    let last = await frameOnce()
    for (let i = 0; i < 4 && last; i++) {
      const next = await frameOnce()
      if (!next) return null
      const same = next.every((c, j) => c.every((v, k) => Math.abs(v - last[j][k]) < 0.01))
      last = next
      if (same) return last
    }
    return last
  }
  // A place `turn` degrees right of the nose and `above` degrees over it, `far` gibsons off.
  const aim = async (M, turn, above, far, nickname) => {
    const t = (turn * Math.PI) / 180, a = (above * Math.PI) / 180
    const cam = [Math.sin(t) * Math.cos(a), Math.sin(a), -Math.cos(t) * Math.cos(a)]
    const off = M.map((col) => Math.round((col[0] * cam[0] + col[1] * cam[1] + col[2] * cam[2]) * far))
    // Until the projector's record of it stands still at the new place (a slow machine draws few frames).
    const key = (r) => (r ? `${r.vx.toFixed(4)},${r.vy.toFixed(4)},${r.vz.toFixed(4)},${r.d}` : '')
    const before = key(await seen())
    await place(off, nickname); await page.waitForTimeout(900)
    let last = await seen()
    for (let i = 0; i < 16; i++) {
      await page.waitForTimeout(400)
      const next = await seen()
      const still = key(next) === key(last)
      last = next
      if (still && key(next) !== before) break
    }
    return last
  }
  const label = () => page.evaluate(() => { const m = document.querySelector('.target[data-target="starred-place"], .target[data-target="starred-chunk"]'); return m ? { id: m.getAttribute('data-target'), mode: m.getAttribute('data-mode'), name: m.querySelector('.target__label')?.textContent, dist: m.querySelector('.target__dist')?.textContent, box: (() => { const r = m.querySelector('.target__body').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)] })() } : null })

  let M = await frame()
  check(name, 'on foot, the projector marks the saved place', !!M, JSON.stringify(M?.map((c) => c.map((v) => Math.round(v * 100) / 100))))
  if (M && PARTS.includes('overlay')) {
    await aim(M, 10, 6, 7904, 'THE WELL')
    let l = await label()
    await shot('2-overlay-on')
    check(name, 'on screen: the place\'s name and the distance with chunks', !!l && l.mode === 'on' && l.name === 'THE WELL' && /^[\d.]+ \S+ - [\d,]+ chunks?$/.test(l.dist ?? ''), JSON.stringify(l))
    await aim(M, 115, 0, 38528, 'THE WELL')
    l = await label()
    await shot('3-overlay-off')
    check(name, 'off screen: the same marker at the edge, inside the window', !!l && l.mode !== 'on' && l.box[0] >= 0 && l.box[1] <= screen.viewport.width && /- [\d,]+ chunks$/.test(l.dist ?? ''), JSON.stringify(l))
    await aim(M, -110, 0, 4194304, 'THE WELL')
    l = await label()
    await shot('3b-overlay-off-left-longest')
    check(name, 'off screen at the left, the longest count: inside the window', !!l && l.box[0] >= 0 && l.box[1] <= screen.viewport.width, JSON.stringify(l))
    // A saved chunk taken as the target: the place's marker goes, the chunk's stands with the same two units.
    const both = await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const { chunkOf, chunkKey } = await import('/src/lib/terrain/coords.ts')
      const sc = await import('/src/store/starredChunks.ts')
      const c = chunkOf(cs.position.x + 3200n, cs.position.y, cs.position.z - 3200n, cs.headPlane)
      const key = chunkKey(c)
      sc.starChunk(key, undefined)
      sc.setHudTarget(key, true)
      await new Promise((r) => setTimeout(r, 900))
      const s = sc.useStarredChunks.getState()
      return { saved: s.keys.has(key), chunk: s.guide?.hud ? s.guide.key : null, place: s.place, marks: [...document.querySelectorAll('.target[data-target^="starred-"]')].map((m) => m.getAttribute('data-target')) }
    })
    l = await label()
    await shot('4-overlay-chunk')
    check(name, 'a chunk taken as the target: one marker, the chunk\'s, with chunks beside the distance', both.saved && both.place === null && both.marks.join() === 'starred-chunk' && /- [\d,]+ chunks$/.test(l?.dist ?? ''), JSON.stringify({ both, l }))
  }
  if (M && PARTS.includes('clash')) {
    // The target's circle put just left of EARTH's name: its own name would lie on EARTH's, so it stands left of the circle.
    const mark = (id) => page.evaluate((id) => { const m = document.querySelector(`.target[data-target="${id}"]`); if (!m) return null; const b = m.querySelector('.target__body').getBoundingClientRect(), t = new DOMMatrix(getComputedStyle(m).transform); return { x: t.m41, y: t.m42, mode: m.dataset.mode, flip: m.dataset.flip, body: [b.left, b.top, b.right, b.bottom].map(Math.round) } }, id)
    const plane = await page.evaluate(async () => (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().headPlane)
    const earth = await mark('earth')
    if (!earth) console.log(`[${name}] clash: no EARTH marker here (plane ${plane}), left out`)
    else if (earth.body[0] < 240) console.log(`[${name}] clash: EARTH's name stands at the left side here ${JSON.stringify(earth)}, left out`)
    else {
      const want = { x: earth.body[0] - 78, y: (earth.body[1] + earth.body[3]) / 2 }
      // The place put where that pixel looks: through the projector's own lens.
      const lens = await page.evaluate(async () => { const t = await import('/src/lib/targets.ts'); return { x: t.viewLens.x, y: t.viewLens.y, ax: t.viewAxis.x, ay: t.viewAxis.y } })
      const nx = (2 * want.x) / screen.viewport.width - 1, ny = 1 - (2 * want.y) / screen.viewport.height
      const dir = [nx / lens.x, ny / lens.y, -1], len = Math.hypot(...dir)
      const off = M.map((col) => Math.round(((col[0] * dir[0] + col[1] * dir[1] + col[2] * dir[2]) / len) * 7904))
      await place(off, 'THE WELL'); await page.waitForTimeout(1500)
      const me = await mark('starred-place'), e2 = await mark('earth')
      await shot('2c-overlay-beside-earth')
      const apart = me && e2 ? (me.body[2] <= e2.body[0] || e2.body[2] <= me.body[0] || me.body[3] <= e2.body[1] || e2.body[3] <= me.body[1]) : false
      check(name, 'beside EARTH: the target\'s name stands left of its circle, clear of EARTH\'s and inside the window', !!me && me.mode === 'on' && me.flip === 'yes' && apart && me.body[0] >= 0, JSON.stringify({ me, earth: e2, want }))
      // Well clear of everything again, it goes back to the right.
      await aim(M, -12, -6, 7904, 'THE WELL'); await page.waitForTimeout(600)
      const back = await mark('starred-place')
      check(name, 'well clear again: the name is back on the right', !!back && back.flip === 'no', JSON.stringify(back))
    }
  }
  if (M && PARTS.includes('list')) {
    await aim(M, 10, 6, 7904, 'THE WELL')
    await page.evaluate(async () => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const st = (await import('/src/store/useStarred.ts')).useStarred
      const probe = st.getState().places.find((q) => q.nickname === 'PROBE'); if (probe) st.getState().remove(probe)
      st.setState({ removed: null })
      const p = { x: cs.position.x + 900n, y: cs.position.y, z: cs.position.z + 2600n }
      st.getState().add({ position: p, plane: cs.headPlane, label: `${p.x}, ${p.y}, ${p.z}`, input: `${p.x}, ${p.y}, ${p.z}` }, 0)
      ;(await import('/src/terrain/savedChunksUi.ts')).openSaved('places')
    })
    await page.waitForTimeout(1500)
    const rows = await page.evaluate(() => [...document.querySelectorAll('.saved-item')].map((li) => ({ acts: [...li.querySelectorAll('.saved-acts > button')].map((b) => `${b.textContent}${b.classList.contains('is-on') ? '*' : ''}`), lit: !!li.querySelector('.saved-row.is-guided') })))
    await shot('1-places-list')
    check(name, 'PLACES: TARGET, GLYPH, VIEW on each row, TARGET first, lit on the one targeted', rows.length >= 2 && rows.every((r) => r.acts.length === 3 && r.acts[0].startsWith('TARGET')) && rows.filter((r) => r.acts[0] === 'TARGET*' && r.lit).length === 1, JSON.stringify(rows))
    // Pressed on the other row, the target moves; pressed again there, it is off.
    const other = page.locator('.saved-item:has(.saved-acts > button:not(.is-on):first-child) .saved-acts > button').first()
    await other.click(); await page.waitForTimeout(500)
    const moved = await page.evaluate(() => [...document.querySelectorAll('.saved-item')].map((li) => li.querySelector('.saved-acts > button')?.classList.contains('is-on')))
    await page.locator('.saved-acts > button.is-on').first().click(); await page.waitForTimeout(500)
    const off = await page.evaluate(async () => ({ lit: document.querySelectorAll('.saved-acts > button.is-on').length, place: (await import('/src/store/starredChunks.ts')).useStarredChunks.getState().place }))
    check(name, 'pressed on another row the target moves there; pressed again it is off', moved.filter(Boolean).length === 1 && off.lit === 0 && off.place === null, JSON.stringify({ moved, off }))
    await page.evaluate(async () => (await import('/src/terrain/savedChunksUi.ts')).closeSavedChunks())
    await page.waitForTimeout(500)
  }

  // Standing on the targeted place: no marker, the target still on; a few gibsons off, the marker is back.
  const marked = () => page.evaluate(async () => ({ marker: !!document.querySelector('.target[data-target="starred-place"]'), target: (await import('/src/store/starredChunks.ts')).useStarredChunks.getState().place }))
  if (M && PARTS.includes('here')) {
    await place([0, 0, 0], 'THE WELL'); await page.waitForTimeout(1200)
    let m = await marked()
    check(name, 'standing on the targeted place: no marker, and it is still the target', !m.marker && !!m.target, JSON.stringify(m))
    await shot('7-standing-on-it')
    await place([2, -3, 1], 'THE WELL'); await page.waitForTimeout(1200)
    m = await marked(); check(name, 'three gibsons off: still none', !m.marker && !!m.target, JSON.stringify(m))
    await place([0, 0, 0], 'THE WELL'); await page.waitForTimeout(600)
    await aim(M, 8, 4, 40, 'THE WELL'); await page.waitForTimeout(600)
    m = await marked(); check(name, 'forty gibsons off: the marker is back', m.marker && !!m.target, JSON.stringify(m))
  }

  const sit = (id) => page.evaluate(async (id) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(shipKind(id).itemId)
    if (i < 0) return 'not on the bar'
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  }, id)
  for (const id of ['sailfin', 'skiff']) {
    if (!PARTS.includes(id)) continue
    const sat = await sit(id)
    if (sat !== id) { console.log(`[${name}] ${id}: ${sat}, left out`); continue }
    // Skiff pictures stay private: their own folder.
    const folder = id === 'skiff' ? `${OUT}/private-skiff` : OUT
    // The view settles into the seat before its frame is read.
    await page.waitForTimeout(3000)
    M = await frame()
    if (!M) { check(name, `${id}: the projector marks the place from the seat`, false); continue }
    for (const [word, above] of [['above', 28], ['level', 0], ['below', -28]]) {
      const s = await aim(M, 14, above, 7904, 'THE WELL')
      // What the ship's senses make of the place's own record (an older marker's record may still lie in the projector's table).
      const way = await page.evaluate(async () => { const { targetWay } = await import('/src/lib/ships/look/senses.ts'); const { targetScreens } = await import('/src/lib/targets.ts'); const t = targetScreens['starred-place']; return t ? targetWay({ t }, new Map()) : null })
      check(name, `${id}, ${word}: the ship reads it ${word}`, !!way && Math.abs(way.above - above) < 4 && Math.abs(way.turn - 14) < 6, JSON.stringify({ way, s }))
      await shot(`5-${id}-${word}`, folder)
    }
    // Further round than the display shows, and above: the mark at the end keeps saying up.
    await aim(M, 100, 28, 7904, 'THE WELL'); await page.waitForTimeout(500)
    await shot(`6-${id}-far-round-above`, folder)
    await aim(M, -100, -28, 7904, 'THE WELL'); await page.waitForTimeout(500)
    await shot(`6-${id}-far-round-left-below`, folder)
    if (PARTS.includes('here')) {
      await place([0, 0, 0], 'THE WELL'); await page.waitForTimeout(1500)
      const m = await marked()
      check(name, `${id}, on the targeted place: no marker, still the target`, !m.marker && !!m.target, JSON.stringify(m))
      await shot(`7-${id}-on-the-place`, folder)
    }
    await sit(id); await page.waitForTimeout(800)
  }
  if (PARTS.includes('lever')) {
    const sat = await sit('sailfin')
    check(name, 'lever: seated in the Sailfin', sat === 'sailfin', sat)
    await page.waitForTimeout(3000)
    M = await frame()
    check(name, 'lever: the projector marks the place from the seat', !!M)
    for (const [word, turn, above] of M ? [['ahead-low', -70, -22], ['ahead-lower', -70, -40], ['level', -80, 0], ['behind-low', -130, -25], ['behind-lower', -130, -40]] : []) {
      await aim(M, turn, above, 7904, 'THE WELL'); await page.waitForTimeout(700)
      const r = await page.evaluate(() => {
        const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round) }
        const m = document.querySelector('.target[data-target="starred-place"]')
        const meets = (a, b) => !!a && !!b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
        const lever = box(document.querySelector('.ship-throttle')), plate = box(document.querySelector('.ship-refuel')), body = box(m?.querySelector('.target__body')), arrow = box(m?.querySelector('.target__arrow'))
        // What else the name lies under, told and not judged here.
        const under = [...document.querySelectorAll('button, .terrain-hotbar, .ship-speed, .compass-3d')].filter((e) => !m?.contains(e) && e.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) && meets(box(e), body)).map((e) => String(e.className).slice(0, 60))
        return { mode: m?.dataset.mode, lever, body, arrow, name: meets(body, lever) || meets(body, plate), chevron: meets(arrow, lever) || meets(arrow, plate), plate, under }
      })
      await shot(`8-lever-${word}`)
      check(name, `lever, ${word}: the marker and its name clear of the throttle and the refuel plate, inside the window`, !!r.lever && !!r.body && !r.name && !r.chevron && r.body[0] >= 0 && r.body[2] <= screen.viewport.width, JSON.stringify(r))
    }
  }
  await page.close(); await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
