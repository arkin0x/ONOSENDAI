/**
 * chip-fold-probe.mjs: the fold arrow's place under the lowest chip in the whole app (owner item 69, 2026-12-11:
 * "can we make the collapse chip (that hides every other chip) move as high up as it can while being on a row below
 * the lowest chip?"). At 390x844 and 1024x768 with a finger and 1440x900 with a mouse, in MAIN: few chips (CHAIN alone), many
 * (the line, a toast), the CHAIN chip's panel open, folded, unfolded again, then VIEW. Prints each item's box in the
 * stack (layout boxes, offsetTop, so a glide's translate does not count) and, with SHOTS=<dir>, saves the screen in
 * each state (TAG=<word> names them, default "probe"). ONLY=<size> runs one size.
 * Nothing reaches a relay: every socket is answered here, and no EVENT goes out.
 *
 * Usage: start the dev server (npx vite --port 5385), then node scripts/chip-fold-probe.mjs [http://localhost:5385/]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
const URL = process.argv[2] ?? 'http://localhost:5385/'
const SHOTS = process.env.SHOTS
const TAG = process.env.TAG ?? 'probe'
const sizes = [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '1024x768', w: 1024, h: 768, touch: true }, { name: '1440x900', w: 1440, h: 900, touch: false }].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
function measure() {
  const stack = document.querySelector('.instruments')
  if (!stack) return 'no stack'
  const all = [...stack.querySelectorAll(':scope > .instruments__group > *, :scope > *:not(.instruments__group), .statusrow > *, .explorer > .explorer__body')]
  const top = stack.getBoundingClientRect().top
  // Layout boxes: the stack's own items by offsetTop (a glide's translate left out), the row's chips and panels by their boxes.
  return all.map((e) => { const r = e.getBoundingClientRect(); const t = e.offsetParent === stack ? top + e.offsetTop : r.top; return `  ${String(e.className).slice(0, 44).padEnd(44)} t=${t.toFixed(0)} b=${(t + e.offsetHeight).toFixed(0)} h=${e.offsetHeight}` }).join('\n')
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of sizes) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForSelector('.compass-3d', { timeout: 90000 }).catch(() => {})
  await page.waitForTimeout(6000)
  const ready = () => page.evaluate(async () => {
    const h = await import('/src/store/useHyperspace.ts')
    h.useHyperspace.setState((s) => ({ sync: { ...s.sync, status: 'ready', loaded: 978896, total: 978896, error: null }, tipHeight: 978895 }))
    const t = await import('/src/tutorial/toast.ts'); t.dismissTutorialToast()
  })
  const state = async (what, fn, wait = 1500) => {
    await ready(); if (fn) await page.evaluate(fn); await page.waitForTimeout(wait)
    console.log(`== ${size.name} ${what}`); console.log(await page.evaluate(`(${measure.toString()})()`))
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${TAG}-${size.name}-${what}.png` })
  }
  await ready(); await page.waitForTimeout(7000)
  await state('few', null)
  await state('many', `(async () => { const t = await import('/src/store/useToast.ts'); t.useToast.getState().show({ label: 'STARRED', meta: 'Block 105', mark: 'star', sticky: true }); const h = await import('/src/store/useHyperspace.ts'); h.useHyperspace.setState({ destination: 105 }) })()`)
  await state('chain-open', `(async () => { const u = await import('/src/store/useChainUi.ts'); u.useChainUi.setState({ explorerOpen: true }) })()`)
  await state('folded', `(async () => { const u = await import('/src/store/useChainUi.ts'); u.useChainUi.setState({ explorerOpen: false }); const f = await import('/src/store/chipsFold.ts'); f.setChipsFolded(true) })()`, 2000)
  await state('unfolded-few', `(async () => { const f = await import('/src/store/chipsFold.ts'); f.setChipsFolded(false); const t = await import('/src/store/useToast.ts'); t.useToast.getState().dismiss(); const h = await import('/src/store/useHyperspace.ts'); h.useHyperspace.setState({ destination: null }) })()`, 4000)
  await page.evaluate(async () => { const v = await import('/src/store/viewToggle.ts'); v.pressView() }); await page.waitForTimeout(4000)
  await state('view-few', null)
  await ctx.close()
}
await browser.close()
