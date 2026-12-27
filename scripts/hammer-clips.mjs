/**
 * hammer-clips.mjs: short clips of the Hammer at 412x915 (a phone held upright), one per case the owner will try on
 * the preview (2026-12-26): it falling out of a block down and a little away, hovering under a block above you,
 * landing on a block just above your eye, SMASH hidden with nothing to smash with in MAIN and on a ride, and its face
 * striking with the hook behind (quick hits slowed down, and a smash). Opens TERRAIN with a fresh throwaway key in
 * LOCAL mode, sealed in an open room. Each clip is a .webm in the out dir, with one line in log.txt saying what it
 * shows. Nothing reaches a relay: every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5241), then
 *   node scripts/hammer-clips.mjs [http://localhost:5241/] [out dir]     ONLY=fall,hover,...
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, renameSync } from 'node:fs'

const URL = (process.argv[2] ?? 'http://localhost:5241/').replace(/\/?$/, '/') + '?compiler=0'
const OUT = process.argv[3] ?? 'hammer-clips'
mkdirSync(OUT, { recursive: true })
const W = 412, H = 915
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const lines = []
let failed = 0
// When the page (and its recording) began, and when each clip's case begins in it: the clips are cut there afterwards.
let born = 0, mark = 0

/**
 * After the room is carved: a software-drawn page, recording, takes some seconds to draw it, so wait, put away the
 * tutorial's card if it came, and mark the moment the clip's case begins.
 */
async function ready(page) {
  await sleep(11000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1000 }).catch(() => {})
  await sleep(800)
  mark = Math.max(0, (Date.now() - born) / 1000 - 1)
}

/**
 * The Hammer falls out of the cell at `off` (from your head) and the game's clock is stepped five times slower than
 * life: the fall (1.6 s) in 16 ms steps each 80 ms, then the pull to you (FLY_MS 420) in 8 ms steps; then let go.
 * Returns how it came to rest.
 */
async function slowFall(page, off) {
  const t0 = await drop(page, off)
  for (let ms = 0; ms <= 1600; ms += 16) { await page.evaluate((t) => { window.__hammerAt = t }, t0 + ms); await sleep(80) }
  const rest = await page.evaluate(() => window.__hammerRest)
  const fly = t0 + 1600
  await sleep(1200)
  for (let ms = 0; ms <= 440; ms += 8) { await page.evaluate((t) => { window.__hammerAt = t }, fly + ms); await sleep(80) }
  await page.evaluate(() => { window.__hammerAt = null })
  await sleep(2500)
  return rest
}

/** A fresh page in TERRAIN, recording; `room` the cell offsets (from your head) to fill with a block, besides the room's walls. */
async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, recordVideo: { dir: `${OUT}/raw`, size: { width: W, height: H } } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', false, 'blocked: local test'])) }) })
  const page = await ctx.newPage()
  born = Date.now()
  page.on('pageerror', (e) => { pageErrors.push(e.message); console.log(`page error: ${e.message}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); pm.enterTerrainMode() })
  await page.waitForTimeout(4000)
  if (await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  return { ctx, page }
}

/** The room: open from your head's row up four and round you; `blocks` cells (offsets from your head) solid, `placed` ones placed (as block `kind`). */
const carve = (page, blocks = [], placed = [], kind = 3) => page.evaluate(async ({ blocks, placed, kind }) => {
  const t = await import('/src/store/useTerrain.ts')
  const s = t.terrainSession
  if (!s) return null
  const [hx, hy, hz] = t.offsetOf(s, t.headNow())
  const has = (list, x, y, z) => list.some((c) => c[0] + hx === x && c[1] + hy === y && c[2] + hz === z)
  const open = (x, y, z) => x >= hx - 6 && x <= hx + 6 && y >= hy && y <= hy + 4 && z >= hz - 4 && z <= hz + 7
  for (const slot of s.world.slots) {
    const b = new Uint8Array(32768), g = new Uint8Array(32768)
    for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
      const X = 32 * slot.off[0] + x, Y = 32 * slot.off[1] + y, Z = 32 * slot.off[2] + z
      const i = x | (z << 5) | (y << 10)
      const p = has(placed, X, Y, Z)
      b[i] = p ? kind : open(X, Y, Z) && !has(blocks, X, Y, Z) ? 0 : 1
      g[i] = p ? 0 : b[i]
    }
    s.world.setBlocks(slot.key, b.slice(), b)
    slot.surveyed = true; slot.generated = g; slot.own = b.slice()
  }
  s.version++
  return [hx, hy, hz]
}, { blocks, placed, kind })

/** The hand: 'bare' (an empty slot), 'hammer', 'compiler' or 'pod'; every tool asked for is yours. */
const hand = (page, which, tools = ['hammer', 'pod']) => page.evaluate(async ({ which, tools }) => {
  const t = await import('/src/store/useTerrain.ts')
  const db = await import('/src/lib/terrain/terrainDb.ts')
  let inv = t.useTerrain.getState().inventory
  if (tools.includes('hammer')) inv = db.withHammer(inv)
  if (tools.includes('pod')) inv = db.withPod(inv)
  if (tools.includes('compiler')) inv = db.withCompiler(inv, 'made')
  const id = which === 'hammer' ? db.HAMMER_ID : which === 'compiler' ? db.COMPILER_ID : which === 'pod' ? db.POD_ID : 0
  const slot = id ? inv.hotbar.indexOf(id) : inv.hotbar.findIndex((x, i) => x === 0 && !inv.held?.[i])
  t.useTerrain.setState({ inventory: { ...inv, slot: Math.max(0, slot) }, message: null })
}, { which, tools })

/** The Hammer falls out of the cell at `off` from your head, as the third take makes it; not yours yet. */
const drop = (page, off) => page.evaluate(async (off) => {
  const t = await import('/src/store/useTerrain.ts')
  const db = await import('/src/lib/terrain/terrainDb.ts')
  const h = await import('/src/store/hammerFind.ts')
  const inv = t.useTerrain.getState().inventory
  const { hammer: _gone, ...rest } = inv
  t.useTerrain.setState({ inventory: { ...rest, hotbar: inv.hotbar.map((id) => (id === db.HAMMER_ID ? 0 : id)) } })
  const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
  const now = performance.now()
  window.__hammerAt = now
  h.dropHammer(t.terrainSession, [hx + off[0] + 0.5, hy + off[1] + 0.5, hz + off[2] + 0.5], now)
  return now
}, off)
const got = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const db = await import('/src/lib/terrain/terrainDb.ts')
  return t.useTerrain.getState().inventory.hotbar.includes(db.HAMMER_ID)
})
const smashShown = (page) => page.evaluate(() => { const b = document.querySelector('.terrain-act--smash'); return !!b && getComputedStyle(b).visibility === 'visible' })

/**
 * Three quick hits with the Hammer on placed blocks of `kind` ahead of you (each as a touch on it does: useTerrain mine),
 * at the game's own speed: each swings, and at its blow the block goes and floats where it was as a Quarry Charge's drop
 * does, then flies to you and is carried (the charge's pickup, with its sound). Returns what was seen.
 */
async function threeHits(page, kind) {
  const cells = [[0, 0, 2], [1, 0, 2], [-1, 0, 2]]
  await carve(page)
  // Placed as a player places them (useTerrain place, on the floor under each cell), so they are yours to take back.
  const placed = await page.evaluate(async ({ cells, kind }) => {
    const t = await import('/src/store/useTerrain.ts')
    const T = () => t.useTerrain.getState()
    T().carry(kind, cells.length)
    const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    let n = 0
    for (const off of cells) {
      t.useTerrain.setState({ inventory: { ...T().inventory, slot: T().inventory.hotbar.indexOf(kind) } })
      if (T().place({ cell: [hx + off[0], hy - 1, hz + off[2]], normal: [0, 1, 0], distance: 2 }, undefined)) n++
    }
    return n
  }, { cells, kind })
  if (placed !== cells.length) console.log(`placed ${placed} of ${cells.length}`)
  await hand(page, 'hammer')
  await ready(page)
  const before = await page.evaluate(async (kind) => { const t = await import('/src/store/useTerrain.ts'); return t.useTerrain.getState().inventory.counts[kind] ?? 0 }, kind)
  // A software-drawn page that is recording takes seconds to draw a hole, while a drop sets off for you on the wall
  // clock (Date.now, store/quarryHoming.ts) well before then. So the wall clock is held from the first hit until the
  // holes are drawn, the drops floating in them, then let go: they fly to you. The swing, the blow and the take run on
  // their own clocks, at the game's speed.
  await page.evaluate(() => {
    const real = Date.now.bind(Date)
    let held = null, behind = 0
    Date.now = () => (held ?? real() - behind)
    window.__clipHoldWall = (on) => { if (on) held = real() - behind; else if (held !== null) { behind = real() - held; held = null } }
  })
  await page.evaluate(() => window.__clipHoldWall(true))
  const seen = []
  for (const off of cells) {
    const r = await page.evaluate(async (off) => {
      const t = await import('/src/store/useTerrain.ts')
      const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
      const cell = [hx + off[0], hy + off[1], hz + off[2]]
      const took = t.useTerrain.getState().mine({ cell, normal: [0, 0, -1], distance: 2 })
      return { took, cell, before: t.terrainSession.world.blockCs(...cell) }
    }, off)
    await sleep(600)
    const after = await page.evaluate(async (cell) => {
      const t = await import('/src/store/useTerrain.ts')
      const q = await import('/src/store/useQuarry.ts')
      const o = t.terrainSession.world.origin
      const key = `${o.x + BigInt(cell[0])},${o.y + BigInt(cell[1])},${o.z + BigInt(cell[2])},${t.terrainSession.plane}`
      return { gone: t.terrainSession.world.blockCs(...cell) === 0, floating: q.useQuarry.getState().drops.some((d) => d.key === key) || q.useQuarry.getState().landing.some((d) => d.key === key) }
    }, r.cell)
    seen.push({ took: r.took, ...after })
    await sleep(1900)
  }
  await sleep(9000)
  await page.evaluate(() => window.__clipHoldWall(false))
  await sleep(7000)
  const carried = await page.evaluate(async (kind) => { const t = await import('/src/store/useTerrain.ts'); return t.useTerrain.getState().inventory.counts[kind] ?? 0 }, kind) - before
  return { seen, carried }
}

/**
 * A placed block touched with nothing to loosen it (the Hammer owned, not in hand): it wiggles, stuck. Its wiggle
 * slowed twenty times (the scene's clock, window.__hammerAt, stepped 4 ms each 80 ms), with a still at its middle.
 * Returns whether it wiggled.
 */
async function wiggle(page, cell, still) {
  const t = await page.evaluate(async (off) => {
    const tr = await import('/src/store/useTerrain.ts')
    const fx = await import('/src/store/useLooseFx.ts')
    const [hx, hy, hz] = tr.offsetOf(tr.terrainSession, tr.headNow())
    tr.useTerrain.getState().mine({ cell: [hx + off[0], hy + off[1], hz + off[2]], normal: [0, 1, 0], distance: 2 })
    const show = fx.useLooseFx.getState().shows.find((x) => x.kind === 'stuck')
    if (show) window.__hammerAt = show.t
    return show ? show.t : null
  }, cell)
  if (t === null) return false
  for (let ms = 0; ms <= 470; ms += 4) {
    await page.evaluate((v) => { window.__hammerAt = v }, t + ms)
    await sleep(80)
    if (ms === 120 && still) await page.screenshot({ path: `${OUT}/${still}` })
  }
  await page.evaluate(() => { window.__hammerAt = null })
  await sleep(600)
  return true
}

const CLIPS = {
  async 'stuck-mossveil'(page) {
    // A placed Mossveil block in the floor ahead, below your eye so its moss top shows.
    await carve(page, [], [[0, -1, 2]], 4)
    await hand(page, 'bare')
    await ready(page)
    await page.screenshot({ path: `${OUT}/stuck-mossveil-still.png` })
    const ok = (await wiggle(page, [0, -1, 2], 'stuck-mossveil-mid.png')) && (await wiggle(page, [0, -1, 2], null))
    return { ok, what: 'A placed Mossveil block touched with no tool in hand, its wiggle slowed twenty times, twice: the shaking copy wears the block\'s own moss top and drip sides, exactly as the block shown (stills: stuck-mossveil-still.png at rest, stuck-mossveil-mid.png mid-wiggle).' }
  },
  async 'stuck-material'(page) {
    // A row of three placed Darkglass ahead at eye level: the row's own pieces, pointed at its ends, not cubes.
    await carve(page, [], [[-1, 0, 2], [0, 0, 2], [1, 0, 2]], 66)
    await hand(page, 'bare')
    await ready(page)
    await page.screenshot({ path: `${OUT}/stuck-material-still.png` })
    const ok = (await wiggle(page, [1, 0, 2], 'stuck-material-end-mid.png')) && (await wiggle(page, [0, 0, 2], 'stuck-material-middle-mid.png'))
    return { ok, what: 'A row of placed Darkglass touched with no tool in hand, the end piece then the middle one, wiggles slowed twenty times: the shaking piece is the one shown in that cell, in its own shape, not a cube (stills: stuck-material-still.png at rest, stuck-material-end-mid.png and stuck-material-middle-mid.png mid-wiggle).' }
  },
  async glow(page) {
    await carve(page)
    // No Hammer yet; an empty slot chosen. Then found, as picking it up does (store/hammerFind.ts collectHammer).
    await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      const db = await import('/src/lib/terrain/terrainDb.ts')
      const inv = t.useTerrain.getState().inventory
      const { hammer: _gone, ...rest } = inv
      t.useTerrain.setState({ inventory: { ...rest, hotbar: inv.hotbar.map((id) => (id === db.HAMMER_ID ? 0 : id)), slot: 8 } })
    })
    await ready(page)
    await page.evaluate(async () => { const h = await import('/src/store/hammerFind.ts'); h.collectHammer() })
    await sleep(1500)
    const at = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const db = await import('/src/lib/terrain/terrainDb.ts'); return t.useTerrain.getState().inventory.hotbar.indexOf(db.HAMMER_ID) })
    const lit = () => page.evaluate((i) => document.querySelector(`[data-hotbar-slot="${i}"]`)?.classList.contains('is-new') ?? false, at)
    const before = await lit()
    await page.screenshot({ path: `${OUT}/glow-on-a.png` })
    await sleep(1200)
    await page.screenshot({ path: `${OUT}/glow-on-b.png` })
    await sleep(2500)
    await page.locator(`[data-hotbar-slot="${at}"]`).tap()
    await sleep(1500)
    const picked = await lit()
    await page.screenshot({ path: `${OUT}/glow-picked.png` })
    await page.locator('[data-hotbar-slot="8"]').tap()
    await sleep(2000)
    const after = await lit()
    await page.screenshot({ path: `${OUT}/glow-after.png` })
    const ok = at >= 0 && before && !picked && !after
    return { ok, what: `The Hammer found (as picking it up does): its slot glows, a slow cyan halo in the slot's own cut shape, until it is tapped; then gone, and still gone after another slot is chosen (glow ${before ? 'on' : 'off'}, after the tap ${picked ? 'on' : 'off'}, after another slot ${after ? 'on' : 'off'}; stills glow-on-a.png, glow-on-b.png, glow-picked.png, glow-after.png).` }
  },
  async 'drop-block'(page) {
    const { seen, carried } = await threeHits(page, 3)
    const ok = seen.every((x) => x.took && x.gone) && seen.some((x) => x.floating) && carried === 3
    return { ok, what: `Three quick hits with the Hammer on placed blocks, at full speed: each swings (a different tilt each time), the block goes at the blow and floats where it was as a Quarry Charge drop, then flies to you and is carried with the charge's pickup sound (the wall clock held while the slow page draws the holes; ${seen.map((x) => (x.gone ? (x.floating ? 'floated' : 'gone') : 'stayed')).join(', ')}; ${carried} carried).` }
  },
  async 'drop-material'(page) {
    const { seen, carried } = await threeHits(page, 64)
    const ok = seen.every((x) => x.took && x.gone) && seen.some((x) => x.floating) && carried === 3
    return { ok, what: `The same on a placed material (Hullplate): each floats as a charge drop at the blow, flies to you and is carried with the pickup sound (the wall clock held while the slow page draws the holes; ${seen.map((x) => (x.gone ? (x.floating ? 'floated' : 'gone') : 'stayed')).join(', ')}; ${carried} carried).` }
  },
  async tilts(page) {
    await carve(page, [], [[0, 0, 2]])
    await hand(page, 'hammer')
    await ready(page)
    const names = []
    for (let n = 0; n < 3; n++) {
      // The swing alone, as a hit starts it (terrain/toolHit.ts startToolHit), slowed ten times: the game's clock
      // stepped 8 ms each 80 ms; the blow 2 ms each 80 ms. (A real hit takes the block at the blow in the game's own time; drop-block shows that.)
      const c = await page.evaluate(async () => {
        const h = await import('/src/terrain/toolHit.ts')
        const a = await import('/src/lib/blueprint/hammerAnim.ts')
        const clock = h.startToolHit(performance.now(), false, 'hammer')
        window.__hammerAt = clock.at
        return { at: clock.at, name: a.HAMMER_HIT_SWINGS[clock.variant].name }
      })
      names.push(c.name)
      // The blow itself (from the top of the arc to the block, 80 ms) forty times slower, so its lean shows.
      for (let ms = 0; ms <= 440; ms += ms >= 130 && ms < 240 ? 2 : 8) { await page.evaluate((t) => { window.__hammerAt = t }, c.at + ms); await sleep(80) }
      await page.evaluate(() => { window.__hammerAt = null })
      await sleep(900)
    }
    const ok = names.length === 3 && names[0] !== names[1] && names[1] !== names[2]
    return { ok, what: `Three Hammer swings in a row, slowed ten times (the blow forty): the Compiler's overhead smash arc, faster, each tilted its own way (${names.join('; ')}); the striking face leads every one onto the block, the hook trailing.` }
  },
  async fall(page) {
    await carve(page) // the floor under the cell it falls out of: two ahead in your head's row, its middle just under your eye
    await ready(page)
    const r = await slowFall(page, [0, 0, 2])
    const ok = (await got(page)) && r && !r.sink
    return { ok, what: `The Hammer falls out of a block ahead of you at eye height, slowed five times: it pops out, tumbles down and a little away onto the block below (rest ${r?.rest?.toFixed(2)}), then flies to you.` }
  },
  async hover(page) {
    await carve(page)
    await ready(page)
    const r = await slowFall(page, [0, 2, 3])
    const ok = (await got(page)) && r?.sink && !r.ground
    return { ok, what: `Taken from two above you and three ahead, nothing under it, slowed five times: it sinks part of the way down and away, hovers (rest ${r?.rest?.toFixed(2)}), then flies to you.` }
  },
  async land(page) {
    await carve(page, [[1, 0, 3]])
    await ready(page)
    const r = await slowFall(page, [1, 1, 3])
    const ok = (await got(page)) && r?.sink && r.ground
    return { ok, what: `Taken from one above and one aside, a block under it just above your eye, slowed five times: it sinks down and away and lies on that block, mostly behind its edge, then flies to you.` }
  },
  async 'smash-main'(page) {
    await carve(page)
    await ready(page)
    const seen = []
    for (const h of ['bare', 'hammer', 'bare', 'pod', 'bare', 'compiler', 'bare']) {
      await hand(page, h, h === 'compiler' ? ['compiler', 'pod'] : ['hammer', 'pod'])
      await sleep(1300)
      seen.push(`${h} ${(await smashShown(page)) ? 'SMASH' : '-'}`)
    }
    const ok = seen.every((x) => x.endsWith(x.startsWith('bare') ? '-' : 'SMASH'))
    return { ok, what: `MAIN: the hand changed bare, Hammer, bare, pod (LAUNCH), bare, Compiler, bare. SMASH shows only with a tool or the pod, in the same place; nothing else moves (${seen.join(', ')}).` }
  },
  async 'smash-ride'(page) {
    await carve(page)
    await hand(page, 'bare')
    await ready(page)
    // Boarded on a ride (as hud/__tests__/rideHud.test.tsx boards): the ride's own dock, its tools dimmed.
    await page.evaluate(async () => {
      const c = await import('/src/store/useCyberspace.ts')
      c.useCyberspace.setState({ transit: { previousId: 'e'.repeat(64), fromHeight: 3, plane: 0 } })
    })
    await sleep(2500)
    const seen = []
    // The ride's tunnel keeps a software-drawn page so busy that a call into it is now and then lost: asked again.
    const again = async (fn) => { for (let i = 0; ; i++) { try { return await fn() } catch (e) { if (i === 3) throw e; await sleep(700) } } }
    for (const h of ['bare', 'hammer', 'bare', 'pod', 'bare']) {
      await again(() => hand(page, h))
      await sleep(1300)
      seen.push(`${h} ${await again(() => page.evaluate(() => { const b = document.querySelector('.terrainview.is-riding .terrain-act--smash'); return b ? (getComputedStyle(b).visibility === 'visible' ? 'SMASH' : '-') : 'no ride dock' }))}`)
    }
    await again(() => page.evaluate(async () => { const c = await import('/src/store/useCyberspace.ts'); c.useCyberspace.setState({ transit: null }) }))
    const ok = seen.every((x) => x.endsWith(x.startsWith('bare') ? ' -' : 'SMASH'))
    return { ok, what: `On a ride: the dimmed SMASH (LAUNCH with the pod) follows the same rule, its place kept (${seen.join(', ')}).` }
  },
  async 'face-quick-hits'(page) {
    // A patch of placed blocks ahead, three wide, four high and three deep (as scripts/hammer-play-shots.mjs has it).
    const patch = []
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 2; y++) for (let z = 4; z <= 6; z++) patch.push([x, y, z])
    await carve(page, [], patch)
    await hand(page, 'hammer')
    await ready(page)
    const hits = []
    for (let n = 0; n < 3; n++) {
      // A quick hit on a placed block, slowed ten times: the game's clock stepped 8 ms each 80 ms.
      await page.evaluate(async () => {
        const hit = await import('/src/terrain/toolHit.ts')
        window.__hammerAt = null
        const off = hit.useToolHit.subscribe((s) => { if (s.clock.at !== null) { window.__hammerAt = s.clock.at; window.__clipHit = s.clock; off() } })
      })
      await page.touchscreen.tap(W / 2, H / 2)
      await sleep(200)
      const c = await page.evaluate(() => window.__clipHit)
      if (!c) { await page.evaluate(() => { window.__hammerAt = null }); continue }
      hits.push(c.variant)
      for (let ms = 0; ms <= 440; ms += 8) { await page.evaluate((t) => { window.__hammerAt = t }, c.at + ms); await sleep(80) }
      await page.evaluate(() => { window.__hammerAt = null; window.__clipHit = null })
      await sleep(900)
    }
    return { ok: hits.length > 0, what: `Quick hits on placed blocks with the Hammer, slowed ten times (swings ${hits.join(', ')} of overhead 0, from the right 1, from the left 2, rising 3): the striking face meets the block, the hook behind.` }
  },
  async 'face-smash'(page) {
    await carve(page, [[0, 0, 2], [0, 1, 2], [1, 0, 2], [-1, 0, 2], [0, 0, 3], [0, 1, 3]])
    await hand(page, 'hammer')
    await ready(page)
    // SMASH held on natural ground with the Hammer (7 s), the swing and the blow at the end (as holding the button does).
    await page.evaluate(async () => { const r = await import('/src/lib/blueprint/smashRun.ts'); r.holdSmash() })
    await sleep(500)
    const began = await page.evaluate(async () => { const h = await import('/src/terrain/smashHold.ts'); return h.useSmashHold.getState().since !== null })
    await sleep(9000)
    return { ok: began, what: 'SMASH held with the Hammer on natural ground: the charge, the swing over and down, the striking face meeting the block, the hook behind.' }
  },
}

const marks = {}
/** Errors thrown in the page of the clip being recorded. */
const pageErrors = []
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const [name, run] of Object.entries(CLIPS).filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').includes(n))) {
  const { ctx, page } = await open(browser)
  let r
  try { r = await run(page) } catch (e) { r = { ok: false, what: `${name}: ${e.message}` } }
  // Any error thrown in the page while it ran fails the clip, whatever it drew.
  if (pageErrors.length) { r.ok = false; r.what += ` (page errors: ${[...new Set(pageErrors)].join('; ')})` }
  pageErrors.length = 0
  const video = page.video()
  await ctx.close()
  const file = `${OUT}/${name}.webm`
  try { renameSync(await video.path(), file) } catch (e) { r.ok = false; r.what += ` (no clip: ${e.message})` }
  marks[name] = +mark.toFixed(2)
  lines.push(`${name}.webm: ${r.what}${r.ok ? '' : ' [CHECK FAILED]'}`)
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${name}.webm: ${r.what}`)
  if (!r.ok) failed++
}
await browser.close()
const { writeFileSync } = await import('node:fs')
writeFileSync(`${OUT}/clips.txt`, lines.join('\n') + '\n')
// Where each clip's case begins (seconds into it), for cutting the loading off.
writeFileSync(`${OUT}/marks.json`, JSON.stringify(marks, null, 2) + '\n')
console.log(failed ? `${failed} clips FAILED` : 'all clips ok')
process.exit(failed ? 1 : 0)
