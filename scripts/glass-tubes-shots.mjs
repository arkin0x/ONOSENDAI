/**
 * glass-tubes-shots.mjs: the GLASS TUBES kit in the track builder (lib/track/glassTubes.ts; owner, 2027-01-02: "a whole
 * set of track pieces for the hornet that are tubes that connect ... all made of glass"), through the real HUD.
 *
 *   00-kits          NEW TRACK: the three kits, GLASS TUBES the third
 *   01-palette       GLASS TUBES picked: its gate, its palette
 *   p-<ID>-ghost     each palette piece picked: its ghost on the gate's open end, before it is placed
 *   p-<ID>-placed    and placed (then UNDO, for the next)
 *   r-roll-90        TUBE TURN 128 picked, ROLL tapped twice: the ghost turned a quarter round the ring
 *   q-refractor      REFRACTOR from the menu: the ready-made track, the whole of it
 *   u-*              RIDE: the Hornet on REFRACTOR, posed: inside, upside down at the top of the loop, INSIDE OUT
 *                    opening under you, out on the skin through the twist, down the drain
 *   v-lap            ACCEL held from the gate: a whole lap, timed at the gate
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/glass-tubes-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900);
 * SHOT_PIECES=0 skips the piece by piece frames, SHOT_PIECES=0-18 takes only those (by their place in the palette);
 * SHOT_RIDE=0 skips ROLL, REFRACTOR and the ride; SHOT_LAP=0 skips only the whole lap (the posed frames still taken).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/glass-tubes-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
  const touch = opts.hasTouch
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track|undefined|null|TypeError/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&trackbuilder=1`)
  await page.waitForTimeout(3000)
  // Past the newcomer's first screens and into GO, as a returning player is (setup, not play).
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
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
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  /** The builder and the ride now: read only. */
  const state = () => page.evaluate(async () => {
    const { track } = await import('/src/scene/trackRide.ts')
    const st = await import('/src/store/trackBuilder.ts')
    const b = st.useTrackBuilder.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const r = track.rider, c = track.course
    return {
      open: b.open, sheet: b.sheet, kit: b.build?.kit ?? null, steps: b.build?.steps.length ?? 0, item: b.item, group: b.group, roll: b.roll, view: b.view,
      ghost: b.open ? st.ghostSteps() : [], closed: !!b.close?.closed, courseClosed: !!b.laid?.course.closed,
      thumbs: Object.keys((await import('/src/scene/trackBuilderThumbs.ts')).useBuilderThumbs.getState()).length,
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c && c.placed[r.piece] ? c.placed[r.piece].def.id : null, face: r.face, mode: r.mode, v: Math.round(r.v), last: track.laps.last,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(80); s = await state() } return s }
  const find = (f) => page.evaluate(([cls, text, label]) => {
    for (const e of document.querySelectorAll(cls === 'button' ? 'button' : `.${cls}`)) {
      if (label && e.getAttribute('aria-label') !== label) continue
      if (text && !(e.textContent ?? '').replace(/\s+/g, ' ').includes(text)) continue
      e.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      const r = e.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || e.disabled) continue
      return [r.x + r.width / 2, r.y + r.height / 2]
    }
    return null
  }, f)
  const tap = async (f) => {
    const t0 = Date.now()
    let at = await find(f)
    while (!at && Date.now() - t0 < 20000) { await page.waitForTimeout(150); at = await find(f) }
    if (!at) { await shot('zz-stuck').catch(() => undefined); console.log(`[${name}] stuck: no ${JSON.stringify(f)} ${JSON.stringify(await state().catch(() => null))}`); throw new Error(`no ${JSON.stringify(f)}`) }
    if (touch) await page.touchscreen.tap(at[0], at[1]); else await page.mouse.click(at[0], at[1])
  }
  const says = (cls, text) => [cls, text, null]
  const act = (label) => ['tb-act', null, label]
  /** The ghost's glass in the scene: there, shown, and with something to draw. */
  const ghostGlass = () => page.evaluate(() => {
    let g = null
    window.__scene.traverse((o) => { if (!g && o.name === 'track-builder-ghost') g = o })
    const sheets = g ? g.children.filter((m) => m.name === 'ghost-glass') : []
    return { ghost: !!g && g.visible, sheets: sheets.length, verts: sheets.reduce((n, m) => n + (m.geometry.getAttribute('position')?.count ?? 0), 0), shown: sheets.every((m) => m.visible) }
  })

  // ---- NEW TRACK: the three kits
  let hasEntry = false
  for (let i = 0; i < 150 && !hasEntry; i++) { hasEntry = !!(await find(['tb-entry.is-placed', null, null])); if (!hasEntry) await page.waitForTimeout(200) }
  if (!hasEntry) { await shot('00-no-entry'); check(name, 'the TRACK plate is there', false); await ctx.close(); continue }
  for (let i = 0; i < 4 && !(await state()).open; i++) { await page.waitForTimeout(800); await tap(['tb-entry', null, null]); await until((s) => s.open, 3000) }
  await page.waitForTimeout(2500)
  const kits = await page.evaluate(() => [...document.querySelectorAll('.tb-kit .tb-kit__name')].map((e) => e.textContent))
  check(name, 'NEW TRACK offers three kits, GLASS TUBES the third', JSON.stringify(kits) === JSON.stringify(['CYBER HORNET', 'UNDERTOW', 'GLASS TUBES']), JSON.stringify(kits))
  await shot('00-kits')
  await tap(says('tb-kit', 'GLASS TUBES'))
  const items = await page.evaluate(async () => {
    const k = await import('/src/lib/track/builder/kits.ts')
    return k.builderKit('glass').items.map((q) => ({ id: q.id, name: q.name, group: k.GROUPS.find((g) => g.id === q.group)?.name ?? q.group }))
  })
  const s1 = await until((s) => s.kit === 'glass' && s.thumbs >= items.length, 60000)
  check(name, 'GLASS TUBES: its gate laid, its pieces in the palette', s1.kit === 'glass' && s1.steps === 0 && items.length > 30, JSON.stringify({ items: items.length, thumbs: s1.thumbs }))
  await page.waitForTimeout(1500)
  await shot('01-palette')

  // ---- every piece: its ghost, then placed
  const range = /^(\d+)-(\d+)$/.exec(process.env.SHOT_PIECES ?? '')
  const from = range ? +range[1] : 0, to = range ? +range[2] : items.length - 1
  if (process.env.SHOT_PIECES !== '0') {
    let group = null
    for (const it of items.slice(from, to + 1)) {
      if (group !== it.group) { await tap(says('tb-group', it.group)); group = it.group; await page.waitForTimeout(300) }
      // A group opens on its first piece already picked: tapped again it would be placed.
      if ((await state()).item !== it.id) await tap(['tb-thumb', null, it.name])
      await page.waitForTimeout(1600)
      const g = await ghostGlass(), sg = await state()
      check(name, `${it.id}: picked, its glass ghosted before it is placed`, sg.item === it.id && g.ghost && g.sheets > 0 && g.verts > 0 && g.shown, JSON.stringify({ item: sg.item, ...g }))
      await shot(`p-${it.id}-ghost`)
      await tap(act('PLACE'))
      const sp = await until((s) => s.steps === 1, 4000)
      check(name, `${it.id}: placed`, sp.steps === 1, JSON.stringify({ steps: sp.steps }))
      await page.waitForTimeout(1200)
      await shot(`p-${it.id}-placed`)
      await tap(act('UNDO'))
      await until((s) => s.steps === 0, 4000)
    }
  }

  if (process.env.SHOT_RIDE === '0') { console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`); await ctx.close(); continue }
  // ---- ROLL: a turn rolled a quarter round the ring
  await tap(says('tb-group', 'TURNS'))
  await page.waitForTimeout(300)
  await tap(['tb-thumb', null, 'TUBE TURN 128'])
  await page.waitForTimeout(600)
  await tap(act('ROLL'))
  await page.waitForTimeout(250)
  await tap(act('ROLL'))
  await page.waitForTimeout(1600)
  const sr = await state()
  check(name, 'ROLL tapped twice: TUBE TURN 128 ghosted a quarter turn round the ring', sr.roll === 90 && JSON.stringify(sr.ghost) === JSON.stringify([{ id: 'GT-CV-128-90', roll: 90 }]), JSON.stringify(sr.ghost))
  await shot('r-roll-90')

  // ---- REFRACTOR from the menu
  await tap(act('MENU'))
  await page.waitForTimeout(1200)
  await tap(says('tb-saved__row', 'REFRACTOR'))
  await page.waitForTimeout(800)
  const v = await page.evaluate(async () => (await import('/src/store/trackBuilder.ts')).useTrackBuilder.getState().view)
  if (v !== 'overview') { if (touch) await tap(act('WHOLE')); else await page.keyboard.press('KeyV') }
  await page.waitForTimeout(3500)
  const sq = await state()
  check(name, 'REFRACTOR loads from the menu: the glass tubes, closed', sq.kit === 'glass' && sq.closed && sq.courseClosed && sq.steps === 22, JSON.stringify(sq))
  await shot('q-refractor')

  // ---- RIDE: the Hornet on it, posed
  await tap(['tb-ride', null, 'Ride'])
  const su = await until((s) => s.riding, 10000)
  check(name, 'RIDE: you in the Hornet on the glass gate', su.seated === 'hornet' && su.riding && su.piece === 'GT-GATE', JSON.stringify(su))
  await dismiss()
  const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  if (!out) await page.keyboard.press('KeyV')
  await page.waitForTimeout(1500)
  /** The Hornet put on a piece of REFRACTOR, on a face, at speed, held there: a pose. */
  const put = (spec) => page.evaluate(async (spec) => {
    const tr = await import('/src/scene/trackRide.ts')
    const t = tr.track, c = t.course, r = t.rider
    const pl = c.placed.filter((q) => q.def.id === spec.id)[spec.nth ?? 0]
    r.mode = 'road'; r.face = spec.face ?? 'top'; r.piece = pl.index; r.s = spec.s; r.w = spec.w ?? 0; r.psi = 0; r.v = spec.v
    t.paused = true
    if (t.index) (await import('/src/lib/track/follow.ts')).stepRider(c, t.index, r, 0, { target: r.v, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
    return { up: r.up.map((x) => +x.toFixed(2)), face: r.face }
  }, spec)
  const poses = [
    ['u-inside', { id: 'GT-ST-256', s: 140, v: 96 }],
    ['u-up', { id: 'GT-UP-64-90', s: 70, v: 96 }],
    ['u-upside-down', { id: 'GT-LOOP-96', s: 0.5, v: 96, frac: true }],
    ['u-inside-out', { id: 'GT-INOUT', s: 120, v: 96 }],
    ['u-outside', { id: 'GT-TWIST-360', s: 40, face: 'under', w: 62, v: 96 }],
    ['u-outside-twist', { id: 'GT-TWIST-360', s: 170, face: 'under', w: 62, v: 96 }],
    ['u-back-in', { id: 'GT-INOUT', nth: 1, s: 160, v: 96 }],
    ['u-drain', { id: 'GT-DRAIN', s: 260, v: 96 }],
    ['u-drain-deep', { id: 'GT-DRAIN', s: 700, v: 96 }],
  ]
  for (const [tag, spec] of poses) {
    if (spec.frac) spec.s = await page.evaluate(async ([id, f]) => { const t = (await import('/src/scene/trackRide.ts')).track; return t.course.placed.find((q) => q.def.id === id).L * f }, [spec.id, spec.s])
    const got = await put(spec)
    await page.waitForTimeout(1600)
    if (tag === 'u-upside-down') check(name, 'posed at the top of the loop: upside down, held to the glass', got.up[1] < -0.9, JSON.stringify(got))
    if (tag === 'u-outside') check(name, 'posed on the twist\'s skin: riding the outside', got.face === 'under' && got.up[1] > 0.9, JSON.stringify(got))
    await shot(tag)
  }

  if (process.env.SHOT_LAP === '0') { console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`); await ctx.close(); continue }
  // ---- a whole lap, ACCEL held from the gate
  await page.evaluate(async () => {
    const tr = await import('/src/scene/trackRide.ts')
    const t = tr.track, c = t.course, r = t.rider
    r.mode = 'road'; r.face = 'top'; r.piece = c.gate ?? 0; r.s = 40; r.w = 0; r.psi = 0; r.v = 0
    t.laps.last = null; t.paused = false
  })
  if (touch) { const at = await find(['button', 'ACCEL', null]); if (at) { await page.mouse.move(at[0], at[1]); await page.mouse.down() } } else await page.keyboard.down('ShiftLeft')
  await page.waitForTimeout(8000)
  await shot('v-lap')
  // (A slow software renderer steps the ride slower: on a phone's double density it takes longer in wall time.)
  const sv = await until((s) => s.last !== null || !s.riding, touch ? 540000 : 240000)
  if (touch) await page.mouse.up(); else await page.keyboard.up('ShiftLeft')
  check(name, 'a whole lap of REFRACTOR, timed at the gate', sv.last !== null && sv.last > 5, JSON.stringify(sv))
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
