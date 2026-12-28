/**
 * tv-moss-facing-shots.mjs: Cyberspace TV drawing an avatar walking on a Mossweave wall and on a Mossweave ceiling
 * (PR #1654), at a phone's size and a desktop's, in LOCAL with a throwaway key. Nothing reaches a relay: every other
 * host is aborted, every socket is answered here (REQ gets EOSE), and the run fails if the page sends any EVENT.
 *
 * No tape: TV's state is set by hand. One chunk of blocks made here (a stone floor, a Mossweave wall and a Mossweave
 * ceiling), meshed by the page's own blocks worker, handed to TV as a TERRAIN shot's drawn chunk and voxels; one
 * avatar on tape wearing a small dart made here (white nose ahead, yellow fin on top), its last move along the wall or
 * the ceiling. The camera orbits it. The engine is never started, so nothing replaces what is set.
 *
 * Also logs, for each picture, where the drawn avatar's top (model +Y) and nose (model +Z) point in cyberspace terms.
 *
 * Usage (GitHub): /data/bin/onosendai-shots <branch> tv-moss-facing-shots.mjs <out folder>
 * Here: node scripts/tv-moss-facing-shots.mjs http://localhost:5317 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import fs from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5317'
const OUT = process.argv[3] ?? 'shots'
fs.mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SIZES = [
  { name: 'phone', w: 390, h: 844, touch: true },
  { name: 'desktop', w: 1440, h: 900, touch: false },
].filter((s) => !process.env.SIZE || s.name === process.env.SIZE)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const stats = { aborted: 0, published: 0 }

async function context(size) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => { stats.aborted++; return r.abort() })
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'EVENT') { stats.published++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: pictures send nothing'])) }
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    })
  })
  const page = await ctx.newPage()
  page.setDefaultNavigationTimeout(120_000)
  // Each kind of page error once, with where it came from.
  const seen = new Set()
  page.on('pageerror', (e) => { if (seen.has(e.message)) return; seen.add(e.message); console.log(`${size.name} page error: ${e.message}\n${(e.stack ?? '').split('\n').slice(0, 8).join('\n')}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  return { ctx, page }
}

/** Set the scene `which` ('wall' or 'ceiling') on TV. Returns what it set. */
async function scene(page, which, walker) {
  return page.evaluate(async ([which, walker]) => {
    const { useTv } = await import('/src/store/useTv.ts')
    const { useTvTerrain, tvTerrainVoxels } = await import('/src/store/useTvTerrain.ts')
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const { useAvatars } = await import('/src/store/useAvatars.ts')
    const { useLayers } = await import('/src/store/useLayers.ts')
    const { makeBlocksClient } = await import('/src/lib/terrain/makeBlocksClient.ts')
    const { chunkField, placeOf } = await import('/src/lib/materials/craft/field.ts')
    const { aroundIndex } = await import('/src/lib/terrain/light.ts')
    const { idx } = await import('/src/lib/terrain/coords.ts')
    const { MOSSWEAVE } = await import('/src/lib/materials/materialRecipes.ts')
    const { GRIDSTONE } = await import('/src/lib/blueprint/recipes.ts')
    // A chunk-aligned place, plane 0: the middle chunk of TV's 3 by 3 by 3.
    const B = 1n << 84n
    const base = { x: B, y: B, z: B, plane: 0 }
    const blocks = new Uint8Array(32768)
    const put = (x, y, z, id) => { blocks[idx(x, y, z)] = id }
    for (let x = 4; x <= 27; x++) for (let z = 4; z <= 27; z++) put(x, 4, z, GRIDSTONE)
    // The wall, in x = 20, its face looking -X; the ceiling, in y = 20, its face looking -Y.
    for (let y = 5; y <= 20; y++) for (let z = 4; z <= 27; z++) put(20, y, z, MOSSWEAVE)
    for (let x = 4; x <= 20; x++) for (let z = 4; z <= 27; z++) put(x, 20, z, MOSSWEAVE)
    tvTerrainVoxels.corner = { x: B - 32n, y: B - 32n, z: B - 32n, plane: 0 }
    tvTerrainVoxels.cells.fill(null)
    tvTerrainVoxels.cells[13] = blocks
    const around = new Array(27).fill(null)
    around[aroundIndex(0, 0, 0)] = blocks
    const client = makeBlocksClient()
    const mesh = await client.meshChunkAsync(blocks.slice(), [null, null, null, null, null, null], chunkField(around, placeOf(base)))
    useLayers.getState().setLayer('blockShading', false)
    const cell = (x, y, z) => ({ x: B + BigInt(x), y: B + BigInt(y), z: B + BigInt(z) })
    // Along the wall toward +Z, or along the ceiling toward +X.
    const [from, to] = which === 'wall' ? [cell(19, 12, 9), cell(19, 12, 15)] : [cell(5, 19, 14), cell(10, 19, 14)]
    // A small dart: nose ahead (+Z, white), fin on top (+Y, yellow), feet at its origin.
    const v = (x, y, z, c) => ({ p: [0, 0, 0], t: [x, y, z], c })
    const dart = { id: 'dart', name: 'Dart', unit: 0, extent: 1, mode: 'solid', up: false, spin: 0,
      vertices: [v(0, 12, 60, [1, 1, 1]), v(-36, 0, -36, [1, 0.15, 0.15]), v(36, 0, -36, [1, 0.15, 0.15]), v(0, 66, -36, [1, 0.9, 0.1])],
      faces: [[0, 2, 1], [0, 3, 2], [0, 1, 3], [1, 2, 3]] }
    useAvatars.setState({ shards: { ...useAvatars.getState().shards, [walker]: dart } })
    const T = 1798000000
    const id = `moss-${which}`
    const shot = { id, kind: 'trip', pubkey: walker, beats: [{ id, pubkey: walker, at: T, action: { id, pubkey: walker, createdAt: T, type: 'hop', name: 'hop', role: 'base', position: to, plane: 0 }, from: { position: from, plane: 0 } }], start: T, end: T, offsets: [1], length: 120 }
    useCyberspace.getState().focusOn(to, 0, 'CYBERSPACE TV', 0)
    useTv.setState({
      on: true, status: 'playing', shot, played: 1, tapeTime: T, scaleExp: 0, cutAt: performance.now() - 10_000, jump: null, ad: null, stats: null,
      framing: { from: 7, to: 7, polar: which === 'wall' ? 1.15 : 1.75, name: 'close', view: which === 'wall' ? 'side' : 'below', sun: false, spin: 1 },
      // The chase TV gives a TERRAIN shot, as space allows, with its cutaway; no establishing orbit, no first-person stretch.
      // Under a ceiling the chase has no room over the shoulder: an orbit a little below level, under the ceiling, instead.
      terrain: which === 'wall' ? { mode: 'chase', establish: false, firstPerson: null, shot: id } : { mode: 'orbit', shot: id },
      avatars: { [walker]: { position: to, plane: 0, at: T, from, path: [from, to] } },
    })
    useTvTerrain.setState({ drawn: [{ key: id, base, meshKey: id, mesh, light: null, lightKey: null, t: T, sig: id }] })
    return { quads: mesh.quads, craft: mesh.craft !== null }
  }, [which, walker])
}

/** Where the drawn avatar's top and nose point, as the cyberspace axis each is nearest (the view is unturned: render -Z is cyberspace +Z). */
async function pose(page, walker) {
  return page.evaluate(async (walker) => {
    const { drawnAvatars } = await import('/src/lib/targets.ts')
    const g = drawnAvatars[walker]
    if (!g) return 'not drawn'
    const q = g.getWorldQuaternion(g.quaternion.clone())
    const V = g.position.constructor
    const name = (v) => { const a = [['+X', v.x], ['-X', -v.x], ['+Y', v.y], ['-Y', -v.y], ['+Z', -v.z], ['-Z', v.z]]; a.sort((p, r) => r[1] - p[1]); return `${a[0][0]} (${a[0][1].toFixed(2)})` }
    const cam = document.querySelector('canvas') ? (await import('/src/scene/tvTerrainCamera.ts')) : null
    const at = g.getWorldPosition(g.position.clone())
    const eye = cam ? cam.tvCutaway.uCutEye.value : null
    const off = eye ? `camera ${(eye.x - at.x).toFixed(1)}, ${(eye.y - at.y).toFixed(1)}, ${(eye.z - at.z).toFixed(1)} from it; ` : ''
    return `${off}top ${name(new V(0, 1, 0).applyQuaternion(q))}, nose ${name(new V(0, 0, 1).applyQuaternion(q))}`
  }, walker)
}

let failed = false
for (const size of SIZES) {
  const { ctx, page } = await context(size)
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('canvas', { timeout: 120_000 })
    await sleep(6000)
    const walker = getPublicKey(generateSecretKey())
    for (const which of ['wall', 'ceiling']) {
      const made = await scene(page, which, walker)
      console.log(`${size.name} ${which}: chunk quads ${made.quads}, crafted ${made.craft}`)
      for (const n of [1, 2]) {
        await sleep(n === 1 ? 10_000 : 6000)
        console.log(`${size.name} ${which} ${n}: ${await pose(page, walker)}`)
        await page.screenshot({ timeout: 90_000, path: `${OUT}/${size.name}-${size.w}x${size.h}-${which}-${n}.png` })
      }
    }
  } catch (e) {
    failed = true
    console.log(`${size.name} failed: ${e.message}`)
  } finally {
    await ctx.close()
  }
}
await browser.close()
console.log(`aborted ${stats.aborted} requests to other hosts; events sent ${stats.published}`)
if (stats.published > 0) { console.log('FAIL: the page sent an event'); failed = true }
process.exit(failed ? 1 : 0)
