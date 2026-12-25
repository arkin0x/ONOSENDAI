/**
 * trail-follower-shots.mjs: trail followers drawn by the page's own engine on a busy route made here (hops held by the
 * page, as if read from people nearby; none signed, none sent), the kind's tile under TRAIL FOLLOWERS in the CODEX, and
 * the kind's card. LOCAL, a throwaway key; every socket is answered here, and nothing is sent anywhere.
 *
 *   node scripts/trail-follower-shots.mjs http://localhost:5341 <out dir> [tag]     (W=412 or W=1440 for one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'trail-follower', TAG = process.argv[4] ?? 'trail'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let wrong = 0
for (const size of [{ w: 412, h: 915, touch: true }, { w: 1440, h: 900, touch: false }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  const shot = async (n) => { await page.screenshot({ path: `${OUT}/${TAG}-${n}-${s}.png` }); console.log(s, n) }
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(6000)
  // A busy route just ahead of where the player stands: 32 hops from 9 gibsons one side to 9 the other, landing in one chunk.
  const drawn = await page.evaluate(async () => {
    const { setTrailSource } = await import('/src/lib/sprites/trailFollower.ts')
    const { spritesNear, viewWidth } = await import('/src/lib/sprites/index.ts')
    const S = window.__store.getState(), p = S.position, plane = S.headPlane
    const now = Math.floor(Date.now() / 1000)
    const hex = (i) => { let h = ''; for (let j = 0; j < 8; j++) h += ((Math.imul(i + 1, 2654435761) ^ Math.imul(j + 7, 40503)) >>> 0).toString(16).padStart(8, '0'); return h }
    const hops = Array.from({ length: 32 }, (_, i) => ({
      id: hex(i), pubkey: 'f'.repeat(64), plane, at: now - 600 - i * 60,
      from: { x: p.x - 9n, y: p.y + BigInt((i % 5) - 2) * 2n, z: p.z + 12n + BigInt((i % 3) - 1) * 3n },
      to: { x: p.x + 9n, y: p.y + BigInt((i % 7) - 3) * 2n, z: p.z + 12n + BigInt((i % 4) - 2) * 2n },
    }))
    setTrailSource(() => ({ version: 7, hops }))
    await new Promise((r) => setTimeout(r, 2500))
    const f = spritesNear({ at: p, plane, width: viewWidth(0) })
    return f.sprites.slice(0, f.count).filter((s) => s.kind === 'trail').length
  })
  console.log(s, 'followers drawn', drawn)
  if (!drawn) { wrong++; console.log(s, 'WRONG: no trail follower drawn') }
  await page.waitForTimeout(8000)
  const stats = await page.evaluate(() => { const st = window.__sprites?.stats; return st ? { state: st.state, count: st.count, sprites: st.sprites, lights: st.lights } : null })
  console.log(s, 'scene stats', JSON.stringify(stats))
  await shot('scene')
  await page.waitForTimeout(2000)
  await shot('scene-later')
  await page.evaluate(async () => { (await import('/src/store/spriteWatch.ts')).noteSpritesSeen(['trail'], Math.floor(Date.now() / 1000)) })
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
  await page.waitForTimeout(1500)
  await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'SPRITES')?.click())
  await page.waitForTimeout(1200)
  await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('TRAIL FOLLOWERS'))?.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(800)
  await shot('codex')
  const tile = await page.evaluate(() => { const h = [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('TRAIL FOLLOWERS')); return h?.parentElement?.querySelector('.codex__tile')?.textContent ?? null })
  console.log(s, 'tile', tile)
  if (!tile || !/Trail follower/.test(tile)) { wrong++; console.log(s, 'WRONG: no Trail follower tile') }
  await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
  await page.waitForTimeout(600)
  await page.evaluate(async () => (await import('/src/hud/spriteOffer.ts')).openSpriteCard('trail'))
  await page.waitForTimeout(1500)
  await shot('card')
  const card = await page.evaluate(() => document.querySelector('.spritecard')?.textContent ?? '')
  console.log(s, 'card', card.slice(0, 400))
  if (!/Trail follower/.test(card)) { wrong++; console.log(s, 'WRONG: no trail follower card') }
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} wrong` : 'trail followers drawn, listed and carded')
process.exit(wrong ? 1 : 0)
