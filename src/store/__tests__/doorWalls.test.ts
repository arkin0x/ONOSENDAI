/**
 * doorWalls.test.ts: a door you have not opened stands in WALK's way as its
 * closed look, and OPEN takes it out of the walls at once (chest and door
 * design, R11: "a locked door blocks per its model's collision until
 * opened"; the ceremony ruling: "WALK lets you through immediately"). A
 * chest's look is a wall at all times (DECK-0004 §3.6 Walkers, spec #82),
 * and another identity's opening opens nothing for you. No relay is touched (src/test/noNetwork.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/contacts', () => ({ GENERAL_RELAYS: [], followsOf: async () => [], fetchContacts: async () => [] }))

import type { Hidden } from '../../lib/hidden'
import type { Position } from '../../lib/space'
import { useCyberspace } from '../useCyberspace'
import { openedByHand, openedContents, rememberOpened, resetOpenedChests, useOpenedChests } from '../useOpenedChests'
import { resetClosedDoors, writeClosed } from '../closedDoors'
import { useShards } from '../useShards'
import { doorWallKey, stepLimit, wallItems, wallItemsAt } from '../walkWalls'
import { builtInLookTags } from '../../lib/looks'

const AT: Position = { x: 1n << 40n, y: 1n << 39n, z: 1n << 38n }
const ME = 'a'.repeat(64)
const HIDER = 'b'.repeat(64)

function chest(id: string, tags: string[][], at: Position = AT): Hidden {
  const inner = { id, pubkey: HIDER, created_at: 1, kind: 3341, tags, content: 'sealed' }
  return {
    eventId: id, inner, bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: HIDER, at, plane: 1, height: 6, createdAt: 1,
    type: 'chest', chest: { name: id, lockPubkey: LOCK, senderPubkey: 'd'.repeat(64), requires: '', payload: 'sealed' },
  }
}

const DOOR = '1'.repeat(64)
/** The lock every chest here is sealed to. */
const LOCK = 'c'.repeat(64)
const CHEST = '2'.repeat(64)
/** The chest stands well away from the door, so each test reads one of them. */
const CHEST_AT: Position = { x: AT.x + 4096n, y: AT.y, z: AT.z }
const doorWalls = (plane: number): string[] => wallItems(plane).map((w) => w.key).filter((k) => k === doorWallKey(DOOR))
/** In front of the door's outer face (+z), in the opening, a gibson above the sill. */
const FRONT: Position = { x: AT.x, y: AT.y + 1n, z: AT.z + 3n }

beforeEach(() => {
  localStorage.removeItem('onosendai:chests-opened')
  localStorage.removeItem('onosendai:doors-closed')
  resetOpenedChests()
  resetClosedDoors()
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: ME } })
  useShards.setState({ mine: [], discovered: { [DOOR]: chest(DOOR, [['title', 'Gate'], ['door', '6']]), [CHEST]: chest(CHEST, [['title', 'Box']], CHEST_AT) } })
})

describe('a door in WALK', () => {
  it('stands in the walls as its closed look, and a chest as its look too (spec #82: a chest\u2019s look always)', () => {
    const items = wallItems(1)
    expect(items.map((w) => w.key).sort()).toEqual([doorWallKey(DOOR), doorWallKey(CHEST)].sort())
    expect(items.find((w) => w.key === doorWallKey(DOOR))!.shard.name).toMatch(/door/)
    expect(items.find((w) => w.key === doorWallKey(CHEST))!.shard.name).toMatch(/Treasure/)
    expect(wallItems(0)).toEqual([])
  })

  it('a chest stays a wall once opened: its open look is solid too', () => {
    rememberOpened(ME, CHEST, LOCK, [])
    expect(wallItems(1).find((w) => w.key === doorWallKey(CHEST))!.shard.name).toMatch(/open/)
  })

  it('stops a step through the doorway while closed', () => {
    expect(stepLimit(FRONT, 'z', -1, 10n, wallItems(1)).reach).toBeLessThan(10n)
  })

  it('lets you through at once once you open it', () => {
    rememberOpened(ME, DOOR, LOCK, [])
    expect(doorWalls(1)).toEqual([])
    expect(stepLimit(FRONT, 'z', -1, 10n, wallItems(1)).reach).toBe(10n)
  })

  it('stays shut for you when someone else on this device opened it', () => {
    rememberOpened('9'.repeat(64), DOOR, LOCK, [])
    expect(doorWalls(1)).toEqual([doorWallKey(DOOR)])
  })

  it('stays open after a reload however it was opened, a signer\u2019s door too (review of #532)', () => {
    rememberOpened(ME, DOOR, LOCK, [])
    // A reload: the session forgets what was inside; the ids opened by hand are kept.
    resetOpenedChests()
    expect(doorWalls(1)).toEqual([])
  })
})

describe('a new lock (R10: "earlier openers lose the room from then on")', () => {
  const relocked = (lock: string): void => {
    const was = useShards.getState().discovered[DOOR]
    useShards.setState({ discovered: { ...useShards.getState().discovered, [DOOR]: { ...was, chest: { ...was.chest!, lockPubkey: lock } } } })
  }
  const NEW = '7'.repeat(64)

  it('closes it again for whoever opened it under the old one, after a reload too', () => {
    rememberOpened(ME, DOOR, LOCK, [])
    relocked(NEW)
    expect(doorWalls(1)).toEqual([doorWallKey(DOOR)])
    expect(openedByHand(ME, DOOR, NEW)).toBe(false)
    expect(openedContents(useOpenedChests.getState().opened, ME, DOOR, NEW)).toBeNull()
    resetOpenedChests()
    expect(doorWalls(1)).toEqual([doorWallKey(DOOR)])
  })

  it('opened again under the new one, it is open under that one only', () => {
    rememberOpened(ME, DOOR, LOCK, [])
    relocked(NEW)
    rememberOpened(ME, DOOR, NEW, [])
    expect(doorWalls(1)).toEqual([])
    expect(openedByHand(ME, DOOR, LOCK)).toBe(false)
    expect(JSON.parse(localStorage.getItem('onosendai:chests-opened')!)[ME]).toEqual([`${DOOR}:${NEW}`])
  })

  it('an opening kept before locks were kept stays open: its id names its lock', () => {
    localStorage.setItem('onosendai:chests-opened', JSON.stringify({ [ME]: [DOOR] }))
    resetOpenedChests()
    expect(doorWalls(1)).toEqual([])
  })

  it('and is kept from then on with that lock, so a new lock closes it too', () => {
    localStorage.setItem('onosendai:chests-opened', JSON.stringify({ [ME]: ['5'.repeat(64), DOOR] }))
    resetOpenedChests()
    expect(doorWalls(1)).toEqual([])
    expect(JSON.parse(localStorage.getItem('onosendai:chests-opened')!)[ME]).toEqual(['5'.repeat(64), `${DOOR}:${LOCK}`])
    relocked(NEW)
    expect(doorWalls(1)).toEqual([doorWallKey(DOOR)])
    resetOpenedChests()
    expect(doorWalls(1)).toEqual([doorWallKey(DOOR)])
  })
})

describe('a walker inside a closed door (review of #532)', () => {
  const P = (dx: bigint, dy: bigint, dz: bigint): Position => ({ x: AT.x + dx, y: AT.y + dy, z: AT.z + dz })
  const SIX = [['x', 1], ['x', -1], ['y', 1], ['y', -1], ['z', 1], ['z', -1]] as const
  // Strictly inside the DOOR slab: it spans x -1..1, y 0..3 and z 0.86..1.64 in cyberspace from the
  // door's coordinate, drawn from its gibson's corner in its own frame, (x, y, z + 1) (DECK-0003
  // §1.12, 2026-11-28), and a walker's point is at a gibson's centre: one and two gibsons up, one along z.
  const INSIDE = [P(0n, 1n, 1n), P(0n, 2n, 1n)]

  it('was held on every side; now they step out every way but across the door', () => {
    for (const at of INSIDE) {
      // Without the walker's place the door is a wall, and a wall all round them.
      const before = SIX.map(([a, d]) => stepLimit(at, a, d, 5n, wallItems(1)).reach)
      expect(before.some((r) => r === 0n)).toBe(true)
      const after = Object.fromEntries(SIX.map(([a, d]) => [`${d > 0 ? '+' : '-'}${a}`, stepLimit(at, a, d, 5n, wallItemsAt(1, at)).reach]))
      // Out the side they are on (the slab's middle is at z 1.25, under their point at 1.5), sideways, up and down.
      expect(after).toMatchObject({ '+x': 5n, '-x': 5n, '+y': 5n, '-y': 5n, '+z': 5n })
      // Never through it.
      expect(after['-z']).toBe(0n)
    }
  })

  it('a walker outside it is still stopped by it', () => {
    expect(stepLimit(FRONT, 'z', -1, 10n, wallItemsAt(1, FRONT)).reach).toBeLessThan(10n)
  })
})

describe('no way through a closed door with no frame (review of the ceremony)', () => {
  const P = (dx: bigint, dy: bigint, dz: bigint): Position => ({ x: AT.x + dx, y: AT.y + dy, z: AT.z + dz })
  const step = (at: Position, axis: 'x' | 'y' | 'z', dir: 1 | -1, n = 1n): bigint => stepLimit(at, axis, dir, n, wallItemsAt(1, at)).reach
  /** Walk one gibson a press, as WALK does, asking the walls at each place: where it stops. */
  const walk = (from: Position, axis: 'x' | 'y' | 'z', dir: 1 | -1, n: number): Position => {
    let at = from
    for (let i = 0; i < n && step(at, axis, dir) > 0n; i++) at = { ...at, [axis]: at[axis] + BigInt(dir) }
    return at
  }

  it('no step crosses the slab\u2019s middle anywhere on it, from in front or behind', () => {
    // Every gibson whose centre is over the slab: x -1 and 0, y 0 to 2. No walker's point lies on its
    // edges now (the slab is drawn from its gibson's corner), so these are all of them.
    for (const y of [0n, 1n, 2n]) for (const x of [-1n, 0n]) {
      // z 0 is in front of the slab (its point at 0.5), z 1 behind the middle (z 1.25), inside the slab.
      expect(step(P(x, y, 0n), 'z', 1)).toBe(0n)
      expect(step(P(x, y, 1n), 'z', -1)).toBe(0n)
    }
  })

  it('beside, above and below it, you walk round it', () => {
    for (const [x, y] of [[-2n, 1n], [1n, 1n], [0n, -1n], [0n, 3n]] as const) {
      expect(step(P(x, y, 1n), 'z', -1)).toBe(1n)
      expect(step(P(x, y, 0n), 'z', 1)).toBe(1n)
    }
  })

  it('in from the side or from above, held on the side you came in on', () => {
    for (const y of [1n, 2n]) {
      // The reviewer's probe, at the slab's own depth (z 1): these walked the whole slab and out the far side.
      expect(walk(P(4n, y, 1n), 'x', -1, 9).x).toBeGreaterThan(AT.x - 1n)
      expect(walk(P(-4n, y, 1n), 'x', 1, 9).x).toBeLessThan(AT.x + 1n)
    }
    expect(walk(P(0n, 6n, 1n), 'y', -1, 9).y).toBeGreaterThan(AT.y)
    // Round its edge to in front of it, then into it: held at once.
    const inside = walk(walk(P(3n, 1n, 0n), 'x', -1, 3), 'z', 1, 4)
    expect(inside.z).toBe(AT.z)
  })
})

describe('a door is a wall where it is drawn (review of #532)', () => {
  it('whole, not cut at a small bag\u2019s region, as it is drawn', () => {
    // A height-1 bag: a 2-gibson region, and the door 3 tall in it. Two gibsons
    // up is out of the region, where the drawn door still stands.
    useShards.setState({ discovered: { [DOOR]: { ...chest(DOOR, [['title', 'Gate'], ['door', '1']]), height: 1 } } })
    const high: Position = { x: AT.x, y: AT.y + 2n, z: AT.z + 3n }
    expect(stepLimit(high, 'z', -1, 10n, wallItemsAt(1, high)).reach).toBeLessThan(10n)
  })
})

describe('a door written with look tags', () => {
  const TAGS = builtInLookTags('door', { unit: 0, turn: [0, 0, 0], constrain: 'all' })
  const IN: Position = { x: AT.x, y: AT.y + 1n, z: AT.z + 1n }
  const SIX = [['x', 1], ['x', -1], ['y', 1], ['y', -1], ['z', 1], ['z', -1]] as const

  it('lets a walker inside it step out, as a door with no tags does (review of #543)', () => {
    useShards.setState({ mine: [], discovered: { [DOOR]: chest(DOOR, [['door', '6'], ...TAGS]) } })
    const items = wallItemsAt(1, IN)
    expect(items.map((w) => w.inside)).toEqual([true])
    const after = Object.fromEntries(SIX.map(([a, d]) => [`${d > 0 ? '+' : '-'}${a}`, stepLimit(IN, a, d, 5n, items).reach]))
    // Out the side they are on, sideways, up and down; never across it.
    expect(after).toMatchObject({ '+x': 5n, '-x': 5n, '+y': 5n, '-y': 5n, '+z': 5n })
    expect(after['-z']).toBe(0n)
    // Without the walker's place it is a wall all round them: what the rule is for.
    expect(SIX.map(([a, d]) => stepLimit(IN, a, d, 5n, wallItems(1)).reach).some((r) => r === 0n)).toBe(true)
  })

  it('a chest\u2019s look gets no such pass: only a door lets go of who is inside', () => {
    useShards.setState({ mine: [], discovered: { [CHEST]: chest(CHEST, builtInLookTags('treasure', { unit: 3, turn: [0, 0, 0], constrain: 'all' })) } })
    expect(wallItemsAt(1, { x: AT.x, y: AT.y + 2n, z: AT.z }).map((w) => w.inside)).toEqual([undefined])
  })

  it('is cut at its region\u2019s walls, as it is drawn: past them a walker is held by nothing', () => {
    // A height-1 bag: a 2-gibson region, and the door 3 tall in it, from the
    // region's floor. It is drawn up to the region's top wall (lib/clip.ts,
    // the region cut is the walls): a walker two up, in the next region, is
    // held by nothing, nor three up.
    useShards.setState({ mine: [], discovered: { [DOOR]: { ...chest(DOOR, [['door', '1'], ...TAGS]), height: 1 } } })
    expect(wallItems(1)[0].uncut).toBe(false)
    for (const up of [2n, 3n]) {
      const high: Position = { x: AT.x, y: AT.y + up, z: AT.z + 3n }
      expect(stepLimit(high, 'z', -1, 10n, wallItemsAt(1, high)).reach, `${up} up`).toBe(10n)
    }
    // Inside the region, the same wall holds: the cut is what let it through.
    const low: Position = { x: AT.x, y: AT.y + 1n, z: AT.z + 3n }
    expect(stepLimit(low, 'z', -1, 10n, wallItemsAt(1, low)).reach).toBeLessThan(10n)
  })
})

describe('a door closed with CLOSE traps nobody (arkinox, 2026-11-01)', () => {
  // The door's room: the 64-gibson cube of height 6 that holds AT, which is its lowest corner.
  // In front (+z) is inside the room; behind (-z) is outside it.
  const P = (dx: bigint, dy: bigint, dz: bigint): Position => ({ x: AT.x + dx, y: AT.y + dy, z: AT.z + dz })
  const INSIDE_ROOM = P(0n, 1n, 3n)
  const OUTSIDE_ROOM = P(0n, 1n, -2n)
  const step = (at: Position, dir: 1 | -1, n = 10n): bigint => stepLimit(at, 'z', dir, n, wallItemsAt(1, at)).reach
  const rememberClosed = (me: string, doorId: string, lock: string): void => { void writeClosed([{ owner: me, doorId, lock, room: '', shut: true }]) }
  const close = (): void => { rememberOpened(ME, DOOR, LOCK, []); rememberClosed(ME, DOOR, LOCK) }

  it('is a wall again, as its closed look', () => {
    close()
    expect(doorWalls(1)).toEqual([doorWallKey(DOOR)])
    expect(wallItems(1).find((w) => w.key === doorWallKey(DOOR))!.closedRoom).toBe(6)
  })

  it('a walker inside its room walks out through the doorway', () => {
    close()
    expect(step(INSIDE_ROOM, -1)).toBe(10n)
  })

  it('a walker inside its slab steps out either way', () => {
    close()
    for (const at of [P(0n, 1n, 0n), P(0n, 2n, 0n)]) {
      expect(step(at, 1, 5n)).toBe(5n)
      expect(step(at, -1, 5n)).toBe(5n)
    }
  })

  it('a walker outside its room is stopped by it, as by any closed door', () => {
    close()
    expect(step(OUTSIDE_ROOM, 1)).toBeLessThan(10n)
  })

  it('a door never opened is as it was: it holds a walker inside its room too', () => {
    expect(step(INSIDE_ROOM, -1)).toBeLessThan(10n)
    expect(wallItems(1).find((w) => w.key === doorWallKey(DOOR))!.closedRoom).toBeUndefined()
  })

  it('another identity\u2019s close changes nothing for you', () => {
    rememberOpened('9'.repeat(64), DOOR, LOCK, [])
    rememberClosed('9'.repeat(64), DOOR, LOCK)
    expect(step(INSIDE_ROOM, -1)).toBeLessThan(10n)
  })

  it('OPEN again lets everyone through, as before', () => {
    close()
    rememberOpened(ME, DOOR, LOCK, [])
    expect(doorWalls(1)).toEqual([])
    expect(step(OUTSIDE_ROOM, 1)).toBe(10n)
  })
})
