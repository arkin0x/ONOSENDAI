/**
 * flare-fog-shots.mjs: a flare's fog and static seen from inside it, from a
 * few blocks away and from far off (owner, 2026-12-11: "the fog/static is
 * way too strong", "the static should have no hard edges anywhere"), at
 * 1440x900 and 390x844, in LOCAL with a throwaway key; nothing reaches a
 * relay. Someone's Gibsonite flare (the static) and a Glowcore one, made
 * here at 8 bits and fed to the page.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/flare-fog-shots.mjs http://localhost:5317 <out dir> <prefix>
 */
import { chromium } from 'playwright'
import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5317'
const OUT = process.argv[3] ?? 'flare-fog-shots'
const PREFIX = process.argv[4] ?? 'after'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const SIZES = [{ name: 'phone', w: 390, h: 844, touch: true }, { name: 'desktop', w: 1440, h: 900, touch: false }].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)
const BITS = 8
const lz = (hex) => { let n = 0; for (const c of hex) { const v = parseInt(c, 16); if (v === 0) { n += 4; continue } n += Math.clz32(v) - 28; break } return n }
function mined(t, sk) {
  const pubkey = getPublicKey(sk)
  for (let n = 0; ; n++) {
    const e = { ...t, pubkey, tags: [...t.tags, ['nonce', String(n), String(BITS)]] }
    if (lz(getEventHash(e)) >= BITS) return finalizeEvent({ kind: e.kind, created_at: e.created_at, content: e.content, tags: e.tags }, sk)
  }
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultNavigationTimeout(120_000)
  // A loaded machine draws slowly in software GL: a shot may take a while.
  page.setDefaultTimeout(120_000)
  const sk0 = generateSecretKey(); const pk = getPublicKey(sk0); const ns = nip19.nsecEncode(sk0)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${BASE}/`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
  })
  await page.evaluate(async (bits) => { (await import('/src/store/useFlares.ts')).setFlareBitsForTest(bits) }, BITS)
  for (const [name, block] of [['gibsonite', 43], ['glowcore', 42]]) {
    const sk = generateSecretKey()
    const t = await page.evaluate(async (block) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
      const fe = await import('/src/lib/flare/flareEvent.ts')
      const a = cs.anchor
      return fe.flareTemplate({ at: { x: a.x + 300n, y: a.y, z: a.z }, plane: cs.anchorPlane, block, chainId: 'c'.repeat(64), createdAt: Math.floor(Date.now() / 1000) - 5 })
    }, block)
    const ev = mined(t, sk)
    await page.evaluate(async (ev) => (await import('/src/store/useFlares.ts')).takeFlareEvent(ev), ev)
    // Inside (at its foot, looking level), a few blocks off, and far.
    for (const [where, dx, dy, scale] of [['inside', 0, 2, 0], ['near', -8, 3, 0], ['far', -160, 40, 3]]) {
      await page.evaluate(async ([pub, dx, dy, scale]) => {
        const f = (await import('/src/store/useFlares.ts')).useFlares.getState().live.find((x) => x.pubkey === pub)
        const m = await import('/src/store/useCyberspace.ts')
        m.useCyberspace.getState().viewAt({ x: f.at.x + BigInt(dx), y: f.at.y + BigInt(dy), z: f.at.z }, f.plane, 'FLARE', scale)
        const q = m.useCyberspace.getState().view.clone().setFromAxisAngle({ x: 1, y: 0, z: 0 }, -0.12)
        m.useCyberspace.setState({ view: q })
      }, [ev.pubkey, dx, dy, scale])
      await page.waitForTimeout(4000)
      await page.screenshot({ path: `${OUT}/${PREFIX}-${name}-${where}-${size.w}x${size.h}.png` })
    }
    const out = finalizeEvent(await page.evaluate(async () => (await import('/src/lib/flare/flareEvent.ts')).outTemplate(Math.floor(Date.now() / 1000))), sk)
    await page.evaluate(async (ev) => (await import('/src/store/useFlares.ts')).takeFlareEvent(ev), out)
    await page.waitForTimeout(500)
  }
  await ctx.close()
}
await browser.close()
console.log('DONE')
