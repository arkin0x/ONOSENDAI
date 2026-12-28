/**
 * tv-parity-2-shots.mjs: Cyberspace TV drawing an avatar on flat ground, an avatar on a Mossweave wall, and the vines on
 * a Mossweave wall (TV parity, 2026-12-28), at a phone's size and a desktop's, in LOCAL with a throwaway key. Nothing
 * reaches a relay: every other host is aborted, every socket is answered here (REQ gets EOSE), and the run fails if the
 * page sends any EVENT. No kits, no bags, no tape: TV's state is set by hand, as tv-moss-facing-shots.mjs does.
 *
 * One chunk of blocks made here (a stone floor at y 4 and a Mossweave wall in x = 20, its face looking -X), meshed by
 * the page's own blocks worker and handed to TV as a TERRAIN shot's drawn chunk and voxels. Scenes:
 * - flat: the dart walking the floor, the camera orbiting it a little above level (a worn shape's origin is its feet;
 *   the icosahedron's half height already stands it on the floor);
 * - wall: the dart (white nose, yellow fin on top, feet at its origin) walking along the wall, chased;
 * - vines: the icosahedron walking toward the wall, the camera behind it looking at the wall's face.
 *
 * Logs, for each picture, how far the drawn avatar is from its cell's centre (blocks, cyberspace axes) and how many
 * vines are drawn.
 *
 * Usage (GitHub): /data/bin/onosendai-shots <branch> tv-parity-2-shots.mjs <out folder>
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
  const seen = new Set()
  page.on('pageerror', (e) => { if (seen.has(e.message)) return; seen.add(e.message); console.log(`${size.name} page error: ${e.message}\n${(e.stack ?? '').split('\n').slice(0, 8).join('\n')}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  return { ctx, page }
}

/** Set the scene `which` ('flat', 'wall' or 'vines') on TV, the walker `walker` (the dart on the wall). */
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
    const B = 1n << 84n
    const base = { x: B, y: B, z: B, plane: 0 }
    const blocks = new Uint8Array(32768)
    const put = (x, y, z, id) => { blocks[idx(x, y, z)] = id }
    for (let x = 4; x <= 27; x++) for (let z = 4; z <= 27; z++) put(x, 4, z, GRIDSTONE)
    for (let y = 5; y <= 16; y++) for (let z = 4; z <= 27; z++) put(20, y, z, MOSSWEAVE)
    tvTerrainVoxels.corner = { x: B - 32n, y: B - 32n, z: B - 32n, plane: 0 }
    tvTerrainVoxels.cells.fill(null)
    tvTerrainVoxels.cells[13] = blocks
    const around = new Array(27).fill(null)
    around[aroundIndex(0, 0, 0)] = blocks
    const client = makeBlocksClient()
    const mesh = await client.meshChunkAsync(blocks.slice(), [null, null, null, null, null, null], chunkField(around, placeOf(base)))
    useLayers.getState().setLayer('blockShading', false)
    const cell = (x, y, z) => ({ x: B + BigInt(x), y: B + BigInt(y), z: B + BigInt(z) })
    const moves = { flat: [cell(10, 5, 9), cell(10, 5, 15)], wall: [cell(19, 10, 9), cell(19, 10, 15)], vines: [cell(14, 5, 15), cell(16, 5, 15)] }
    const [from, to] = moves[which]
    if (which !== 'vines') {
      const v = (x, y, z, c) => ({ p: [0, 0, 0], t: [x, y, z], c })
      const dart = { id: 'dart', name: 'Dart', unit: 0, extent: 1, mode: 'solid', up: false, spin: 0,
        vertices: [v(0, 12, 60, [1, 1, 1]), v(-36, 0, -36, [1, 0.15, 0.15]), v(36, 0, -36, [1, 0.15, 0.15]), v(0, 66, -36, [1, 0.9, 0.1])],
        faces: [[0, 2, 1], [0, 3, 2], [0, 1, 3], [1, 2, 3]] }
      useAvatars.setState({ shards: { ...useAvatars.getState().shards, [walker]: dart } })
    }
    const T = 1798000000
    const id = `parity-${which}`
    const shot = { id, kind: 'trip', pubkey: walker, beats: [{ id, pubkey: walker, at: T, action: { id, pubkey: walker, createdAt: T, type: 'hop', name: 'hop', role: 'base', position: to, plane: 0 }, from: { position: from, plane: 0 } }], start: T, end: T, offsets: [1], length: 120 }
    useCyberspace.getState().focusOn(to, 0, 'CYBERSPACE TV', 0)
    useTv.setState({
      on: true, status: 'playing', shot, played: 1, tapeTime: T, scaleExp: 0, cutAt: performance.now() - 10_000, jump: null, ad: null, stats: null,
      framing: { from: which === 'flat' ? 4.5 : 7, to: which === 'flat' ? 4.5 : 7, polar: which === 'flat' ? 1.42 : 1.2, name: 'close', view: 'side', sun: false, spin: 1 },
      terrain: which === 'flat' ? { mode: 'orbit', shot: id } : { mode: 'chase', establish: false, firstPerson: null, shot: id },
      avatars: { [walker]: { position: to, plane: 0, at: T, from, path: [from, to] } },
    })
    useTvTerrain.setState({ drawn: [{ key: id, base, meshKey: id, mesh, light: null, lightKey: null, t: T, sig: id }] })
    return { quads: mesh.quads, vines: mesh.craft?.vines ? mesh.craft.vines.length : 0 }
  }, [which, walker])
}

/** How far the drawn avatar is from its cell's centre, in cyberspace axes (the view is unturned), and the vines drawn. */
async function measure(page, walker, which) {
  return page.evaluate(async ([walker, which]) => {
    const { drawnAvatars } = await import('/src/lib/targets.ts')
    const { placeCentre } = await import('/src/lib/space.ts')
    const { alignedOrigin, useCyberspace } = await import('/src/store/useCyberspace.ts')
    const { committedAnchor } = await import('/src/lib/renderFrame.ts')
    const { useTv } = await import('/src/store/useTv.ts')
    const g = drawnAvatars[walker]
    if (!g) return 'not drawn'
    const s = useCyberspace.getState()
    const at = useTv.getState().avatars[walker].position
    const c = placeCentre(at, alignedOrigin(committedAnchor() ?? s.anchor, 0), 0, s.axes())
    const p = g.getWorldPosition(g.position.clone())
    let root = g
    while (root.parent) root = root.parent
    let vines = 0, sent = 0
    root.traverse((o) => { if (o.name === 'moss-vines' && o.visible) { vines++; sent += o.geometry.instanceCount ?? 0 } })
    return `${which}: off its cell's centre x ${(p.x - c[0]).toFixed(3)}, y ${(p.y - c[1]).toFixed(3)}, z ${(-(p.z - c[2])).toFixed(3)}; vine draws ${vines}, vines sent ${sent}`
  }, [walker, which])
}

let failed = false
for (const size of SIZES) {
  const { ctx, page } = await context(size)
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('canvas', { timeout: 120_000 })
    await sleep(6000)
    for (const which of ['flat', 'wall', 'vines']) {
      const walker = getPublicKey(generateSecretKey())
      const made = await scene(page, which, walker)
      console.log(`${size.name} ${which}: chunk quads ${made.quads}, vine floats ${made.vines}`)
      await sleep(12_000)
      console.log(`${size.name} ${await measure(page, walker, which)}`)
      await page.screenshot({ timeout: 90_000, path: `${OUT}/${size.name}-${size.w}x${size.h}-${which}.png` })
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
