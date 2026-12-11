/**
 * fade-rings-shots.mjs: hidden audio's FADE START and FADE END rings while
 * placing (scene/AudioSphereGhost.tsx), with their cards up, at a few values,
 * at a phone's, a tablet's and a desktop's size. LOCAL, a fresh key, every
 * socket answered here and every other host blocked: nothing is signed for a
 * relay or published.
 *
 * Usage: start the dev server, then
 *   node scripts/fade-rings-shots.mjs [http://localhost:5291/] [out dir] [prefix]
 * Writes <prefix><case>-<size>.png for each case.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'

const URL = process.argv[2] ?? 'http://localhost:5291/'
const OUT = process.argv[3] ?? 'fade-rings-shots'
const PREFIX = process.argv[4] ?? ''
mkdirSync(OUT, { recursive: true })
const SIZES = [
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '1024x768', w: 1024, h: 768, touch: true },
  { name: '1440x900', w: 1440, h: 900, touch: false },
]
const ONLY = process.env.ONLY ?? null
// [case, card, height, FADE START, FADE END, camera elevation in degrees, camera distance in cells]:
// from above, the laid terrain behind the rings; from below, black space.
// The last, how many gibsons the build cursor is raised above the ground: open space for the last two.
const CASES = [
  ['terrain-start-3-end-6', 'fade', 4, 3, 6, 30, 22, 0],
  ['terrain-start-5-end-6', 'fadeend', 4, 5, 6, 30, 22, 0],
  ['terrain-start-8-end-14', 'fadeend', 4, 8, 14, 35, 40, 0],
  ['space-start-3-end-4', 'fade', 4, 3, 4, -12, 18, 40],
  ['space-start-6-end-12', 'fadeend', 4, 6, 12, -12, 30, 40],
]

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const size of SIZES.filter((s) => !ONLY || ONLY.split(',').includes(s.name))) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  page.on('crash', () => console.log(`${size.name} PAGE CRASHED`))
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log(`${size.name} navigated ${f.url()}`) })
  if (process.env.CONSOLE) page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 300)) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.waitForTimeout(500)
  // TERRAIN's field round you: a ground of white, orange and teal squares with pillars, as the owner's shots have.
  // Past the newcomer's tour, as hide-cards-probe does, then into TERRAIN.
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  console.log(size.name, 'entered', await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    return t.useTerrain.getState().active && !!t.terrainSession
  }))
  await page.waitForTimeout(2500)
  console.log(size.name, 'terrain', await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const s = t.terrainSession
    if (!s) return 'no field'
    const [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const c = [Math.floor(hx / 32), Math.floor(hy / 32), Math.floor(hz / 32)]
    const top = hy - 3
    const squares = [6, 5, 3, 4, 6, 5]
    let n = 0
    for (let cy = c[1] - 1; cy <= c[1]; cy++) for (let cz = c[2] - 2; cz <= c[2] + 2; cz++) for (let cx = c[0] - 2; cx <= c[0] + 2; cx++) {
      const slot = s.world.slotAt(cx, cy, cz, true)
      const b = new Uint8Array(32768)
      for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
        const X = 32 * cx + x, Y = 32 * cy + y, Z = 32 * cz + z
        let id = 0
        if (Y < top) id = 1
        else if (Y === top) id = squares[(((Math.floor((X - hx) / 4) % 6) + 6) % 6 + ((Math.floor((Z - hz) / 4) % 6) + 6) % 6) % 6]
        else if (Y <= top + 8 && (((X - hx) % 24) + 24) % 24 >= 18 && (((Z - hz) % 24) + 24) % 24 >= 18) id = (Math.floor((X - hx) / 24) + Math.floor((Z - hz) / 24)) % 2 ? 5 : 6
        b[x | (z << 5) | (y << 10)] = id
      }
      s.world.setBlocks(slot.key, b.slice(), b)
      s.surveyedKeys.add(slot.key)
      n++
    }
    s.version++
    return `${n} chunks`
  }))
  // Meshing 50 chunks under a software GL takes a while: wait for the meshes to be drawn.
  for (let i = 0; i < 45; i++) {
    await page.waitForTimeout(1000)
    if (await page.evaluate(() => { let v = 0; window.__scene?.traverse((o) => { if (o.name?.startsWith('terrain-chunk-') && o.name !== 'terrain-chunk-wall' && o.visible) v++ }); return v > 10 })) break
  }
  console.log(size.name, 'chunk meshes', await page.evaluate(async () => {
    let n = 0, v = 0
    window.__scene?.traverse((o) => { if (o.name?.startsWith('terrain-chunk-')) { n++; if (o.visible) v++ } })
    const t = await import('/src/store/useTerrain.ts')
    return `${v}/${n} session ${!!t.terrainSession} active ${t.useTerrain.getState().active}`
  }))
  // Placed from TERRAIN, as the owner does from its hotbar, the field round it drawn. HOP=1: from HOP's BUILD instead.
  if (process.env.HOP) {
    await page.evaluate(async () => { (await import('/src/store/padMode.ts')).leaveTerrain() })
    await page.waitForTimeout(4000)
  }
  // PLACED=1: no placing; five hidden sounds already in the world round you, Spatial Audio on (scene/AudioSpheres.tsx),
  // first on the ground among the blocks, then forty gibsons up in open space.
  if (process.env.PLACED) {
    // Out of the newcomer's tour: its prompt and step line are not what is being looked at.
    await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
    await page.waitForTimeout(1500)
    for (const [name, lift, elev, dist] of [['placed-terrain', 3, 35, 46], ['placed-space', 40, -14, 44]]) {
      await page.evaluate(async (lift) => {
        const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
        const me = cs.identity.pubkey
        const at = cs.cursor
        const hex = (n) => n.toString(16).padStart(64, '0')
        const spots = [[0, 0, 0, 3, 6], [11, 1, 5, 2, 5], [-9, 0, 10, 4, 7], [6, 2, -11, 2, 4], [-13, 1, -7, 3, 8]]
        const rows = {}
        spots.forEach(([dx, dy, dz, fade, fadeEnd], i) => {
          const id = hex(0xa0d10 + i)
          rows[id] = {
            eventId: id, inner: { id, pubkey: me, tags: [], kind: 1, created_at: 5, content: '' }, keyHex: hex(0xb0 + i), bagId: hex(0xc0 + i), lookupId: hex(0xd0 + i),
            author: hex(0xe0 + i), at: { x: at.x + BigInt(dx), y: at.y + BigInt(dy + lift), z: at.z + BigInt(dz) }, plane: cs.anchorPlane, height: 4, createdAt: 5, type: 'audio',
            audio: { title: `Sound ${i + 1}`, url: 'https://blossom.invalid/' + hex(i), mime: 'audio/mpeg', autoplay: true, loop: true, fade, fadeEnd },
          }
        })
        ;(await import('/src/store/useShards.ts')).useShards.setState({ discovered: rows })
        ;(await import('/src/store/useLayers.ts')).useLayers.getState().setLayer('spatialAudio', true)
      }, lift)
      await page.waitForTimeout(1500)
      await page.evaluate(([elev, dist]) => {
        // Aimed at the middle of the sounds' rings.
        const scene = window.__scene
        scene.onBeforeRender = (_r, _s, cam) => {
          const ps = []
          scene.traverse((o) => { if (o.name === 'fade-end-rings') ps.push(o.getWorldPosition(new o.position.constructor())) })
          if (!ps.length) return
          const at = ps.reduce((a, p) => a.add(p), new ps[0].constructor()).multiplyScalar(1 / ps.length)
          const e = elev * Math.PI / 180, a = 35 * Math.PI / 180
          cam.position.set(at.x + Math.cos(e) * Math.sin(a) * dist, at.y + Math.sin(e) * dist, at.z + Math.cos(e) * Math.cos(a) * dist)
          cam.lookAt(at.x, at.y, at.z)
          cam.updateMatrixWorld()
        }
      }, [elev, dist])
      await page.waitForTimeout(2500)
      console.log(size.name, name, 'ring groups', await page.evaluate(() => { let n = 0; window.__scene.traverse((o) => { if (/^fade-(start|end)-rings$/.test(o.name)) n++ }); return n }))
      await page.screenshot({ path: `${OUT}/${PREFIX}${name}-${size.name}.png`, timeout: 120000 })
    }
    await ctx.close()
    continue
  }
  if (process.env.HOP) await page.evaluate(async () => { const b = (await import('/src/store/useBuilder.ts')).useBuilder; if (!b.getState().active) b.getState().enter('build') })
  await page.waitForTimeout(800)
  await page.evaluate(async () => {
    const a = { title: 'Water', about: '', url: 'https://blossom.invalid/' + 'a'.repeat(64), mime: 'audio/mpeg', hash: 'a'.repeat(64), originalHash: '', size: 1000, keyHex: 'b'.repeat(64), nonceHex: 'c'.repeat(24), autoplay: true, loop: true, retrigger: 'once', walkOnly: false }
    ;(await import('/src/store/useShards.ts')).useShards.getState().startDeployAudio(a)
  })
  await page.waitForTimeout(1500)
  const ground = await page.evaluate(async () => { const c = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().cursor; return { x: String(c.x), y: String(c.y), z: String(c.z) } })
  for (const [name, card, height, start, end, elev, dist, lift] of CASES) {
    await page.evaluate(async ([height, start, end, ground, lift]) => {
      const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
      cs.setState({ cursor: { x: BigInt(ground.x), y: BigInt(ground.y) + BigInt(lift), z: BigInt(ground.z) }, placeAim: null })
      const sh = (await import('/src/store/useShards.ts')).useShards
      sh.setState({ deployHeightAuto: false })
      sh.getState().setDeployHeight(height)
      sh.getState().setDeployFadeEnd(end)
      sh.getState().setDeployFade(start)
    }, [height, start, end, ground, lift])
    await page.locator(`.dcards__tile[data-card="${card}"]`).click({ timeout: 3000 }).catch((e) => console.log('no tile', card, e.message))
    await page.waitForTimeout(1200)
    // The orbit camera held at this angle each frame, turned a little round so all three rings show.
    await page.evaluate(([elev, dist]) => {
      // The camera set just before each draw (the scene's onBeforeRender runs after every rig's frame), aimed at the
      // rings' centre: the sound's landing point (any of FadeRings' line loops sits there).
      const scene = window.__scene
      let found = null
      scene.onBeforeRender = (_r, _s, cam) => {
        let at = found?.parent ? found.getWorldPosition(new found.position.constructor()) : null
        // The rings' group by name (fade-end-rings), or before it had one, any of the old 96-point line loops.
        if (!at) scene.traverse((o) => { if (!at && (o.name === 'fade-end-rings' || (o.type === 'LineLoop' && o.geometry?.attributes?.position?.count === 96 && o.parent?.visible !== false))) { found = o; at = o.getWorldPosition(new o.position.constructor()) } })
        if (!at) return
        const e = elev * Math.PI / 180, a = 35 * Math.PI / 180
        cam.position.set(at.x + Math.cos(e) * Math.sin(a) * dist, at.y + Math.sin(e) * dist, at.z + Math.cos(e) * Math.cos(a) * dist)
        cam.lookAt(at.x, at.y, at.z)
        cam.updateMatrixWorld()
      }
    }, [elev, dist])
    await page.waitForTimeout(1500)
    const shown = await page.evaluate(() => [...document.querySelectorAll('.dcard__typed')].map((b) => b.textContent).join(' / '))
    console.log(size.name, name, 'cards show', shown)
    await page.screenshot({ path: `${OUT}/${PREFIX}${name}-${size.name}.png`, timeout: 120000 })
  }
  await ctx.close()
}
await browser.close()
