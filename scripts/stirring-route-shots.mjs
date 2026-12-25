/**
 * stirring-route-shots.mjs: ROUTE on a Stirring's card, as on every other sprite card. Drawn by the page's own engine
 * from held hops made here and handed to it through lib/sprites/trailFollower.ts setTrailSource:
 * - a route two other people travel, on a day it stirs: one Stirring drawn, and the card of that one as tapped, ROUTE lit;
 * - ROUTE: the card closes and the view shows the run it crawls along and back, traced, and where it is now;
 * - the card from the CODEX (no one Stirring tapped): ROUTE dimmed.
 * None is signed or sent. LOCAL, a throwaway key; every socket is answered here, and nothing is sent anywhere.
 *
 *   node scripts/stirring-route-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'stirring-route', TAG = process.argv[4] ?? 'route'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let wrong = 0
for (const size of [{ w: 412, h: 915, touch: true }, { w: 1440, h: 900, touch: false }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
  const s = `${size.w}x${size.h}`
  const wide = size.w > 800
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  const shaderErrors = []
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  page.on('console', (m) => { const t = m.text(); if (/Shader Error|WebGLProgram|ERROR: 0:/.test(t)) shaderErrors.push(t.slice(0, 600)) })
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (n, clip) => { await page.screenshot({ path: `${OUT}/${TAG}-${n}-${s}.png`, ...(clip ? { clip } : {}) }); console.log(s, n) }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.waitForTimeout(4000)
  // The tutorial's reminder away, so the lights have the screen.
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'LATER')?.click())
  await page.waitForTimeout(800)

  // Stirrings made here: `S.set(list)`, each { colour, ahead, px, py, len, at } with its leg's middle `ahead` cells in
  // front of the camera at (px, py) from the middle of the screen, running `len` gibsons along the view's right (and a
  // little up), `at` the share of its way out it has crawled at the frozen wall time S.wall.

  // `R.show(mode)`: the held hops for one picture, around where you stand. Legs run along the view's right, so the
  // crawl crosses the screen; the wall clock is held where the drawn one's head is near the end of its leg.
  await page.evaluate(async () => {
    const T = await import('/src/lib/sprites/trailFollower.ts')
    // A made-up event id per name (FNV-1a, eight ways): any 64 hex will do, its genome is hashed from it.
    const idOf = (s) => Array.from({ length: 8 }, (_, k) => { let h = 0x811c9dc5 ^ k; for (const c of `${k}|${s}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; return h.toString(16).padStart(8, '0') }).join('')
    await import('/src/scene/Sprites.tsx')
    const st = window.__store.getState()
    const me = st.identity.pubkey
    const at = st.position
    const A = { x: 0, y: 1, z: 2 }
    // A leg whose middle shows at (px, py) from the middle of the screen, `ahead` gibsons out, `len` long along the
    // view's right and a little up: the field's own cells from the camera, then whole gibsons from where you stand.
    const spot = (px, py, ahead, len, rise = 0.12) => {
      const axes = st.axes()
      const mesh = window.__scene.getObjectByName('sprite-lights')
      mesh.updateWorldMatrix(true, false)
      const inv = mesh.matrixWorld.clone().invert().elements
      const c = window.__camera; c.updateMatrixWorld()
      const m = c.matrixWorld.elements, fpx = (innerHeight / 2) * c.projectionMatrix.elements[5]
      const x = (px / fpx) * ahead, y = (-py / fpx) * ahead
      const w = [0, 1, 2].map((q) => m[12 + q] + m[q] * x + m[4 + q] * y - m[8 + q] * ahead)
      const l = [0, 1, 2].map((r) => inv[r] * w[0] + inv[4 + r] * w[1] + inv[8 + r] * w[2] + inv[12 + r])
      const off = [0, 0, 0], vec = [0, 0, 0]
      ;[axes.right, axes.up, axes.out].forEach((a, j) => { off[A[a.axis]] = Math.round(l[j] * a.dir) })
      vec[A[axes.right.axis]] += axes.right.dir * len
      vec[A[axes.up.axis]] += axes.up.dir * Math.round(len * rise)
      const p = (k) => ({ x: at.x + BigInt(off[0] + Math.round(vec[0] * k)), y: at.y + BigInt(off[1] + Math.round(vec[1] * k)), z: at.z + BigInt(off[2] + Math.round(vec[2] * k)) })
      return { from: p(-0.5), to: p(0.5) }
    }
    const where = (wide) => wide ? spot(0, -200, 20, 40) : spot(0, -150, 22, 40)
    const leg = (id, who, g, atS) => ({ id, pubkey: who, from: g.from, to: g.to, plane: st.headPlane, at: atS })
    const R = window.__rarer = { wall: 0, version: 100, wide: innerWidth > 800 }
    window.__sprites.wallMs = () => R.wall
    const nowS = Math.floor(Date.now() / 1000)
    // The wall clock held where the drawn one is half way along its run out.
    const holdAt = (f) => {
      const g = Math.floor(0.5 * (f.stir.ticks - 1))
      R.wall = g * f.stir.tickMs - f.stir.phaseMs + Math.round(f.stir.tickMs * 0.55)
      while (R.wall < 1e9) R.wall += f.stir.cycle * f.stir.tickMs
    }
    const far = { x: at.x + 1_000_000n, y: at.y, z: at.z }
    // Legs moved by whole gibsons so that the middle of the drawn one's crawl is the leg's middle (where it shows).
    const centred = (hops, f) => {
      const mid = (k) => (BigInt(Math.round((f.stir.a[k] + f.stir.b[k]) / 2)))
      const h = hops[0], want = [(h.from.x + h.to.x) / 2n, (h.from.y + h.to.y) / 2n, (h.from.z + h.to.z) / 2n]
      const d = [want[0] - (f.bx + mid(0)), want[1] - (f.by + mid(1)), want[2] - (f.bz + mid(2))]
      const mv = (p) => ({ x: p.x + d[0], y: p.y + d[1], z: p.z + d[2] })
      return hops.map((x) => ({ ...x, from: mv(x.from), to: mv(x.to) }))
    }
    R.show = (mode) => {
      let held
      if (mode === 'alone') {
        // You, hopping all around here for an hour: a busy route of your own, many times over.
        const g = where(R.wide)
        const mine = Array.from({ length: 300 }, (_, i) => leg(idOf(`me ${i}`), me, g, nowS - 3000 + i * 10))
        held = { version: ++R.version, hops: mine, nowS, me, clear: [{ at, plane: st.headPlane }], own: null }
        R.wall = 5_000_000
      } else if (mode === 'two') {
        // Ann and Bob, many legs into the same chunk; a day it stirs; you loaded in far from here.
        const ann = 'a'.repeat(64), bob = 'b'.repeat(64)
        const g = where(R.wide)
        let hops = Array.from({ length: 120 }, (_, i) => leg(idOf(`two ${i}`), i % 2 ? ann : bob, g, nowS - 600))
        const stirDay = (hs) => { let d = T.trailDay(nowS); while (!T.trailRouteStirs(T.trailRouteKey(hs[0]), d)) d++; return d }
        let ask = { nowS: stirDay(hops) * 86400 + 3600, me }
        hops = centred(hops, T.trailFollowersOf(hops, ask)[0])
        ask = { nowS: stirDay(hops) * 86400 + 3600, me }
        const all = T.trailFollowersOf(hops, ask)
        held = { version: ++R.version, hops, nowS: ask.nowS, me, clear: [{ at: far, plane: st.headPlane }], own: null }
        if (all[0]) holdAt(all[0])
        R.rolled = all.length
        R.drawn = all[0] ? { id: all[0].id, digest: all[0].digest[30] } : null
      } else if (mode === 'own') {
        // Your own trail: a leg of this session's behind you (to your left), followed by chance.
        let own = leg(idOf('own trail'), me, where(R.wide), nowS - 120)
        own = centred([own], T.trailOwnFollowerOf(own))[0]
        const f = T.trailOwnFollowerOf(own)
        held = { version: ++R.version, hops: [], nowS, me, clear: [{ at: far, plane: st.headPlane }], own }
        holdAt(f)
        R.ownColour = f.digest[30]
      } else held = { version: ++R.version, hops: [], nowS, me, clear: [], own: null }
      T.setTrailSource(() => held)
    }
  })
  await page.evaluate(() => window.__rarer.show('two'))
  await page.waitForTimeout(4500)
  const drawn = await page.evaluate(() => window.__rarer.drawn)
  const t = await page.evaluate(() => { const s = window.__sprites?.stats; return s ? { sprites: s.sprites, lights: s.lights } : null })
  console.log(s, 'two', JSON.stringify(t), JSON.stringify(drawn))
  if (!drawn || !t || t.sprites !== 1) { wrong++; console.log(s, 'WRONG: one Stirring should be drawn') }
  await shot('scene')

  // The card of the one drawn, as a tap on it opens it (scene/Sprites.tsx offerTapped).
  await page.evaluate(async (d) => {
    const { stirColourOf } = await import('/src/lib/sprites/stirring.ts')
    const o = await import('/src/hud/spriteOffer.ts')
    o.offerSprite({ id: 'trail', family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: stirColourOf(d.digest).id, own: false, id: d.id } })
    o.openOfferedSprite()
  }, drawn)
  await page.waitForTimeout(1500)
  await shot('card')
  const btn = () => page.evaluate(() => { const b = document.querySelector('.spritecard .spritecard__route'); return b ? { on: !b.disabled, text: b.textContent.trim(), w: Math.round(b.getBoundingClientRect().width), card: Math.round(document.querySelector('.spritecard__acts').getBoundingClientRect().width) } : null })
  const b1 = await btn()
  console.log(s, 'card ROUTE', JSON.stringify(b1))
  if (!b1 || !b1.on || b1.text !== 'ROUTE' || b1.w < b1.card - 2) { wrong++; console.log(s, 'WRONG: the tapped card should have ROUTE, lit, the full row') }

  await page.click('.spritecard .spritecard__route')
  await page.waitForTimeout(3500)
  const after = await page.evaluate(async () => {
    const f = (await import('/src/store/spriteFollow.ts')).useSpriteFollow.getState()
    const c = window.__store.getState()
    return { card: !!document.querySelector('.spritecard'), route: f.route ? Array.from(f.route.points ?? []).length : 0, follow: f.follow?.label ?? null, focus: c.focus?.label ?? null, scale: c.scaleExp }
  })
  console.log(s, 'after ROUTE', JSON.stringify(after))
  if (after.card || !after.route || after.follow !== 'STIRRING ROUTE') { wrong++; console.log(s, 'WRONG: ROUTE should close the card and show its route') }
  // Its run is a few dozen gibsons here: fitted close up, not from its class's far zooms.
  if (after.scale > 3) { wrong++; console.log(s, `WRONG: ROUTE zoomed out to 2^${after.scale} for a short run`) }
  // The tutorial's reminder away again, so the route has the screen.
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'LATER')?.click())
  await page.waitForTimeout(600)
  await shot('route')
  // A moment on: the one followed has crawled on along it.
  await page.evaluate(() => { window.__rarer.wall += 6000 })
  await page.waitForTimeout(2500)
  await shot('route-later')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1200)

  // From the CODEX: the kind's card, no one Stirring to show, so ROUTE dimmed.
  await page.evaluate(async () => {
    const { TRAIL_SEEN_ID } = await import('/src/lib/sprites/constants.ts')
    ;(await import('/src/hud/spriteOffer.ts')).openSpriteCard(TRAIL_SEEN_ID)
  })
  await page.waitForTimeout(1500)
  await shot('card-codex')
  const b2 = await btn()
  console.log(s, 'codex card ROUTE', JSON.stringify(b2))
  if (!b2 || b2.on) { wrong++; console.log(s, 'WRONG: the CODEX card should show ROUTE dimmed') }
  if (shaderErrors.length) { wrong++; console.log(s, 'WRONG: shader errors'); for (const e of shaderErrors.slice(0, 4)) console.log(e) }
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} WRONG` : 'Stirring route drawn')
process.exit(wrong ? 1 : 0)
