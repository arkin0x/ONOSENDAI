/**
 * materials-codex-shots.mjs: the CODEX's GROUND with no material found, then with two. What is not found says nothing:
 * its tile is read whole, label and all, and must hold no name. LOCAL, a throwaway key; every socket is answered here.
 *
 *   node scripts/materials-codex-shots.mjs http://localhost:5341 <out dir> [tag]     (W=390 one size)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'materials-codex', TAG = process.argv[4] ?? 'codex'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let wrong = 0
for (const size of [{ w: 390, h: 844, touch: true }, { w: 1440, h: 900, touch: false }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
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
  const look = async (name, want) => {
    await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true))
    await page.waitForTimeout(1500)
    await page.evaluate(async () => (await import('/src/terrain/bagOpen.ts')).showTab('codex'))
    await page.waitForTimeout(1200)
    await page.evaluate(() => [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('MATERIALS'))?.scrollIntoView({ block: 'start' }))
    await page.waitForTimeout(800)
    await shot(name)
    const said = await page.evaluate(() => {
      const head = [...document.querySelectorAll('.codex__head')].find((e) => e.textContent.startsWith('MATERIALS'))
      const tiles = [...(head?.parentElement ?? document).querySelectorAll('.codex__tile')]
      return { head: head?.textContent, found: tiles.filter((t) => !t.classList.contains('is-dark')).map((t) => t.textContent), dark: [...new Set(tiles.filter((t) => t.classList.contains('is-dark')).map((t) => t.outerHTML))] }
    })
    console.log(s, name, JSON.stringify(said))
    if (said.found.length !== want) { wrong++; console.log(s, `WRONG: ${said.found.length} found, not ${want}`) }
    if (said.dark.some((t) => /hull|chrome|dark ?glass|strut|coil|thruster|lens|\b(6[4-9]|70)\b/i.test(t))) { wrong++; console.log(s, 'WRONG: a tile not found says what it is') }
    await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(false))
    await page.waitForTimeout(600)
  }
  await look('none', 0)
  await page.evaluate(async () => { const { noteMining } = await import('/src/store/miningStats.ts'); noteMining({ type: 'craft', kind: 64 }); noteMining({ type: 'craft', kind: 66 }) })
  await look('two', 2)
  await ctx.close()
}
await browser.close()
console.log(wrong ? `${wrong} wrong` : 'nothing said of what is not found')
process.exit(wrong ? 1 : 0)
