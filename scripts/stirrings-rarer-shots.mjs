/**
 * stirrings-rarer-shots.mjs: Stirrings are rarer (owner, 2026-12-25). Drawn by the page's own engine from held hops
 * made here and handed to it through lib/sprites/trailFollower.ts setTrailSource, so every rule of the page applies:
 * - alone: a player who has hopped all around here, with no one else's hops held: no Stirring;
 * - a route two other people travel, on a day it stirs, with many legs that roll one: exactly one drawn;
 * - your own trail: the rare one that follows a leg of this session's, behind you, and its card;
 * - the Stirring's card in white, blue and the rarest colour, and the CODEX's in the rarest colour seen.
 * None is signed or sent. LOCAL, a throwaway key; every socket is answered here, and nothing is sent anywhere.
 *
 *   node scripts/stirrings-rarer-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'stirrings-rarer', TAG = process.argv[4] ?? 'rarer'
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
  const trails = () => page.evaluate(() => {
    const s = window.__sprites?.stats
    return s ? { count: s.count, sprites: s.sprites, lights: s.lights } : null
  })

  for (const mode of ['alone', 'two', 'own']) {
    await page.evaluate((m) => window.__rarer.show(m), mode)
    await page.waitForTimeout(4500)
    const t = await trails()
    console.log(s, mode, JSON.stringify(t), mode === 'two' ? `rolled ${await page.evaluate(() => window.__rarer.rolled)}` : '')
    if (mode === 'alone' && t && t.lights > 0) { wrong++; console.log(s, 'WRONG: a Stirring drawn for a player alone') }
    if (mode !== 'alone' && (!t || t.sprites !== 1 || t.lights < 5)) { wrong++; console.log(s, `WRONG: ${mode} should draw exactly one Stirring`) }
    await shot(mode)
  }

  // The own trail's card: tap stands in through the offer, as a tap on it does.
  const ownColour = await page.evaluate(async () => {
    const { stirColourOf } = await import('/src/lib/sprites/stirring.ts')
    const c = stirColourOf(window.__rarer.ownColour).id
    const o = await import('/src/hud/spriteOffer.ts')
    o.offerSprite({ id: 'trail', family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: c, own: true } })
    o.openOfferedSprite()
    return c
  })
  await page.waitForTimeout(1500)
  await shot('card-own')
  const ownCard = await page.evaluate(() => document.querySelector('.spritecard')?.textContent ?? '')
  console.log(s, 'own card', ownColour, ownCard.slice(0, 400))
  if (!/This one follows your own trail\./.test(ownCard)) { wrong++; console.log(s, 'WRONG: the own trail card does not say so') }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  await page.evaluate(() => window.__rarer.show('none'))

  // Cards in white, blue and the rarest colour, each as tapped.
  for (const c of ['white', 'cyan', 'green']) {
    await page.evaluate(async (c) => {
      const o = await import('/src/hud/spriteOffer.ts')
      o.offerSprite({ id: 'trail', family: 'trail', kindId: 'lifeship', side: 'pale', hardness: 6, hue: 0, stir: { colour: c, own: false } })
      o.openOfferedSprite()
    }, c)
    await page.waitForTimeout(1500)
    await shot(`card-${c}`)
    const card = await page.evaluate(() => document.querySelector('.spritecard')?.textContent ?? '')
    console.log(s, 'card', c, card.slice(0, 500))
    const want = { white: 'White · the most common', cyan: 'Blue · uncommon, about 1 in 4', green: 'Green · the rarest, about 1 in 128' }[c]
    if (!card.includes(want) || /heard of other hops/.test(card)) { wrong++; console.log(s, `WRONG: the ${c} card`) }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
  }

  // The CODEX: Stirrings seen in white and gold, so it shows gold.
  await page.evaluate(async () => {
    const st = window.__store.getState()
    ;(await import('/src/store/stirColours.ts')).noteStirColour(st.identity.pubkey, 'gold')
    ;(await import('/src/store/spriteWatch.ts')).noteSpritesSeen(['trail'], Math.floor(Date.now() / 1000))
    ;(await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true)
  })
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'SPRITES')?.click())
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('TRAIL'))?.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(800)
  await shot('codex')
  if (shaderErrors.length) { wrong++; console.log(s, 'WRONG: shader errors'); for (const e of shaderErrors.slice(0, 4)) console.log(e) }
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} WRONG` : 'Stirrings rarer drawn')
process.exit(wrong ? 1 : 0)
