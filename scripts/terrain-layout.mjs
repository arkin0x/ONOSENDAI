/**
 * terrain-layout.mjs: TERRAIN's HUD boxes never overlap (owner, 2026-11-24:
 * "survey button is overlapped with the chat panel").
 *
 * Opens TERRAIN in a browser at each size (930x900 is a tablet, or a phone
 * on its side, where CHAT drops its word to the bubble beside the hotbar; 1000x832 to 1366x1024 and 820x1180 are tablets,
 * 1211x973 the owner's), with the menu closed and open (from 1101px wide the scene stays beside it, and CHAT and the
 * hotbar share the scene's width: owner, 2026-11-29, "chat button on top of inventory 1"), and checks that the
 * boxes of the hotbar, SURVEY (with its hold bar), PLACE, CHAT, the walk
 * pad, the menu button, JUMP and DOWN, the LOOK ball, the commit block, the
 * carried block, the first-visit hint, STAY IN THIS CHUNK's lock by CARD (switched on for the run; it stands in SURVEY's
 * slot, so only that pair may meet) and the ghost block's distance stepper (its slot is always kept, so it is measured
 * shown, as when the ghost block is out) do not intersect. SURVEY is measured by its slot, kept whether it is offered or
 * not. The tools stand two by two on every screen (owner, 2026-11-27: "place distance adjustment should be under place
 * button; survey can go to the right of it under smash"): PLACE and SMASH on top, level, the stepper under PLACE and
 * SURVEY under SMASH, level, each column lined up. With the bag open on a phone (375 and 430 portrait) it
 * covers everything as the menu does: every point of its card is the card's own, and none of the HUD (the boxes above,
 * the carried block, the instruments and the tutorial card) is left showing under it. With the menu closed, the stack
 * round the cross is measured too (review of #948): the smash preview's line, the message (two and three lines), the
 * hold ring and its name plate mid-hold, none over another or over the boxes (the ghost block's stepper and its WHEEL
 * hint among them), and the preview line in the same place with and without a hold. Nothing reaches a relay: every
 * socket is answered here. With SHOTS=<dir>, a screenshot of each phone with the bag open is saved there.
 *
 * The stick (owner, 2026-11-28; hud/WalkStick.tsx): the walk pad's box (`pad`) is the stick's resting place, GRAVITY
 * stands in the right cluster (`jump`, .walkside) under JUMP and DOWN, directly over the commit block (over the hotbar
 * on a phone held upright, `gravity`), 24px or more under them (`order`), and on a touch screen the stick's zone
 * (.walkstick, under every button by design) must reach none of TERRAIN's tools, the hotbar, the right cluster, the
 * LOOK ball or the commit block, and its top edge must lie a quarter of the screen over its bottom (150px to 220px;
 * owner, 2026-11-29: "the area that captures touch for the move joystick is too tall"). scripts/walk-layout.mjs checks the cluster's arc and its gap over the commit block.
 *
 * Usage: start the dev server (npm run dev -- --port 5197), then
 *   node scripts/terrain-layout.mjs [http://localhost:5197/]
 * Exit 1 on any overlap.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5197/'
const ONLY = process.env.ONLY
const SIZES = [
  { name: '375x667', w: 375, h: 667, touch: true },
  { name: '375 portrait', w: 375, h: 812, touch: true },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '430 portrait', w: 430, h: 932, touch: true },
  { name: 'landscape', w: 812, h: 375, touch: true },
  { name: '844x390', w: 844, h: 390, touch: true },
  { name: '700x500 mouse', w: 700, h: 500, touch: false },
  { name: '700x900', w: 700, h: 900, touch: true },
  { name: '930x900', w: 930, h: 900, touch: true },
  // Tablets (owner, 2026-11-29: "chat button on top of inventory 1 at this media query"): from 1101px wide the menu's
  // panels sit beside the scene and the bottom row is the scene's width; narrower, the menu covers the scene.
  // 1211x973 is the owner's tablet.
  { name: '1000x832', w: 1000, h: 832, touch: true },
  { name: '1024x768', w: 1024, h: 768, touch: true },
  { name: '1180x820', w: 1180, h: 820, touch: true },
  { name: '1211x973', w: 1211, h: 973, touch: true },
  { name: '1366x1024', w: 1366, h: 1024, touch: true },
  { name: '820x1180', w: 820, h: 1180, touch: true },
  { name: '1366x662', w: 1366, h: 662, touch: false },
  { name: '1440x900', w: 1440, h: 900, touch: false },
].filter((z) => !ONLY || ONLY.split(',').includes(z.name))
const BOXES = {
  hotbar: '.terrain-hotbar',
  survey: '.terrain-tools__slot--survey',
  place: '.terrain-act--place',
  smash: '.terrain-act--smash',
  chat: '.chatdock__chip',
  pad: '.touchpad',
  menu: '.hamburger-menu',
  jump: '.walkside',
  look: '.orbsquare',
  commit: '.touchops',
  hint: '.terrain-hint__box',
  air: '.terrain-air',
  airhint: '.terrain-air__hint',
  stay: '.terrain-stay-chip',
}
/** Pairs that stand one in the other by design: STAY IN THIS CHUNK's lock is pinned in SURVEY's slot (terrain/StayChip.tsx). */
const NESTED = new Set(['stay x survey', 'survey x stay'])
/** TERRAIN's own HUD: with the menu open none may stand over its columns (hidden under it on a phone, as WALK's pad is). */
const TERRAIN = { hotbar: '.terrain-hotbar', survey: '.terrain-tools__slot--survey', place: '.terrain-act--place', hint: '.terrain-hint__box', cross: '.terrain-crosshair', air: '.terrain-air', stay: '.terrain-stay-chip' }
// The carried block (.terrain-held) is under everything by design, menu included, so it is not measured.

/** What stands round the cross: the smash preview's line, the message's text, the hold ring and its name plate. */
const STACK = { preview: '.terrain-smash-preview__text', message: '.terrain-message__text', ring: '.hold-ring svg', plate: '.hold-ring__label' }
/** Two real lines a smash or a block tool can leave: the longest (three lines on a narrow phone) and a two-line one. */
const MESSAGES = [
  'No relay answered, so only blueprints on this device were checked. No blueprint matches. The blocks are spent.',
  'Survey this chunk before building in it.',
  'Too far from your avatar: you build within 64 blocks of it. Hop closer to build here.',
]

/**
 * The stack round the cross (review of #948), with the menu closed: the preview line shown (BREAKS and a four-figure
 * count, its widest), with each message, then mid-hold with the ring and its plate. Nothing of it over another part of
 * it or over the HUD's boxes, and the preview line never moves. Returns the number of failures.
 */
async function crossStack(page, label) {
  let fails = 0
  const boxes = (sels) => page.evaluate(`(${((sels) => Object.fromEntries(Object.entries(sels).map(([k, sel]) => {
    const e = document.querySelector(sel)
    if (!e || getComputedStyle(e).visibility === 'hidden') return [k, null]
    const r = e.getBoundingClientRect()
    return [k, r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null]
  }))).toString()})(${JSON.stringify(sels)})`)
  // The HUD's boxes measured again with the stack each time: something may give way while a hold is up.
  const measure = async () => ({ stack: await boxes(STACK), hud: await boxes(BOXES) })
  // The preview's line held on, whatever the scene says (the scene sets it each frame from what is aimed at).
  await page.evaluate(async () => {
    const m = await import('/src/lib/blueprint/smashPreview.ts')
    m.useSmashPreview.setState({ state: 'breaks', count: 1745 })
    m.useSmashPreview.setState = () => {}
  })
  const check = (what, { stack: got, hud }) => {
    const all = { ...hud, ...got }
    const mine = Object.keys(got).filter((k) => got[k])
    const over = []
    for (const k of mine) for (const [o, b] of Object.entries(all)) {
      const a = got[k]
      if (o === k || !b || (mine.includes(o) && o < k) || NESTED.has(`${k} x ${o}`)) continue
      // The ring stands round the cross, inside nothing else of the stack.
      const at = (r) => `${Math.round(r.t)}-${Math.round(r.b)}`
      if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) over.push(`${k} ${at(a)} x ${o} ${at(b)}`)
    }
    if (over.length) { fails++; console.log(`${label}, ${what}: OVERLAP ${over.join('; ')}`) }
    else console.log(`${label}, ${what}: clear (${mine.join(', ')})`)
  }
  let line = null
  for (const [i, text] of MESSAGES.entries()) {
    await page.evaluate(async (t) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().say(t) }, text)
    await page.waitForTimeout(250)
    const both = await measure()
    const got = both.stack
    if (!got.preview) { fails++; console.log(`${label}: no preview line`) }
    if (!got.message) { fails++; console.log(`${label}: no message`) }
    line ??= got.preview
    check(`preview + message ${i + 1} (${got.message ? Math.round((got.message.b - got.message.t) / 16.8) : 0} lines)`, both)
  }
  await page.evaluate(async () => {
    (await import('/src/store/useTerrain.ts')).useTerrain.getState().say(null)
    ;(await import('/src/terrain/smashHold.ts')).startSmashHold([0, 0, 0], 600000, false, () => {})
  })
  await page.waitForTimeout(400)
  const heldBoth = await measure()
  const held = heldBoth.stack
  if (!held.ring || !held.plate) { fails++; console.log(`${label}: no hold ring or plate`) }
  check('preview + hold ring and plate', heldBoth)
  if (line && held.preview && (line.t !== held.preview.t || line.l !== held.preview.l)) { fails++; console.log(`${label}: the preview line moved with the hold (${line.t} to ${held.preview.t})`) }
  await page.evaluate(async () => { (await import('/src/terrain/smashHold.ts')).cancelSmashHold() })
  return fails
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
/**
 * The LOOK ball is off on a new device since #1001 (store/useLayers.ts walkLookSphereStored): every run here but the
 * last stores the layers an existing player has, the ball on, so the ball is measured with the rest. The last run is a
 * new device (no layers stored) and checks the ball is absent.
 */
const LOOK_ON = true
let bad = 0
for (const size of SIZES) {
  for (const menu of [false, true]) {
    const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true } : { viewport: { width: size.w, height: size.h } })
    await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
    const page = await ctx.newPage()
    const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns, look]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })); if (look) localStorage.setItem('onosendai:layers', JSON.stringify({ walkLookSphere: true })) } catch {} }, [pk, ns, LOOK_ON])
    await page.goto(URL)
    await page.waitForTimeout(9000)
    await page.keyboard.press('Escape')
    await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
    await page.waitForTimeout(3500)
    // A block in hand, so the carried block is drawn and measured too.
    await page.evaluate(async () => { const m = await import('/src/store/useTerrain.ts'); const inv = m.useTerrain.getState().inventory; m.useTerrain.setState({ inventory: { ...inv, hotbar: [8, ...inv.hotbar.slice(1)], counts: { ...inv.counts, 8: 5 }, slot: 0 } }) })
    // STAY IN THIS CHUNK on, so its lock by CARD is measured too (terrain/StayChip.tsx).
    await page.evaluate(async () => { const m = await import('/src/terrain/chunkStay.ts'); m.stayIn(m.chunkHere()) })
    // The ghost block's distance stepper, shown in its kept slot (it shows while the ghost block is out: terrain/AirStepper.tsx).
    await page.addStyleTag({ content: '.terrainview:not(.is-covered):not(.is-folded):not(.is-bag) .terrain-tools__slot--air.is-off { visibility: visible !important; }' })
    await page.waitForTimeout(500)
    if (menu) {
      await page.evaluate(() => document.querySelector('.hamburger-menu')?.click())
      await page.waitForTimeout(1500)
      // Beside the scene, the HUD's slide inboard over before anything is measured (a loaded machine is slow to mount the panels).
      if (size.w >= 1101) {
        await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--hud-cover-l') !== '', null, { timeout: 30000 }).catch(() => {})
        await page.waitForTimeout(800)
      }
    }
    const box = (boxes) => Object.fromEntries(Object.entries(boxes).map(([k, sel]) => {
      const e = document.querySelector(sel)
      if (!e || getComputedStyle(e).visibility === 'hidden') return [k, null]
      const r = e.getBoundingClientRect()
      return [k, r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null]
    }))
    const rects = await page.evaluate(`(${box.toString()})(${JSON.stringify(BOXES)})`)
    const label0 = `${size.name}${menu ? ', menu open' : ''}`
    if (menu) {
      // With the menu open: no TERRAIN control over a column of the menu.
      const mine = await page.evaluate(`(${box.toString()})(${JSON.stringify(TERRAIN)})`)
      const cols = await page.evaluate(() => [...document.querySelectorAll('.hud__col')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom })))
      const over = []
      for (const [k, a] of Object.entries(mine)) for (const b of cols) if (a && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) over.push(k)
      if (over.length) { bad++; console.log(`${label0}: TERRAIN over the menu: ${[...new Set(over)].join(', ')}`) }
      else console.log(`${label0}: nothing of TERRAIN's over the menu`)
    }
    const label = `${size.name}${menu ? ', menu open' : ''}`
    // CHAT and the hotbar never on each other, the menu open or not.
    if (rects.chat && rects.hotbar && rects.chat.l < rects.hotbar.r && rects.hotbar.l < rects.chat.r && rects.chat.t < rects.hotbar.b && rects.hotbar.t < rects.chat.b) { bad++; console.log(`${label}: CHAT on the hotbar`) }
    // The stick's zone (touch screens only): under the walk pad's box by design, clear of everything else it could take
    // a touch from. With the menu open beside the scene (from 1101px wide) it works too, inside the scene between the
    // panels (owner, 2026-11-29: "the move joystick doesnt work with the menu open"); narrower, the menu covers it.
    if (size.touch && (!menu || size.w >= 1101)) {
      const zone = await page.evaluate(`(${box.toString()})(${JSON.stringify({ zone: '.walkstick' })})`)
      if (!zone.zone) { bad++; console.log(`${label}: no stick zone`) }
      else {
        const z = zone.zone
        const under = ['hotbar', 'survey', 'place', 'smash', 'jump', 'look', 'commit', 'air', 'chat', 'menu'].filter((k) => rects[k] && z.l < rects[k].r && rects[k].l < z.r && z.t < rects[k].b && rects[k].t < z.b)
        const cols = menu ? await page.evaluate(() => ['left', 'right'].map((side) => { const r = document.querySelector(`.hud__col--${side}`)?.getBoundingClientRect(); return r && r.width > 0 ? { l: r.left, r: r.right } : null })) : [null, null]
        const outside = (cols[0] && z.l < cols[0].r + 8 - 0.5) || (cols[1] && z.r > cols[1].l)
        // Its top edge (owner, 2026-11-29: "too tall"): a quarter of the screen over its bottom, 150px to 220px.
        const tall = Math.min(220, Math.max(150, size.h * 0.26))
        const top = Math.abs(z.b - z.t - tall) <= 1.5 && Math.abs(z.t - (z.b - tall)) <= 1.5
        if (under.length) { bad++; console.log(`${label}: the stick zone reaches ${under.join(', ')}`) }
        else if (outside) { bad++; console.log(`${label}: the stick zone ${Math.round(z.l)}-${Math.round(z.r)} not inside the scene ${Math.round(cols[0]?.r ?? 0)}-${Math.round(cols[1]?.l ?? size.w)}`) }
        else if (!top) { bad++; console.log(`${label}: the stick zone ${(z.b - z.t).toFixed(1)}px tall with its top at ${z.t.toFixed(1)}px, not ${tall.toFixed(1)}px tall`) }
        else console.log(`${label}: the stick zone clear, ${tall.toFixed(0)}px tall, its top at ${z.t.toFixed(0)}px${menu ? ` (inside the scene, ${Math.round(z.l)}-${Math.round(z.r)})` : ''}`)
      }
    } else if (size.touch && menu) {
      const zone = await page.evaluate(() => !!document.querySelector('.walkstick'))
      if (zone) { bad++; console.log(`${label}: a stick zone under the menu that covers the scene`) }
    }
    // The right column's order (owner, 2026-11-28: "The gravity button should go directly above the mode buttons and
    // then have a gap between it and the jump and down buttons"): GRAVITY directly over whatever is under it, the arc 24px or more over GRAVITY.
    if (!menu || size.w >= 1101) {
      const o = await page.evaluate(`(${box.toString()})(${JSON.stringify({ g: '.walkside .touchpad__key--gravity', j: '.walkside .touchpad__key--jump', d: '.walkside .touchpad__key--down' })})`)
      if (o.g && o.j && o.d && rects.commit) {
        const hb = rects.hotbar
        const under = hb && hb.t < rects.commit.t && hb.l < o.g.r && o.g.l < hb.r ? hb : rects.commit
        const sit = under.t - o.g.b
        const gap = o.g.t - Math.max(o.j.b, o.d.b)
        if (sit < 2 || sit > 8 || gap < 24) { bad++; console.log(`${label}: ORDER GRAVITY ${sit.toFixed(1)}px over the ${under === hb ? 'hotbar' : 'commit block'}, JUMP and DOWN ${gap.toFixed(1)}px over GRAVITY`) }
        else console.log(`${label}: order clear (GRAVITY ${sit.toFixed(0)}px over the ${under === hb ? 'hotbar' : 'commit block'}, the arc ${gap.toFixed(0)}px over it)`)
      } else { bad++; console.log(`${label}: order not measured (no GRAVITY, JUMP or DOWN)`) }
    }
    const missing = (menu && size.w < 1101 ? ['menu'] : ['hotbar', 'place', 'pad', 'menu', 'air', 'stay']).filter((k) => !rects[k])
    if (missing.length) { bad++; console.log(`${label}: missing ${missing.join(', ')}`) }
    const keys = Object.keys(rects).filter((k) => rects[k])
    const hits = []
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = rects[keys[i]], b = rects[keys[j]]
      if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b && !NESTED.has(`${keys[i]} x ${keys[j]}`)) hits.push(`${keys[i]} x ${keys[j]}`)
    }
    if (hits.length) { bad++; console.log(`${label}: OVERLAP ${hits.join('; ')}`) }
    else console.log(`${label}: clear (${keys.join(', ')})`)
    // Two by two: PLACE over the stepper, SMASH over SURVEY, each row level, each column lined up, nothing skewed.
    const { place: p, smash: m, air: a, survey: v } = rects
    if (!menu || size.w >= 1101) {
      const near = (x, y) => Math.abs(x - y) < 0.5
      const grid = p && m && a && v && near(p.t, m.t) && near(a.t, v.t) && near(p.l, a.l) && near(m.l, v.l) && m.l > p.r && v.l > a.r && a.t > p.b && v.t > m.b
      if (!grid) { bad++; console.log(`${label}: NOT TWO BY TWO ${JSON.stringify({ p, m, a, v })}`) }
      else console.log(`${label}: two by two (${Math.round(p.r - p.l)}px tiles)`)
    }
    if (!menu) bad += await crossStack(page, label)
    await ctx.close()
  }
}

// The bag open on a phone: over everything, nothing over it, nothing of the HUD under it.
// The menu button stays, as it does under the open menu; it sits outside the card, under the sheet's veil.
const { menu: _menu, ...HUD } = BOXES
const BAG_UNDER = { ...HUD, held: '.terrain-held', instruments: '.instruments', look: '.walklook, .orbsquare', cross: '.terrain-crosshair' }
for (const size of SIZES.filter((z) => z.w <= 430 && z.h > z.w)) {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns, look]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })); if (look) localStorage.setItem('onosendai:layers', JSON.stringify({ walkLookSphere: true })) } catch {} }, [pk, ns, LOOK_ON])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(3500)
  await page.evaluate(async () => { const m = await import('/src/store/useTerrain.ts'); const inv = m.useTerrain.getState().inventory; m.useTerrain.setState({ inventory: { ...inv, hotbar: [8, ...inv.hotbar.slice(1)], counts: { ...inv.counts, 8: 5 }, slot: 0 } }); m.useTerrain.getState().setSheet(true) })
  await page.waitForTimeout(1200)
  const label = `${size.name}, bag open`
  const result = await page.evaluate((under) => {
    const card = document.querySelector('.terrain-sheet__card')
    if (!card) return { missing: true }
    const r = card.getBoundingClientRect()
    const over = new Set()
    for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
      const x = r.left + (r.width * i) / 12, y = r.top + (r.height * j) / 12
      const e = document.elementFromPoint(x, y)
      if (!e || !card.contains(e)) over.add(e ? (e.className && typeof e.className === 'string' ? e.className.split(' ')[0] : e.tagName) : 'nothing')
    }
    const showing = []
    for (const [k, sel] of Object.entries(under)) for (const e of document.querySelectorAll(sel)) {
      const b = e.getBoundingClientRect()
      if (b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden') showing.push(k)
    }
    return { over: [...over], showing: [...new Set(showing)] }
  }, BAG_UNDER)
  if (result.missing) { bad++; console.log(`${label}: no bag`) }
  else if (result.over.length || result.showing.length) { bad++; console.log(`${label}: over the card ${result.over.join(', ') || 'nothing'}; showing under it ${result.showing.join(', ') || 'nothing'}`) }
  else console.log(`${label}: the bag alone`)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/terrain-bag-${size.w}.png` })
  // Closed again: the HUD comes back.
  await page.evaluate(async () => { const m = await import('/src/store/useTerrain.ts'); m.useTerrain.getState().setSheet(false) })
  await page.waitForTimeout(800)
  const gone = await page.evaluate((sels) => sels.filter((sel) => { const e = document.querySelector(sel); return !e || getComputedStyle(e).visibility === 'hidden' }), [BOXES.hotbar, BOXES.place, BOXES.pad, BOXES.jump, BOXES.look])
  if (gone.length) { bad++; console.log(`${size.name}: not back when the bag closed: ${gone.join(', ')}`) }
  await ctx.close()
}
// A new device (no layers stored): TERRAIN shows no LOOK ball; on a touch screen the stick's zone is still there.
for (const size of SIZES.filter((z) => ['390x844', '844x390', '1440x900'].includes(z.name))) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(3500)
  const label = `${size.name}, a new device (LOOK ball off)`
  const seen = await page.evaluate(() => ({
    look: [...document.querySelectorAll('.orbsquare')].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' }),
    zone: !!document.querySelector('.walkstick'),
    hotbar: !!document.querySelector('.terrain-hotbar'),
  }))
  if (!seen.hotbar) { bad++; console.log(`${label}: TERRAIN did not open`) }
  else if (seen.look) { bad++; console.log(`${label}: a LOOK ball is showing`) }
  else if (size.touch && !seen.zone) { bad++; console.log(`${label}: no stick zone`) }
  else console.log(`${label}: no LOOK ball${size.touch ? ', the stick zone there' : ''}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `${bad} failure(s)` : 'all clear')
process.exit(bad ? 1 : 0)
