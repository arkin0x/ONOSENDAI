/**
 * doorRoomsMain.test.ts - a DOOR made from MAKE in MAIN shows its red cube, and once sealed its room, while things are
 * placed (review of #1147). MAIN runs no Builder (store/mainPlace.ts), so DoorRooms draws while the cards are up over
 * MAIN and while a door just sealed holds the next placement to its height (useShards `deployInto`): after sealing you
 * see whether the next thing lands inside the room. End to end: MAKE's DOOR, PLACE DOOR, SEAL, back on MAKE, the next
 * thing aimed in the room and then out of it. The relay is a mock; no network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

const relay = vi.hoisted(() => ({ events: [] as Array<{ kind: number; pubkey: string; tags: string[][] }> }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async (_r: string[], ev: (typeof relay.events)[number]) => { relay.events.push(ev); return { ok: true } }),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [] }]),
  relaySet: () => ['wss://relay.test'],
}))
// MAIN is on screen: the pad's mode machine, watched only for what placing asks of it.
const pad = vi.hoisted(() => ({ mode: 'terrain' as string, views: 0 }))
vi.mock('../../store/padMode', async (orig) => ({
  ...(await orig<typeof import('../../store/padMode')>()),
  currentPadMode: () => pad.mode,
  switchMode: (to: string) => { pad.mode = to },
  enterTerrainMode: () => { pad.mode = 'terrain'; return true },
}))
vi.mock('../../hooks/useMouseLock', async (orig) => ({
  ...(await orig<typeof import('../../hooks/useMouseLock')>()),
  mouseLocked: () => false,
  freeMouse: () => {},
  recapture: () => true,
  recaptureSoon: () => false,
}))
// Past the tour (store/placeSession.ts buildRetired).
vi.mock('../../store/modeOrder', async (orig) => ({ ...(await orig<typeof import('../../store/modeOrder')>()), customModesApply: () => true }))
vi.mock('../../store/viewToggle', async (orig) => ({ ...(await orig<typeof import('../../store/viewToggle')>()), openViewAt: () => { pad.views++; pad.mode = 'view' } }))

import { forgeKey } from '../../lib/chests'
import { buildAt, buildPlane, buildStepOf } from '../../lib/buildCursor'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { makeTile } from '../../hud/BagMake'
import { useStash } from '../../hud/stash'
import { resetDoorSecrets } from '../../store/doorSecrets'
import '../../store/placeSession'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { useShards } from '../../store/useShards'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { bagClosed, useBagOpen } from '../../terrain/bagOpen'
import { openBagOnMake } from '../../terrain/openBag'
import { inRoom, roomSpecs, roomsShown, type RoomSpec } from '../DoorRooms'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const origin = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }
const HEIGHT = 4

/** What DoorRooms draws now, read from the stores as it reads them. */
function drawn(): RoomSpec[] {
  const c = C()
  const sh = S()
  return roomSpecs({
    building: roomsShown(useBuilder.getState().active, c.placeAim, sh.deployInto),
    mine: sh.mine, me: c.identity.pubkey, plane: buildPlane(c), cursor: buildAt(c), step: buildStepOf(c),
    height: sh.deployHeight, chosenRoom: sh.deployDoorHeight, leaveOut: sh.deployLeaveOut, snap: sh.deployRoomSnap, pending: sh.pending,
  })
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms))
/** The cross on the top face of the block at `cell`: anything placed goes in the cell above it. */
const lookAt = (cell: [number, number, number]) => { terrainCursor.hit = { cell, normal: [0, 1, 0], distance: 2 } }

beforeEach(() => {
  relay.events = []
  localStorage.removeItem('onosendai:door-secrets')
  resetDoorSecrets()
  useShards.setState({ mine: [], pending: null, chestBack: null, deployHeight: 0, deployStatus: 'idle', deployError: null, deployLeaveOut: [], deployRoomSnap: null, deployInto: null, placedLast: null })
  useBuilder.getState().exit()
  useInventory.setState({ owner: C().identity.pubkey, items: {}, storage: 'memory' })
  useCyberspace.setState({ live: true, cursor: origin, position: origin, anchor: origin, spectate: null, transit: null, placeAim: null })
  setTerrainSession({ owner: C().identity.pubkey || 'local', plane: C().plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin } } as unknown as TerrainSession)
  lookAt([1, 2, 3])
  terrainCursor.air = null
  terrainCursor.ahead = [0, 0, 3]
  pad.mode = 'terrain'
  pad.views = 0
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  useStash.getState().close()
  useShards.getState().cancelDeploy()
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null })
  useCyberspace.setState({ placeAim: null })
  useShards.setState({ deployInto: null })
  setTerrainSession(null)
  terrainCursor.hit = null
  terrainCursor.ahead = null
})

describe('a DOOR made from MAKE in MAIN (review of #1147)', () => {
  it('shows its red cube while placed, and after the seal its room, so you see where the next thing lands', async () => {
    // MAKE's DOOR, in MAIN: the cards come up over MAIN at the crosshair, with no Builder and no VIEW.
    openBagOnMake()
    makeTile('door')
    expect(S().pending).toMatchObject({ type: 'chest', door: true })
    expect(useBuilder.getState().active).toBe(false)
    expect(pad.mode).toBe('terrain')
    const aim = C().placeAim!
    expect(aim).not.toBeNull()
    // The red cube follows the height, at the aim.
    S().setDeployHeight(HEIGHT)
    const cube = drawn().find((r) => r.key === 'placing')
    expect(cube).toMatchObject({ height: HEIGHT, depth: 1 })
    expect(inRoom(aim, cube!.at, HEIGHT)).toBe(true)

    // PLACE DOOR, then SEAL in the chest composer.
    S().placeChest()
    expect(useStash.getState().chest).toBe(true)
    expect(drawn().some((r) => r.key === 'placing')).toBe(true)
    const lock = forgeKey('Silver Key')
    await S().sealPlacedChest({ name: 'North Door', lock: { pubkey: lock.itemPubkey, label: lock.name }, requires: 'the Silver Key', contents: [] })
    expect(S().deployError).toBeNull()
    const door = S().mine.find((d) => d.chest?.door !== undefined)!
    expect(door).toBeDefined()
    expect(S().deployInto).toBe(HEIGHT)
    expect(useBuilder.getState().active).toBe(false)

    // Back on MAKE: the room stays drawn behind the bag.
    await tick()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('make')
    expect(drawn().map((r) => r.key)).toEqual([door.eventId])

    // The next thing, aimed at the same spot: its room is drawn and the aim stands inside it.
    makeTile('message')
    expect(useStash.getState().message).toBe(true)
    S().startDeployMessage('behind the north door')
    expect(S().pending).toMatchObject({ type: 'message' })
    const next = C().placeAim!
    expect(next).not.toBeNull()
    const [room] = drawn()
    expect(room.key).toBe(door.eventId)
    expect(inRoom(next, room.at, room.height)).toBe(true)

    // Aimed far off (the aim follows the cross: scene/TerrainLayer.tsx followAim): the room still shows, the aim outside it.
    const far = { ...next, x: next.x + (1n << BigInt(HEIGHT + 2)) }
    useCyberspace.setState({ placeAim: far })
    expect(drawn().map((r) => r.key)).toEqual([door.eventId])
    expect(inRoom(far, room.at, room.height)).toBe(false)
  })

  it('another identity: the sealed door\'s room height held in MAIN, and AGAIN, go with the switch, and nothing is drawn', async () => {
    const was = { ...C().identity }
    try {
      openBagOnMake()
      makeTile('door')
      S().setDeployHeight(HEIGHT)
      S().placeChest()
      const lock = forgeKey('Silver Key')
      await S().sealPlacedChest({ name: 'North Door', lock: { pubkey: lock.itemPubkey, label: lock.name }, requires: 'the Silver Key', contents: [] })
      expect(S().deployInto).toBe(HEIGHT)
      await tick()
      expect(drawn()).toHaveLength(1)
      useCyberspace.setState({ identity: { pubkey: 'c3'.repeat(32), npub: 'npub-other' } })
      expect(S().deployInto).toBeNull()
      expect(S().placedLast).toBeNull()
      expect(drawn()).toEqual([])
    } finally {
      useCyberspace.setState({ identity: was })
    }
  })

  it('another identity after DONE over MAIN: AGAIN is gone, and mid-placement the copy lined up stands down', async () => {
    const was = { ...C().identity }
    try {
      openBagOnMake()
      makeTile('message')
      S().startDeployMessage('only mine')
      expect(C().placeAim).not.toBeNull()
      await S().deploy()
      expect(S().deployError).toBeNull()
      // The copy lined up again over MAIN, with AGAIN kept.
      expect(S().pending).toMatchObject({ type: 'message', text: 'only mine' })
      expect(S().placedLast).not.toBeNull()
      useCyberspace.setState({ identity: { pubkey: 'c3'.repeat(32), npub: 'npub-other' } })
      expect(S().pending).toBeNull()
      expect(S().placedLast).toBeNull()
      expect(C().placeAim).toBeNull()
      // Back as the first identity, placed and DONE: the switch still takes AGAIN.
      useCyberspace.setState({ identity: was })
      makeTile('message')
      S().startDeployMessage('only mine again')
      await S().deploy()
      useShards.getState().cancelDeploy(false)
      expect(S().placedLast).not.toBeNull()
      useCyberspace.setState({ identity: { pubkey: 'c3'.repeat(32), npub: 'npub-other' } })
      expect(S().placedLast).toBeNull()
    } finally {
      useCyberspace.setState({ identity: was })
    }
  })

  it('an item lined up over MAIN: the switch stands it down and takes its key away; switching back finds it as a draft', () => {
    const was = { ...C().identity }
    try {
      openBagOnMake()
      makeTile('key')
      const key = forgeKey('Brass Key')
      S().startDeployKey(key)
      expect(C().placeAim).not.toBeNull()
      expect(useBuilder.getState().active).toBe(false)
      useCyberspace.setState({ identity: { pubkey: 'c3'.repeat(32), npub: 'npub-other' } })
      expect(S().pending).toBeNull()
      expect(C().placeAim).toBeNull()
      expect(useBuilder.getState().itemDraft).toBeNull()
      useCyberspace.setState({ identity: was })
      expect(useBuilder.getState().itemDraft).toMatchObject({ type: 'key', key: { itemPubkey: key.itemPubkey } })
    } finally {
      useCyberspace.setState({ identity: was })
      useBuilder.setState({ itemDraft: null, messageDraft: null })
    }
  })

  it('nothing is drawn in MAIN while nothing is being placed', () => {
    useShards.setState({ mine: [] })
    expect(roomsShown(false, null, null)).toBe(false)
    expect(drawn()).toEqual([])
  })
})
