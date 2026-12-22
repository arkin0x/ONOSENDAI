/**
 * saved-block-link-shots.mjs: "near block X" on a saved chunk's card, beside the map (owner, 2026-12-22), photographed
 * and measured at 360x740 and 390x844 with a finger and 1440x900 with a mouse: in the chunk ("You are here"), far from
 * it, far with a block of seven figures, and with no block to name yet. The chunks and the blocks are made up.
 *
 * Nothing reaches a relay: every request that is not local is refused, every socket is answered here, LOCAL is set
 * before load. Usage: start the dev server, then
 *   node scripts/saved-block-link-shots.mjs [http://localhost:5317/] [out dir] [after|before] [360x740,390x844,1440x900]
 * `before` photographs a build with the line under WHERE IT IS. Exits 1 when a check fails.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [URL_ = 'http://localhost:5317/', OUT = '/tmp/saved-block-link', TAG = 'after', only] = process.argv.slice(2)
const after = TAG === 'after'
mkdirSync(OUT, { recursive: true })
let bad = 0, last = null
const say = (ok, w) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} [${TAG}] ${w}`) }
const SIZES = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '360x740', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
].filter((s) => !only || only.split(',').includes(s.name))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const { name, ...opts } of SIZES) {
    const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' })
    await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
    await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: local'])) }) })
    const page = last = await ctx.newPage()
    page.on('pageerror', (e) => say(false, `${name} page error: ${e.message}`))
    const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
    await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:tutorial:off', '1'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
    const S = (fn, a) => page.evaluate(fn, a)
    const wait = (ms) => page.waitForTimeout(ms)
    await page.goto(URL_)
    await page.waitForFunction(() => !!window.__store && !!window.__hyper, null, { timeout: 120000 })
    await wait(9000)
    await S(async () => {
      const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
      nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
      ;(await import('/src/store/padMode.ts')).enterTerrainMode()
    })
    await wait(4000)
    const line = (status) => S((status) => { window.__hyper.store.setState({ tipHeight: 9999999, sync: { status, loaded: status === 'ready' ? 10000000 : 4500000, total: 10000000, error: null, source: 'relay' } }) }, status)
    // The chunk you are in and one far away, starred, a block near each.
    await S(async () => {
      const { chunkKey } = await import('/src/lib/terrain/coords.ts'), { starChunk } = await import('/src/store/starredChunks.ts')
      const st = await import('/src/lib/hyperspace/station.ts'), { getStopIndex } = await import('/src/store/useHyperspace.ts')
      const { position: at, plane } = window.__store.getState()
      const enc = (x, y, z, p) => { let c = BigInt(p); for (let i = 0n; i < 85n; i++) { c |= ((z >> i) & 1n) << (3n * i + 1n); c |= ((y >> i) & 1n) << (3n * i + 2n); c |= ((x >> i) & 1n) << (3n * i + 3n) } return c }
      const file = (height, p) => { const c = enc(p.x ^ 4096n, p.y, p.z, 1); st.insertStop(getStopIndex(), { height, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: 'cd'.repeat(32), coordExact: c, coordApprox: c }) }
      const card = { g: 'volcanic', k: 14, m: 11, r: [[42, 2, 0, 1], [7, 40, 3, 0], [1, 9000, 12, 1]], d: '07'.repeat(24) + '00'.repeat(8), v: 1795799000 }
      const star = (p) => { const key = chunkKey({ x: (p.x >> 5n) << 5n, y: (p.y >> 5n) << 5n, z: (p.z >> 5n) << 5n, plane }); starChunk(key, card); return key }
      const far = { x: at.x ^ (1n << 83n), y: at.y ^ (1n << 82n), z: at.z ^ (1n << 83n) }, long = { x: at.x ^ (1n << 82n), y: at.y ^ (1n << 80n), z: at.z }
      file(812345, at); file(845678, far); file(9999999, long)
      window.__cards = { here: star(at), far: star(far), seven: star(long) }
    })
    for (const [state, which, status, words] of [['here', 'here', 'ready', 'near block 812345'], ['far', 'far', 'ready', 'near block 845678'], ['far-seven-figures', 'seven', 'ready', 'near block 9999999'], ['far-no-block-yet', 'far', 'syncing', null]]) {
      await S(async (w) => { const u = await import('/src/terrain/savedChunksUi.ts'); u.closeSavedChunks(); u.openSavedChunks(window.__cards[w]) }, which)
      await wait(900)
      const read = () => {
        const of = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10) }
        const bolt = document.querySelector('.saved-near > svg')
        return { words: document.querySelector('.saved-near')?.textContent ?? null, near: of('.saved-near__words'), bolt: !!bolt && getComputedStyle(bolt).display !== 'none', dial: of('.saved-locator'), big: of('.saved-where__big'), side: of('.saved-where__side'), acts: of('.saved-actions--main') }
      }
      // The line's own sync has no relay here and puts its state back: set it until the card says it.
      let r = null
      for (let i = 0; i < 15; i++) { await line(status); await wait(300); r = await S(read); if (after ? r.words === words : words ? r.words === words : /syncing/.test(r.words ?? '')) break }
      const fits = !r.near || (r.near[2] <= r.side?.[2] + 0.5 && r.near[3] <= r.big[1] + 0.5 && r.near[1] >= r.dial[1] - 1)
      if (after) say(r.words === words && fits, `${name} ${state}: ${JSON.stringify(r)}`)
      else console.log(`     [before] ${name} ${state}: ${JSON.stringify(r)}`)
      await page.screenshot({ path: `${OUT}/${TAG}-${state}-${name}.png`, timeout: 120000 })
    }
    if (after) {
      // A finger just off the words opens the chip on that block; with a mouse the app holds the pointer, so there the element is pressed.
      await S(async () => { const u = await import('/src/terrain/savedChunksUi.ts'); u.openSavedChunks(window.__cards.here) }); await line('ready'); await wait(600); await line('ready'); await wait(200)
      const b = await page.locator('.saved-near__words').boundingBox()
      if (opts.hasTouch) await page.touchscreen.tap(b.x + b.width / 2, b.y - 6); else await page.locator('.saved-near').evaluate((e) => e.click())
      await wait(900)
      const o = await S(() => ({ saved: !!document.querySelector('.saved-modal'), scrub: window.__hyper.store.getState().scrubHeight }))
      say(!o.saved && o.scrub === 812345, `${name} a tap opens the chip on it: ${JSON.stringify(o)}`)
    }
    await ctx.close()
  }
} catch (e) { say(false, `stopped: ${e.stack}`); await last?.screenshot({ path: `${OUT}/${TAG}-stopped.png` }).catch(() => {}) } finally { await browser.close() }
process.exit(bad ? 1 : 0)
