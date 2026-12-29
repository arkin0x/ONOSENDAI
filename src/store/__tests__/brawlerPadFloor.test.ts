/**
 * brawlerPadFloor.test.ts - standing on the Brawler's WORK PAD with GRAVITY on (owner, 2026-12-29: "when i turn on
 * gravity, i fall thorugh the build pad"; again: "i should be able to stand with gravity on the build pad").
 *
 * The cause: the pad was one of WALK's walls placed off any aligned corner, and WALK reads a wall only inside its region
 * (the aligned cube of its height round where it is placed). Where the pad straddled that region's border, the part
 * outside held nobody. Now it is cut into one wall per aligned 32-cube and given to WALK as its extra solids
 * (store/walkWalls.ts setExtraWalls), so it holds wherever it is set down. In a real TERRAIN field, the room dug out
 * under the pad so nothing but the pad can hold you:
 *
 * - standing with gravity on, wherever the pad is set down (several offsets from the chunk grid);
 * - stepping off the edge falls; a pad block one high is climbed, three high stops you; a jump lands back on the pad,
 *   and a jump onto a block lands on it;
 * - the pad stowed under you: you fall from where you stand;
 * - a reload with the pad set down: you stand on it at once.
 *
 * Nothing is published: the relay is mocked.
 *
 * - finding 3: setting the WORK PAD down, boarding the ship on it and getting out onto it move the walker with the
 *   walk's own checks (store/useWalk.ts walkerPlaceable: h12, this machine's budget, the planner's walkCrosses). A hop a
 *   WALK step would not make is refused with one short line, and the walker stays where it is;
 * - finding 4: a pad holds at most PAD_MAX_BLOCKS; PLACE past it says PAD_FULL;
 * - note 1: a survey that fills the walker's own cell still lets THE WAY OUT free them (useSeatUtility.ts seatTick).
 *
 * Nothing is published: the relay is mocked.
 */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

import { useCyberspace } from '../useCyberspace'
import { placeWalker, useWalk, walkerPlaceable } from '../useWalk'
import { headNow, offsetOf, setTerrainSession, terrainSession, useTerrain } from '../useTerrain'
import { enterShip, exitShip, useShip } from '../useShip'
import { NO_HOP_PAD, NO_HOP_SHIP, onPadArea, stowWorkPad, toggleWorkPad, useWorkPad } from '../workPadStore'
import { resetSeatUtilityForTest, seatTick } from '../useSeatUtility'
import { BRAWLER } from '../../lib/ships/shipDef'
import { PAD_FULL, PAD_MAX_BLOCKS, layoutCount, layoutWith, padCell, type PadLayout } from '../../lib/ships/workPad'
import { padWall, padLocal, type PadBox } from '../../lib/ships/workPad'
import { fallState, tickFall } from '../useWalk'
import { wallsBuilt } from '../walkWalls'
import { NO_ROOM_PAD, loadPlace } from '../workPadStore'
import { airRefusal, placeRule } from '../useTerrain'
import { walkFacing } from '../../lib/walkEye'
import { takeWalkFace } from '../../lib/walkLook'
import { BRAWLER as SHIP } from '../../lib/ships/shipDef'
import { SHIP_IN_WAY, inPadArea, padBack } from '../../lib/ships/workPad'
import { escapeState } from '../../lib/ships/ultrasurvey'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { withShip } from '../../lib/terrain/terrainDb'
import type { Position } from '../../lib/space'

let identityNo = 0
let HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const walkCrossesOriginal = useCyberspace.getState().walkCrosses
const here = (): [number, number, number] => offsetOf(terrainSession!, headNow())
const same = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z
/**
 * The walk's open segment gone out, as after the first step (the chain at where you stand): a move back to where it
 * began would otherwise owe nothing, and is rightly allowed whatever the line between.
 */
const settled = (): void => {
  const at = { ...useCyberspace.getState().cursor }
  useWalk.setState({ open: null, queue: [] })
  useCyberspace.setState({ position: at, anchor: at })
}

/** TERRAIN open round HEAD, a wide room dug round you (room for the pad behind the ship whichever way it points), WALK on, the Brawler on the bar and chosen. */
async function ready(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  const s = terrainSession!
  const at = here()
  for (let x = -24; x <= 24; x++) for (let y = -3; y <= 8; y++) for (let z = -24; z <= 24; z++) s.world.setCs(at[0] + x, at[1] + y, at[2] + z, 0)
  s.version++
  useWalk.getState().enter()
  const inv = withShip({ ...T().inventory, counts: { ...T().inventory.counts, 1: 600 } }, BRAWLER, 'granted')
  const bar = [...inv.hotbar]
  bar[0] = BRAWLER.itemId
  bar[1] = 1
  useTerrain.setState({ inventory: { ...inv, hotbar: bar, slot: 0 } })
}

/** Seated in the Brawler. */
async function seated(): Promise<void> {
  await ready()
  expect(useCyberspace.getState().walking).toBe(true)
  expect(enterShip(BRAWLER)).toBe(true)
}

beforeEach(async () => {
  vi.useRealTimers()
  exitShip()
  stowWorkPad()
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false, message: null })
  identityNo++
  const A = identityNo.toString(16).padStart(64, 'd')
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, walkCrosses: walkCrossesOriginal })
})
afterEach(() => {
  useCyberspace.setState({ walkCrosses: walkCrossesOriginal })
  exitShip()
  stowWorkPad()
  resetSeatUtilityForTest()
  useWalk.getState().exit()
})


const BASE = { ...HEAD }
const pad = (): PadBox => useWorkPad.getState().pad!
/** Where you stand in the pad's own axes (u, h, v), or null off it. */
const onIt = (): [number, number, number] | null => padLocal(pad(), ...here())
/** The pad's blocks, as your bag keeps them. */
const putBlocks = (cells: Array<[number, number, number]>): void => {
  const kind = useWorkPad.getState().placed!.kind
  let l: PadLayout | null = null
  for (const [u, h, v] of cells) l = layoutWith(l, u, h, v, 1, 100 + cells.length)
  useTerrain.setState({ inventory: { ...T().inventory, pads: { ...T().inventory.pads, [kind]: l! } } })
}

/** The Brawler's pad set down round HEAD shifted by (dx, dy, dz), you on it, its walls built, GRAVITY on. */
async function onPad(dx = 0, dy = 0, dz = 0): Promise<void> {
  HEAD = { x: BASE.x + BigInt(dx), y: BASE.y + BigInt(dy), z: BASE.z + BigInt(dz) }
  useCyberspace.setState({ position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD } })
  await seated()
  expect(toggleWorkPad()).toBe(true)
  settled()
  await wallsBuilt()
  expect(onIt()).not.toBeNull()
  useWalk.getState().setGravity(true)
  await wallsBuilt()
}

/** The walk's clock, held by the test so a fall can be run out. */
let clock = 5_000_000
function fallOut(maxMs = 20_000): void {
  for (let t = 0; t < maxMs && fallState(); t += 16) { clock += 16; tickFall() }
}

afterEach(() => { HEAD = { ...BASE }; vi.restoreAllMocks() })

describe('standing on the work pad with GRAVITY on', () => {
  for (const [dx, dy, dz] of [[0, 0, 0], [16, 0, 0], [5, 20, 0], [0, 0, 13], [27, 9, 19], [31, 31, 31]]) {
    it(`holds you wherever it is set down (shifted ${dx}, ${dy}, ${dz} from the chunk grid)`, async () => {
      await onPad(dx, dy, dz)
      expect(fallState()).toBeNull()
      // Walked about on it: still on its floor, never falling.
      const start = onIt()!
      for (const n of ['left', 'left', 'away', 'right', 'right', 'right', 'toward', 'toward'] as const) {
        useWalk.getState().press(n)
        expect(fallState()).toBeNull()
        expect(onIt()?.[1]).toBe(0)
      }
      expect(onIt()).not.toEqual(start)
    })
  }

  it('stepping off its edge falls', async () => {
    await onPad(16, 0, 0)
    for (let k = 0; k < 20 && onIt(); k++) {
      useWalk.getState().press('right')
      if (onIt()) expect(fallState()).toBeNull()
    }
    expect(onIt()).toBeNull()
    expect(fallState()).not.toBeNull()
  })

  it('its blocks are solid: one high is climbed, three high stops you', async () => {
    await onPad(5, 20, 0)
    const [u, , v] = onIt()!
    putBlocks([[u + 1, 0, v], [u - 1, 0, v], [u - 1, 1, v], [u - 1, 2, v]])
    await wallsBuilt()
    expect(fallState()).toBeNull()
    // Into the wall of three: you stay where you are, on the floor.
    useWalk.getState().press('left')
    expect(onIt()).toEqual([u, 0, v])
    // Onto the one-high block: you stand on it.
    useWalk.getState().press('right')
    expect(onIt()).toEqual([u + 1, 1, v])
    expect(fallState()).toBeNull()
  })

  it('a jump lands back on the pad, and a jump onto a block lands on it', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    await onPad(27, 9, 19)
    const [u, , v] = onIt()!
    useWalk.getState().press('up')
    expect(fallState()).not.toBeNull()
    fallOut()
    expect(fallState()).toBeNull()
    expect(onIt()).toEqual([u, 0, v])
    // A block two high beside you (too high to step onto): jumped onto.
    putBlocks([[u + 1, 0, v], [u + 1, 1, v]])
    await wallsBuilt()
    useWalk.getState().press('up')
    for (let t = 0; t < 2000 && fallState() && !(onIt()![1] >= 2); t += 16) { clock += 16; tickFall() }
    useWalk.getState().press('right')
    fallOut()
    expect(fallState()).toBeNull()
    expect(onIt()).toEqual([u + 1, 2, v])
  })

  it('stowed while you stand on it: you fall from where you stand', async () => {
    await onPad(0, 0, 13)
    const at = here()
    expect(fallState()).toBeNull()
    stowWorkPad()
    expect(fallState()).not.toBeNull()
    expect(fallState()!.start).toEqual(useCyberspace.getState().cursor)
    expect(here()).toEqual(at)
  })

  it('a reload with it set down: you stand on it at once', async () => {
    await onPad(16, 0, 0)
    const at = { ...useCyberspace.getState().cursor }
    const me = useCyberspace.getState().identity.pubkey
    // The page goes: WALK and TERRAIN with it, and everything this module worked out.
    useWalk.getState().exit()
    await T().exit()
    setTerrainSession(null)
    padWall.items = []; padWall.field = null; padWall.block = null; padWall.floor = null
    useWorkPad.setState({ placed: null, pad: null })
    // And comes back: the pad as kept on this device, TERRAIN, the same room, WALK with GRAVITY on.
    useWorkPad.setState({ placed: loadPlace(me) })
    expect(useWorkPad.getState().placed).not.toBeNull()
    await T().enter()
    const s = terrainSession!
    const c = offsetOf(s, HEAD)
    for (let x = -24; x <= 24; x++) for (let y = -3; y <= 8; y++) for (let z = -24; z <= 24; z++) s.world.setCs(c[0] + x, c[1] + y, c[2] + z, 0)
    s.version++
    useWalk.setState({ gravity: true })
    useWalk.getState().enter()
    await wallsBuilt()
    expect(same(useCyberspace.getState().cursor, at)).toBe(true)
    expect(onIt()).not.toBeNull()
    expect(fallState()).toBeNull()
    useWalk.getState().press('left')
    expect(fallState()).toBeNull()
    expect(onIt()?.[1]).toBe(0)
  })
})

describe('where it is set down: out the back of the ship, the hull outside its guards (owner, 2026-12-29)', () => {
  const deg = (d: number): { x: number; y: number; z: number } => ({ x: Math.sin((d * Math.PI) / 180), y: 0, z: -Math.cos((d * Math.PI) / 180) })
  afterEach(() => { walkFacing.valid = false; walkFacing.forward = { x: 0, y: 0, z: -1 } })

  for (const d of [0, 30, 60]) {
    it(`turned ${d} degrees: behind it (the grid way nearest its back), you by its edge nearest the ship, facing in, the ship outside`, async () => {
      await seated()
      walkFacing.valid = true
      walkFacing.forward = deg(d)
      const ship = here()
      expect(toggleWorkPad()).toBe(true)
      const p = pad()
      const back = padBack([deg(d).x, deg(d).y, deg(d).z], p.down)
      expect(back).toEqual(d < 45 ? { i: 2, dir: 1 } : { i: 0, dir: -1 })
      // Every cell of the pad's area is past the ship along that way, by more than the hull's reach.
      const near = back.dir > 0 ? p.lo[back.i] - ship[back.i] : ship[back.i] - p.hi[back.i]
      expect(near - 0.5).toBeGreaterThan(SHIP.pad!.hull)
      for (let h = 0; h < 3; h++) expect(inPadArea(p, ship[0], ship[1] + h, ship[2])).toBe(false)
      // You: on its floor, one row in from the edge nearest the ship, across from it.
      const you = here()
      expect(onIt()?.[1]).toBe(0)
      expect(Math.abs(you[back.i] - ship[back.i])).toBe(near + 1)
      // Facing into the pad: the facing asked of the view (taken through plain axes, it points back at the camera).
      const t = takeWalkFace({ right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } })!
      expect(Math.sign(-t[back.i])).toBe(back.dir)
      // Between it and the ship is not leaving it.
      expect(onPadArea()).toBe(true)
    })
  }

  it('the room check is made where it goes: a block there, no pad (one line, nothing moves); a block where it used to go round the ship, no matter', async () => {
    await seated()
    walkFacing.valid = true
    walkFacing.forward = deg(0)
    const s = terrainSession!
    const ship = here()
    const from = { ...useCyberspace.getState().cursor }
    // In front of the ship, where a pad centred on it stood: no longer in the way.
    s.world.setCs(ship[0], ship[1], ship[2] - 5, 1)
    // Behind it, in the new pad's second layer.
    const behind: [number, number, number] = [ship[0] + 3, ship[1] + 1, ship[2] + 12]
    s.world.setCs(...behind, 1)
    s.version++
    useTerrain.setState({ message: null })
    expect(toggleWorkPad()).toBe(false)
    expect(T().message).toBe(NO_ROOM_PAD)
    expect(useWorkPad.getState().placed).toBeNull()
    expect(same(useCyberspace.getState().cursor, from)).toBe(true)
    s.world.setCs(...behind, 0)
    s.version++
    expect(toggleWorkPad()).toBe(true)
    expect(useWorkPad.getState().placed).not.toBeNull()
  })

  it('its blocks come out the same way round the pad wherever it goes, whichever way the ship points', async () => {
    await seated()
    walkFacing.valid = true
    walkFacing.forward = deg(0)
    expect(toggleWorkPad()).toBe(true)
    putBlocks([[2, 3, 4], [10, 5, 1]])
    const a = pad()
    const readA = [padWall.block!(...padCell(a, 2, 3, 4)), padWall.block!(...padCell(a, 10, 5, 1))]
    // Back in the seat, stowed, turned 60 degrees, out again.
    useTerrain.setState({ inventory: { ...T().inventory, slot: 0 } })
    settled()
    expect(enterShip(SHIP)).toBe(true)
    stowWorkPad()
    walkFacing.valid = true
    walkFacing.forward = deg(60)
    expect(toggleWorkPad()).toBe(true)
    const b = pad()
    expect(b.lo).not.toEqual(a.lo)
    expect([padWall.block!(...padCell(b, 2, 3, 4)), padWall.block!(...padCell(b, 10, 5, 1))]).toEqual(readA)
    expect(readA.every((id) => id > 0)).toBe(true)
  })
})

describe('the placement cursor on the pad says what PLACE does (owner, 2026-12-29: "the placement cursor is red but i get no error")', () => {
  it('its ghost is red exactly where PLACE refuses: valid on the pad, over a chunk nobody surveyed too; red in the ship, past the cap', async () => {
    await seated()
    walkFacing.valid = true
    walkFacing.forward = { x: 0, y: 0, z: -1 }
    expect(toggleWorkPad()).toBe(true)
    walkFacing.valid = false
    const s = terrainSession!
    const p = pad()
    const ship = offsetOf(s, useWorkPad.getState().placed!.at as Position)
    const bar = [...T().inventory.hotbar]
    bar[1] = 1
    useTerrain.setState({ inventory: { ...T().inventory, hotbar: bar, slot: 1 }, message: null })
    // Blocks carried the way the bag records them, so each one spent is counted against what you hold.
    T().carry(1, 100)
    const you = here()
    const eye: [number, number, number] = [you[0], you[1] + 1, you[2]]
    // A row of the pad's second layer, out along it, and on past its far edge; and the ship's own room.
    const cells: Array<[number, number, number]> = []
    for (let v = 0; v < 20; v++) cells.push([you[0] + 2, p.lo[1] + 2, p.lo[2] + v])
    cells.push([ship[0], ship[1], ship[2]], [ship[0] + 1, ship[1] + 1, ship[2]])
    let notYours = 0, valid = 0
    for (const cell of cells) {
      const ghost = airRefusal(s, { cell, eye })
      if (inPadArea(p, ...cell) && !s.world.slotAtCs(...cell)?.own) notYours++
      useTerrain.setState({ message: null })
      const placed = T().place(null, { cell, eye })
      expect([cell, ghost === null]).toEqual([cell, placed])
      if (placed) valid++
    }
    // The case the owner met: pad cells over a chunk that is not yours, valid to the cursor and to PLACE alike.
    expect(notYours).toBeGreaterThan(0)
    expect(valid).toBeGreaterThan(notYours - 1)
    expect(airRefusal(s, { cell: [ship[0], ship[1], ship[2]], eye })).toBe(SHIP_IN_WAY)
    // Past the cap: red, and PAD_FULL, as PLACE says.
    const kind = useWorkPad.getState().placed!.kind
    let l: PadLayout | null = null
    for (let h = 15; h >= 4 && layoutCount(l) < PAD_MAX_BLOCKS; h--) for (let u = 0; u < 16 && layoutCount(l) < PAD_MAX_BLOCKS; u++) for (let v = 0; v < 16 && layoutCount(l) < PAD_MAX_BLOCKS; v++) l = layoutWith(l, u, h, v, 1, 100)
    useTerrain.setState({ inventory: { ...T().inventory, pads: { ...T().inventory.pads, [kind]: l! } } })
    const free: [number, number, number] = [you[0] - 2, p.lo[1] + 2, p.lo[2] + 3]
    expect(airRefusal(s, { cell: free, eye })).toBe(PAD_FULL)
    expect(placeRule(s, free, 1, eye).why).toBe(PAD_FULL)
    expect(T().place(null, { cell: free, eye })).toBe(false)
  })
})
