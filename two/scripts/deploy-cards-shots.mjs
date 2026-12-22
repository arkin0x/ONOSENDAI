/**
 * deploy-cards-shots.mjs: the deploy bar's cards (hud/DeployBar.tsx,
 * hud/deploy/) in every mode a browser can line up, at a phone's size and a
 * desktop's. LOCAL, a fresh key, every socket answered here and every other
 * host blocked: nothing is signed for a relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/deploy-cards-shots.mjs [http://localhost:5288/] [out dir]
 * Writes <mode>-<size>.png for each mode.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5288/'
const OUT = process.argv[3] ?? 'deploy-cards-shots'
mkdirSync(OUT, { recursive: true })
// The owner's phone, phones with Safari's toolbars showing (what is left visible),
// the iPhone SE, and laptops: the bar takes what the dock allows (35% of the height).
const SIZES = [
  { name: '412x915', w: 412, h: 915, touch: true },
  { name: '390x664', w: 390, h: 664, touch: true, short: true },
  { name: '375x667', w: 375, h: 667, touch: true, short: true },
  { name: '1366x650', w: 1366, h: 650, touch: false, short: true },
  { name: '1280x800', w: 1280, h: 800, touch: false },
]
// On the short screens, the modes with the most in a card.
const SHORT = new Set(['shard', 'shard-bag', 'message-riddle', 'door', 'audio', 'hosaka', 'aim', 'room-in', 'room-out'])
const ONLY = process.env.ONLY ?? null

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES.filter((s) => !ONLY || ONLY.split(',').includes(s.name))) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.waitForTimeout(500)

  // A small tower in the workshop, to deploy.
  const tower = await page.evaluate(async () => {
    const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
    const quad = (x0, y0, x1, y1, z, col, vs, fs) => { const i = vs.length; vs.push({ p: [x0, y0, z], c: col }, { p: [x1, y0, z], c: col }, { p: [x1, y1, z], c: col }, { p: [x0, y1, z], c: col }); fs.push([i, i + 1, i + 2], [i, i + 2, i + 3]) }
    const tv = [], tf = []
    for (let k = 0; k < 6; k++) { quad(-2, k * 2, 2, k * 2 + 2, 2, [0.1, 0.9, 1], tv, tf); quad(-2, k * 2, 2, k * 2 + 2, -2, [0.2, 1, 0.6], tv, tf) }
    const t = { id: 'tower', name: 'Signal tower', unit: 0, extent: 16, mode: 'solid', vertices: tv, faces: tf, up: false, spin: 0 }
    ws.setState({ shards: [t, ...ws.getState().shards] })
    return t
  })

  const enterBuild = async () => {
    await page.evaluate(async () => { const b = (await import('/src/store/useBuilder.ts')).useBuilder; if (!b.getState().active) b.getState().enter('build') })
    await page.waitForTimeout(700)
  }
  const cancel = async () => {
    await page.evaluate(async () => { const sh = (await import('/src/store/useShards.ts')).useShards; sh.setState({ deployAsk: null, deployStatus: 'idle' }); sh.getState().cancelDeploy?.(false) })
    await page.waitForTimeout(500)
  }
  const flipTo = async (card) => {
    if (!card) return
    const tile = page.locator(`.dcards__tile[data-card="${card}"]`)
    await tile.click({ timeout: 2000 }).catch((e) => console.log('no tile', card, e.message))
    await page.waitForTimeout(700)
  }
  const shoot = async (mode, card, after) => {
    await page.waitForTimeout(1200)
    await flipTo(card)
    if (after) { await page.evaluate(after); await page.waitForTimeout(600) }
    await page.waitForTimeout(900)
    const bar = page.locator('.deploybar').first()
    if (!(await bar.count())) { console.log(size.name, mode, 'NO BAR'); return }
    const box = await bar.boundingBox()
    // Nothing on the card in view covers anything: its controls start below its name, value and foot, and inside the card.
    const fit = await page.evaluate(() => {
      const card = document.querySelector('.dcard.is-current')
      if (!card) return 'no card'
      const r = (q) => card.querySelector(q)?.getBoundingClientRect()
      const cardBox = card.getBoundingClientRect()
      const c = r('.dcard__controls') ?? { top: cardBox.bottom, bottom: cardBox.bottom }
      const above = ['.dcard__head', '.dcard__value', '.dcard__foot', '.dcard__art'].map(r).filter(Boolean)
      const overlap = above.some((b) => b.bottom > c.top + 0.5)
      const clipped = c.bottom > cardBox.bottom + 0.5
      return overlap ? 'OVERLAP' : clipped ? 'CLIPPED' : 'ok'
    })
    console.log(size.name, mode, 'bar', Math.round(box.width), 'x', Math.round(box.height), 'card', fit)
    await page.screenshot({ path: `${OUT}/${mode}-${size.name}.png` })
    await bar.screenshot({ path: `${OUT}/bar-${mode}-${size.name}.png` })
  }
  // The workshop's own load can land after ours: the tower is put back before each mode.
  const ensureTower = async () => {
    await page.evaluate(async (t) => {
      const ws = (await import('/src/store/useWorkshop.ts')).useWorkshop
      if (!ws.getState().shards.some((s) => s.id === 'tower')) ws.setState({ shards: [t, ...ws.getState().shards] })
    }, tower)
  }
  const run = async (mode, fn, card, after) => {
    if (size.short && !SHORT.has(mode)) return
    if (process.env.MODES && !process.env.MODES.split(',').includes(mode)) return
    try { await ensureTower(); await enterBuild(); await page.evaluate(fn); await shoot(mode, card, after) } catch (e) { console.log(size.name, mode, 'failed', e.message) }
    await cancel()
  }

  await run('shard', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployShard('tower') })
  await run('shard-height', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployShard('tower') }, 'height')
  await run('shard-walk', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployShard('tower') }, 'walk')
  await run('shard-bag', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployShard('tower') }, 'bag')
  await run('message', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployMessage('Meet me at the black sun.') }, 'height')
  await run('message-sector', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployMessage('Meet me at the black sun.') }, 'sectorhint')
  await run('message-riddle', async () => { const sh = (await import('/src/store/useShards.ts')).useShards; sh.getState().startDeployMessage('Meet me at the black sun.'); sh.getState().setDeployBag({ riddle: 'Under the third arch' }) }, 'riddle')
  await run('key', async () => { const { forgeKey } = await import('/src/lib/chests.ts'); (await import('/src/store/useShards.ts')).useShards.getState().startDeployKey(forgeKey('Brass key')) })
  await run('seed', async () => {
    const { TUTORIAL_DNA } = await import('/src/tutorial/dna.ts')
    ;(await import('/src/store/useShards.ts')).useShards.getState().startDeploySeed({ text: TUTORIAL_DNA.text, caps: TUTORIAL_DNA.caps, scale: 0, title: '' })
  }, 'turn')
  await run('chest', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startPlaceChest({ name: 'Cache', lock: null, requires: '', contents: [] }) })
  await run('door', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startPlaceDoor() })
  await run('door-model', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startPlaceDoor() }, 'model')
  const audio = async () => {
    const a = { title: 'Hum', about: '', url: 'https://blossom.invalid/' + 'a'.repeat(64), mime: 'audio/mpeg', hash: 'a'.repeat(64), originalHash: '', size: 1000, keyHex: 'b'.repeat(64), nonceHex: 'c'.repeat(24), autoplay: true, loop: true, retrigger: 'once', walkOnly: false }
    ;(await import('/src/store/useShards.ts')).useShards.getState().startDeployAudio(a)
  }
  await run('audio', audio)
  await run('audio-repeat', audio, 'repeat')
  await run('aim', async () => { (await import('/src/store/useShards.ts')).useShards.getState().startDeployIntoChest({ name: 'Cache', lock: null, requires: '', contents: [{ kind: 'shard', shardId: 'tower' }] }, 0) }, 'scale')
  await run('hosaka', async () => {
    const sh = (await import('/src/store/useShards.ts')).useShards
    sh.getState().startDeployMessage('Deep secret.')
    sh.setState({ deployHeightAuto: false })
    sh.getState().setDeployHeight(24)
    sh.setState({ deployAsk: { sats: 21, seconds: 140 } })
  }, 'height')
  await run('deep', async () => { const sh = (await import('/src/store/useShards.ts')).useShards; sh.getState().startDeployShard('tower'); sh.setState({ deployHeightAuto: false }); sh.getState().setDeployHeight(22) }, 'height')
  await run('working', async () => { const sh = (await import('/src/store/useShards.ts')).useShards; sh.getState().startDeployShard('tower'); sh.setState({ deployStatus: 'working', deployNote: 'sealing the bag' }) }, 'height')

  // A door of our own (LOCAL), then a message inside its room: SEALED IN ROOM, then NOT SEALED - OUTSIDE.
  try {
    await enterBuild()
    await page.evaluate(async () => {
      const sh = (await import('/src/store/useShards.ts')).useShards
      const { forgeKey } = await import('/src/lib/chests.ts')
      const lock = forgeKey('Silver key')
      sh.getState().startPlaceDoor()
      sh.setState({ deployHeightAuto: false })
      sh.getState().setDeployHeight(6)
      sh.getState().placeChest()
      await sh.getState().sealPlacedChest({ name: 'Vault', lock: { pubkey: lock.itemPubkey, label: 'Silver key' }, requires: 'the Silver key', contents: [] })
      sh.getState().cancelDeploy?.(false)
      sh.setState({ deployInto: null })
    })
    await page.waitForTimeout(1500)
  } catch (e) { console.log(size.name, 'door seal failed', e.message) }
  await run('room-in', async () => { const sh = (await import('/src/store/useShards.ts')).useShards; sh.getState().startDeployMessage('For whoever gets in'); sh.getState().setDeployHeight(6) })
  await run('room-out', async () => { const sh = (await import('/src/store/useShards.ts')).useShards; sh.getState().startDeployMessage('For whoever gets in'); sh.getState().setDeployHeight(6) }, null, async () => {
    const b = [...document.querySelectorAll('.deploybar button')].find((x) => x.textContent?.includes('SEALED IN ROOM'))
    b?.click()
  })
  await run('room-bag', async () => { const sh = (await import('/src/store/useShards.ts')).useShards; sh.getState().startDeployMessage('For whoever gets in'); sh.getState().setDeployHeight(6) }, 'contents')
  await ctx.close()
}
await browser.close()
