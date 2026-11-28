/**
 * tutorialDungeon.gen.test.ts - the GENERATOR of the tutorial dungeon's
 * world, not a test. Skipped unless asked for. Two uses, one builder
 * (lib/games/worldDeploy.ts buildDungeon), both made of the pieces of the
 * dungeon published 2026-11-13 (the v1 DEV fixture, __tests__/
 * tutorialDungeon.v1.fixture.json, piecesOf):
 *
 * The DEV fixture (lib/games/tutorialDungeon.fixture.json), for LOCAL play:
 * every piece an inline shard, the door, the key bag, the room and the key's
 * model, all signed by the DEV key. Never on any relay.
 *
 *   GEN_TUTORIAL_DUNGEON=1 \
 *   TUTORIAL_KEY=/data/claude/secrets/onosendai-tutorial-game-DEV.hex \
 *   npx vitest run src/lib/games/__tests__/tutorialDungeon.gen.test.ts
 *
 * The owner's world, for the game key (TUTORIAL_KEY its secret file, 64 hex
 * or an nsec; read here, never printed), into a NEW or empty folder: one
 * UNSIGNED file per event in the order to publish them, and in signed/ the
 * same events signed by the game key and verified. The key item and the door
 * are signed inside their bags, which is why the secret is needed at all.
 * TUTORIAL_V1_DIR, the folder of the world published 2026-11-13, checks that
 * every piece the new world names by reference is one that world published,
 * at the same address and the same coordinate. Nothing is sent anywhere:
 * lib/relay is the offline relay in every test file.
 *
 *   GEN_TUTORIAL_WORLD=1 \
 *   TUTORIAL_KEY=/data/claude/secrets/onosendai-tutorial-game.hex \
 *   TUTORIAL_OUT_DIR=/data/Sync/agents/claude/onosendai/games-dungeon/deploy/world-ee248d6a-v2 \
 *   TUTORIAL_V1_DIR=/data/Sync/agents/claude/onosendai/games-dungeon/deploy/world-ee248d6a \
 *   npx vitest run src/lib/games/__tests__/tutorialDungeon.gen.test.ts
 *
 * The key item rebuilt in its bag (lib/games/worldDeploy.ts rebuiltKeyBag):
 * its title, description and place written again as buildDungeon writes them
 * today, keeping its secret. Used for the rename to "Tutorial Dungeon Key"
 * (owner, 2026-11-14; world-ee248d6a-v2.1) and the key raised off the
 * platform it sank into (tutorialGame.ts KEY_ITEM_AT; world-ee248d6a-v2.2).
 * For the game key, into a NEW or empty folder: the one event that changes,
 * the key bag, unsigned and in signed/ signed and verified. TUTORIAL_FROM_DIR
 * is the folder of the world whose key bag is on the relay; its signed key
 * bag is read, opened and resealed with the same secret, `d`, height, hint
 * and sector, newer.
 *
 *   GEN_TUTORIAL_KEY_BAG=1 \
 *   TUTORIAL_KEY=/data/claude/secrets/onosendai-tutorial-game.hex \
 *   TUTORIAL_FROM_DIR=/data/Sync/agents/claude/onosendai/games-dungeon/deploy/world-ee248d6a-v2.1 \
 *   TUTORIAL_OUT_DIR=/data/Sync/agents/claude/onosendai/games-dungeon/deploy/world-ee248d6a-v2.2 \
 *   npx vitest run src/lib/games/__tests__/tutorialDungeon.gen.test.ts
 *
 * The world rebuilt for origins at a gibson's corner (ONOSENDAI #988;
 * lib/games/worldDeploy.ts rebuildForCorner): the room bag and the world bag,
 * newer, at the same addresses, keeping the key item's and the door's secrets,
 * each piece placed by its wrapper of the object published 2026-11-13. For the
 * game key, into a NEW or empty folder, unsigned and in signed/ signed and
 * verified. TUTORIAL_WORLD_DIR holds the signed world and room bags that are
 * up, TUTORIAL_KEY_BAG_DIR the signed key bag that is up, TUTORIAL_V1_DIR the
 * objects of 2026-11-13. Before writing, it plays the result: every wrapper
 * names one of those objects at its 2026-11-13 place, the world reads whole
 * from them, every wall stands where it stood, and the key that is up opens
 * the new door onto the new room.
 *
 *   GEN_TUTORIAL_CORNER=1 \
 *   TUTORIAL_KEY=/data/claude/secrets/onosendai-tutorial-game.hex \
 *   TUTORIAL_WORLD_DIR=/data/Sync/agents/claude/onosendai/games-dungeon/deploy/world-ee248d6a-v2 \
 *   TUTORIAL_KEY_BAG_DIR=/data/Sync/agents/claude/onosendai/games-dungeon/deploy/world-ee248d6a-v2.2 \
 *   TUTORIAL_V1_DIR=/data/Sync/agents/claude/onosendai/games-dungeon/deploy/world-ee248d6a \
 *   TUTORIAL_OUT_DIR=<an empty folder outside the repo> \
 *   npx vitest run src/lib/games/__tests__/tutorialDungeon.gen.test.ts
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { finalizeEvent, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'
import { hexToBytes, type NostrEvent } from '../../events'
import { TUTORIAL_DEV_PUBKEY, TUTORIAL_GAME, tutorialGameFor } from '../tutorialGame'
import { buildDungeon, CORNER_OFFSET, piecesOf, rebuildForCorner, rebuiltKeyBag } from '../worldDeploy'
import { bagList, loadWorld, worldKey } from '../world'
import { blocked } from '../play'
import { doorKey, doorSecretWith, readKeyBag, readRoom } from '../keyDoor'
import { heldFromFind } from '../../inventory'
import { placedPose } from '../../pose'
import { firstHit, wallMesh } from '../../walkConstrain'
import type { Position, ViewAxes } from '../../space'
import v1 from './tutorialDungeon.v1.fixture.json'

const asked = process.env.GEN_TUTORIAL_DUNGEON === '1'
const askedWorld = process.env.GEN_TUTORIAL_WORLD === '1'
const askedKeyBag = process.env.GEN_TUTORIAL_KEY_BAG === '1'
const askedCorner = process.env.GEN_TUTORIAL_CORNER === '1'

/** A secret key from a file: 64 hex, or an nsec. */
function secretFrom(path: string): Uint8Array {
  const raw = readFileSync(path, 'utf8').trim()
  if (raw.startsWith('nsec1')) {
    const d = nip19.decode(raw)
    if (d.type !== 'nsec') throw new Error('not an nsec')
    return d.data
  }
  return hexToBytes(raw)
}

const sign = (e: { kind: number; created_at: number; tags: string[][]; content: string }, sk: Uint8Array): NostrEvent =>
  JSON.parse(JSON.stringify(finalizeEvent({ kind: e.kind, created_at: e.created_at, tags: e.tags, content: e.content }, sk))) as NostrEvent

/** The pieces a world bag's wrappers place, each as `address C` (the object, and where the wrapper stands). */
function wrapped(list: unknown[]): string[] {
  return list.filter((e): e is NostrEvent => !!e && !Array.isArray(e) && (e as NostrEvent).kind === 3330 && !(e as NostrEvent).tags.some((t) => t[0] === 'entry'))
    .map((e) => `${(JSON.parse(e.content) as { refs: string[][] }).refs[0][1]} ${e.tags.find((t) => t[0] === 'C')?.[1]}`)
}

const read = (path: string): NostrEvent => JSON.parse(readFileSync(path, 'utf8')) as NostrEvent

describe('the tutorial dungeon (generator)', () => {
  it.skipIf(!asked)('signs the DEV dungeon and writes the fixture', async () => {
    const sk = secretFrom(process.env.TUTORIAL_KEY ?? '')
    if (getPublicKey(sk) !== TUTORIAL_DEV_PUBKEY) throw new Error('The DEV fixture is only ever signed by the DEV key.')
    const game = tutorialGameFor(TUTORIAL_DEV_PUBKEY)
    const pieces = await piecesOf(v1.events[0] as NostrEvent, TUTORIAL_DEV_PUBKEY, game)
    // One fixed moment, so a regenerated fixture differs only in its secrets, nonces and signatures.
    const built = await buildDungeon(game, (t) => sign(t, sk), pieces, 1_794_300_000, 'inline')
    const events = built.files.map((f) => sign(f.event, sk))
    const out = resolve(__dirname, '..', 'tutorialDungeon.fixture.json')
    writeFileSync(out, JSON.stringify({ about: 'The tutorial dungeon with a real key item and door (DECK-0004), signed by a DEV key: the world bag, the key bag, the room bag and the key\'s model. For LOCAL tests only; never on any relay. Generated by __tests__/tutorialDungeon.gen.test.ts.', events }, null, 1) + '\n')
    console.log(`wrote ${out}: ${events.map((e) => `${e.kind} ${e.id.slice(0, 8)}`).join(', ')}`)
  })

  it.skipIf(!askedWorld)('writes the owner\'s world: unsigned, and signed in signed/', async () => {
    const sk = secretFrom(process.env.TUTORIAL_KEY ?? '')
    const pubkey = getPublicKey(sk)
    if (pubkey === TUTORIAL_DEV_PUBKEY) throw new Error('The DEV key\'s world is the fixture: use GEN_TUTORIAL_DUNGEON.')
    const dir = process.env.TUTORIAL_OUT_DIR
    if (!dir) throw new Error('Say which folder to write the world into with TUTORIAL_OUT_DIR.')
    mkdirSync(join(dir, 'signed'), { recursive: true })
    if (readdirSync(dir).some((f) => f.endsWith('.json')) || readdirSync(join(dir, 'signed')).length) throw new Error(`${dir} already holds events: write a fresh world into an empty folder.`)
    const game = tutorialGameFor(pubkey)
    const pieces = await piecesOf(v1.events[0] as NostrEvent, TUTORIAL_DEV_PUBKEY, tutorialGameFor(TUTORIAL_DEV_PUBKEY))
    const built = await buildDungeon(game, (t) => sign(t, sk), pieces, Math.floor(Date.now() / 1000), 'references')
    // Every piece named by reference is one the 2026-11-13 world published: the same address at the same coordinate.
    const v1Dir = process.env.TUTORIAL_V1_DIR
    if (v1Dir) {
      const bag = JSON.parse(readFileSync(join(v1Dir, existsSync(join(v1Dir, 'signed', '99-bag-33330.json')) ? 'signed/99-bag-33330.json' : '99-bag-33330.json'), 'utf8')) as NostrEvent
      const was = ((await bagList(bag, worldKey(game).key)) ?? []).filter((e) => Array.isArray(e)).map((e) => `${e[1]} ${e[3]}`)
      const now = wrapped((await bagList(built.files[built.files.length - 1].event as NostrEvent, worldKey(game).key)) ?? [])
      expect(now.length).toBe(11)
      for (const r of now) expect(was, `the v1 world names ${r}`).toContain(r)
    }
    for (const f of built.files) {
      writeFileSync(join(dir, f.name), JSON.stringify(f.event) + '\n')
      const signed = sign(f.event, sk)
      // Signed by the game key, and nothing but the signature added: kind, time, tags and content as built.
      expect(verifyEvent(signed)).toBe(true)
      expect(signed.pubkey).toBe(pubkey)
      expect([signed.kind, signed.created_at, JSON.stringify(signed.tags), signed.content]).toEqual([f.event.kind, f.event.created_at, JSON.stringify(f.event.tags), f.event.content])
      writeFileSync(join(dir, 'signed', f.name), JSON.stringify(signed) + '\n')
    }
    console.log(`wrote ${built.files.length} events for ${pubkey} into ${dir} (unsigned) and ${dir}/signed (signed, verified)`)
  })

  it.skipIf(!askedKeyBag)('writes the rebuilt key bag: unsigned, and signed in signed/', async () => {
    const sk = secretFrom(process.env.TUTORIAL_KEY ?? '')
    const pubkey = getPublicKey(sk)
    if (pubkey === TUTORIAL_DEV_PUBKEY) throw new Error('The DEV key\'s world is the fixture: use GEN_TUTORIAL_DUNGEON.')
    const from = process.env.TUTORIAL_FROM_DIR
    const dir = process.env.TUTORIAL_OUT_DIR
    if (!from || !dir) throw new Error('Say which world\'s key bag to rebuild with TUTORIAL_FROM_DIR, and where to write it with TUTORIAL_OUT_DIR.')
    mkdirSync(join(dir, 'signed'), { recursive: true })
    if (readdirSync(dir).some((f) => f.endsWith('.json')) || readdirSync(join(dir, 'signed')).length) throw new Error(`${dir} already holds events: write into an empty folder.`)
    const published = JSON.parse(readFileSync(join(from, 'signed', '02-key-bag-33330.json'), 'utf8')) as NostrEvent
    expect(verifyEvent(published)).toBe(true)
    const game = tutorialGameFor(pubkey)
    const rebuilt = await rebuiltKeyBag(game, (t) => sign(t, sk), published, Math.max(Math.floor(Date.now() / 1000), published.created_at + 1))
    const f = rebuilt.file
    writeFileSync(join(dir, f.name), JSON.stringify(f.event) + '\n')
    const signed = sign(f.event, sk)
    expect(verifyEvent(signed)).toBe(true)
    expect(signed.pubkey).toBe(pubkey)
    expect([signed.kind, signed.created_at, JSON.stringify(signed.tags), signed.content]).toEqual([f.event.kind, f.event.created_at, JSON.stringify(f.event.tags), f.event.content])
    writeFileSync(join(dir, 'signed', f.name), JSON.stringify(signed) + '\n')
    console.log(`wrote ${f.name} for ${pubkey} into ${dir} (unsigned) and ${dir}/signed (signed, verified): key item ${rebuilt.was.id.slice(0, 8)} rebuilt as ${rebuilt.keyItem.id.slice(0, 8)}`)
  })

  it.skipIf(!askedCorner)('writes the world rebuilt for origins at a gibson\'s corner: unsigned, and signed in signed/', async () => {
    const sk = secretFrom(process.env.TUTORIAL_KEY ?? '')
    const pubkey = getPublicKey(sk)
    if (pubkey === TUTORIAL_DEV_PUBKEY) throw new Error('The DEV key\'s world is the fixture: use GEN_TUTORIAL_DUNGEON.')
    const { TUTORIAL_WORLD_DIR: worldDir, TUTORIAL_KEY_BAG_DIR: keyDir, TUTORIAL_V1_DIR: v1Dir, TUTORIAL_OUT_DIR: dir } = process.env
    if (!worldDir || !keyDir || !v1Dir || !dir) throw new Error('Say TUTORIAL_WORLD_DIR, TUTORIAL_KEY_BAG_DIR, TUTORIAL_V1_DIR and TUTORIAL_OUT_DIR.')
    mkdirSync(join(dir, 'signed'), { recursive: true })
    if (readdirSync(dir).some((f) => f.endsWith('.json')) || readdirSync(join(dir, 'signed')).length) throw new Error(`${dir} already holds events: write into an empty folder.`)
    const up = { world: read(join(worldDir, 'signed', '99-world-bag-33330.json')), room: read(join(worldDir, 'signed', '03-room-bag-33330.json')), keyBag: read(join(keyDir, 'signed', '02-key-bag-33330.json')) }
    const model = read(join(worldDir, 'signed', '01-key-model-33331.json'))
    const objects = readdirSync(join(v1Dir, 'signed')).filter((f) => f.endsWith('-33331.json')).map((f) => read(join(v1Dir, 'signed', f)))
    for (const e of [...Object.values(up), model, ...objects]) expect(verifyEvent(e) && e.pubkey === pubkey, `${e.id} is the game key's`).toBe(true)
    const game = tutorialGameFor(pubkey)
    const pieces = await piecesOf(v1.events[0] as NostrEvent, TUTORIAL_DEV_PUBKEY, tutorialGameFor(TUTORIAL_DEV_PUBKEY))
    const r = await rebuildForCorner(game, (t) => sign(t, sk), pieces, up, Math.floor(Date.now() / 1000))
    const signed = r.files.map((f) => sign(f.event, sk))
    for (const [i, e] of signed.entries()) {
      expect(verifyEvent(e)).toBe(true)
      expect([e.kind, e.created_at, JSON.stringify(e.tags), e.content]).toEqual([r.files[i].event.kind, r.files[i].event.created_at, JSON.stringify(r.files[i].event.tags), r.files[i].event.content])
    }
    const [room, world] = signed

    // Every wrapper names an object of 2026-11-13 at the place that world named it, and nothing else is named.
    const v1Bag = read(join(v1Dir, 'signed', '99-bag-33330.json'))
    const named = ((await bagList(v1Bag, worldKey(game).key)) ?? []).filter((e) => Array.isArray(e)).map((e) => `${e[1]} ${e[3]}`)
    const list = (await bagList(world, worldKey(game).key))!
    expect(list.filter((e) => Array.isArray(e))).toHaveLength(0)
    const now = wrapped(list)
    expect(now).toHaveLength(11)
    for (const w of now) expect(named, `the v1 world names ${w}`).toContain(w)

    // Played against exactly what will be up: the objects, the key's model and bag as they are, the new room and world.
    const live = { ...game, world: { kind: 'fixture' as const, load: async () => [...objects, model, up.keyBag, up.world, up.room, room, world] } }
    const before = await loadWorld({ ...game, world: { kind: 'fixture' as const, load: async () => [...objects, model, up.keyBag, up.world, up.room] } })
    const after = await loadWorld(live)
    expect(after.shards).toHaveLength(11)
    expect(after.door?.eventId).toBe(r.build.door.id)
    expect(after.entry).toEqual(before.entry)
    expect(after.shards.map((s) => `${s.shard.name}@${s.at.x},${s.at.y},${s.at.z}`).sort()).toEqual(before.shards.map((s) => `${s.shard.name}@${s.at.x},${s.at.y},${s.at.z}`).sort())
    // Every wall where it stood when origins were drawn at gibson centres: the pieces of the world that is up, unwrapped.
    const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
    const old = before.shards.map((w) => ({ at: w.at, mesh: wallMesh(w.shard, [], placedPose(AXES)) }))
    const wasBlocked = (p: Position, i: 0 | 1 | 2, d: 1 | -1): boolean => old.some(({ at: a, mesh }) => !!mesh.min && firstHit(mesh, [Number(p.x - a.x), Number(p.y - a.y), -Number(p.z - a.z)], i, (i === 2 ? -d : d) as 1 | -1, 1 + 1e-6, 1e-6) !== null)
    const B = game.region.base
    let differ = 0
    for (let y = 0n; y < 64n; y++) for (let x = 0n; x < 64n; x++) for (let z = 0n; z < 64n; z++) {
      const p = { x: B.x + x, y: B.y + y, z: B.z + z }
      for (const [axis, i] of [['x', 0], ['y', 1], ['z', 2]] as const) for (const d of [1, -1] as const) if (blocked(p, axis, d, after.shards) !== wasBlocked(p, i, d)) differ++
    }
    expect(differ).toBe(0)
    // The key that is up opens the new door, onto the new room with its tile.
    const keys = await readKeyBag(live)
    expect(keys).toHaveLength(1)
    const me = '56'.repeat(32)
    const row = heldFromFind(me, keys[0], 0)!
    const secret = doorSecretWith(after.door!, doorKey(after.door!, { [row.id]: row }, me)!)
    expect(secret).toBe(doorSecretWith(before.door!, doorKey(before.door!, { [row.id]: row }, me)!))
    const inside = await readRoom(live, after.door!, secret!)
    expect(inside.found).toBe(true)
    expect(inside.shards.map((s) => s.shard.name)).toEqual(['Maze Kit: aerocarnival checkered tile 4'])
    // Its tile is the one that is up, moved back to its gibson's centre (CORNER_OFFSET, in sno-core's frame), at the same place.
    const was = await readRoom({ ...game, world: { kind: 'fixture' as const, load: async () => [up.room] } }, before.door!, secret!)
    expect(inside.shards[0].at).toEqual(was.shards[0].at)
    const tick = (v: { p: number[]; t?: number[] }): number[] => v.p.map((u, k) => u * 120 + (v.t?.[k] ?? 0))
    expect(inside.shards[0].shard.vertices.map(tick)).toEqual(was.shards[0].shard.vertices.map((v) => tick(v).map((t, k) => t + CORNER_OFFSET[k])))

    for (const [i, f] of r.files.entries()) {
      writeFileSync(join(dir, f.name), JSON.stringify(f.event) + '\n')
      writeFileSync(join(dir, 'signed', f.name), JSON.stringify(signed[i]) + '\n')
    }
    console.log(`wrote ${r.files.map((f, i) => `${f.name} ${signed[i].id}`).join(', ')} for ${pubkey} into ${dir}; door ${r.was.id.slice(0, 8)} rebuilt as ${r.build.door.id.slice(0, 8)}`)
  }, 300_000)

  it('names the DEV game it builds for', () => {
    expect(TUTORIAL_GAME.pubkey).toBe(TUTORIAL_DEV_PUBKEY)
  })
})
