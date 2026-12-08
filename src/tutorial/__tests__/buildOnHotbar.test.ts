/**
 * buildOnHotbar.test.ts - the tour's BUILD SOMETHING step on the hotbar (tutorial/buildRoute.ts; owner, 2026-12-08:
 * "This could be simplified by putting an owned shard into the hotbar to place, and showing the right interface").
 *
 * The step stands the player in MAIN, EQUIPs a shard of theirs into the first empty slot and chooses it, and points at
 * each press as it comes: PLACE, then the cards' PLACE; another slot chosen points back at the shard's; the saved
 * hotbar still being read waits; a shard already in hand is used as it is. Real tutorial, terrain, shard and workshop
 * stores; the pad's mode machine is mocked (only what the step asks of it is watched); relays mocked; nothing is sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publish: vi.fn(async () => ({ ok: true, accepted: [] })), publishMany: vi.fn(async () => ({ ok: true, accepted: [] })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), queryEach: vi.fn(async () => []), relaySet: () => ['wss://relay.test'], readRelaySet: () => ['wss://relay.test'] }))
vi.mock('../../lib/contacts', async (orig) => ({ ...(await orig() as object), fetchContacts: vi.fn(async () => []), followsOf: vi.fn(async () => []) }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
// The pad's mode machine: MAIN entered (the step's home) is counted, and MAIN is what the pad reads after.
const pad = vi.hoisted(() => ({ mode: 'walk' as string, entered: 0 }))
vi.mock('../../store/padMode', async (orig) => {
  const real = await orig<typeof import('../../store/padMode')>()
  return {
    ...real,
    currentPadMode: () => pad.mode,
    switchMode: (to: string) => { pad.mode = to },
    enterTerrainMode: () => { pad.entered++; pad.mode = 'terrain'; return true },
  }
})

import { useTutorial } from '../../store/useTutorial'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useShards } from '../../store/useShards'
import { useCyberspace } from '../../store/useCyberspace'
import { useMenuIsOpen } from '../../hooks/useMenuOpen'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt, withHeld } from '../../lib/terrain/hotbarSlots'
import { TUTORIAL_SCRIPT } from '../script'
import { CARDS_PLACE } from '../buildRoute'

const T = () => useTutorial.getState()
const id = (): string => T().script.steps[T().index].id
const lantern = { id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 }

/** A hotbar with blocks in the first slots, slot 0 chosen. */
function bar(hotbar: number[], extra: Partial<Inventory> = {}): Inventory {
  return { ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3, 6: 2 }, slot: 0, ...extra }
}

/** MAIN's field, its saved hotbar read (`kept`), or still being read. */
function session(kept: 'memory' | 'loading'): void {
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept, db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { x: 0n, y: 0n, z: 0n } } } as unknown as TerrainSession)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
  pad.mode = 'walk'
  pad.entered = 0
  useCyberspace.setState({ live: false, spectate: null })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  useWorkshop.setState({ shards: [lantern as never] })
  useMenuIsOpen.setState({ open: false })
  session('memory')
  useTerrain.setState({ active: true, sheet: false, inventory: bar([5, 6]), message: null })
  useTutorial.setState({ script: TUTORIAL_SCRIPT, doneChoices: [] })
})
afterEach(() => {
  T().pause()
  if (useShards.getState().pending) useShards.getState().cancelDeploy()
  setTerrainSession(null)
  useTerrain.setState({ active: false })
  vi.useRealTimers()
})

describe('BUILD SOMETHING on the hotbar', () => {
  it('stands in MAIN, puts the shard in the first empty slot, chooses it, and points at PLACE', async () => {
    await import('../buildRoute')
    T().start({ at: 'choice' })
    T().choose('build')
    expect(id()).toBe('build-place')
    expect(pad.entered).toBeGreaterThan(0)
    const inv = useTerrain.getState().inventory
    // Slots 1 and 2 hold blocks: the shard goes into slot 3, chosen; the blocks stay.
    expect(heldAt(inv, 2)).toMatchObject({ kind: 'shard', id: 'lantern-1' })
    expect(inv.slot).toBe(2)
    expect(inv.hotbar.slice(0, 2)).toEqual([5, 6])
    // No finger here (touchCapable false): E, the shard's slot glowing.
    expect(T().stepNote).toBe('Your Lantern is in slot 3. Look where it should go, then press E (or right click).')
    expect(T().stepHighlight).toBe('.terrain-hotbar [data-hotbar-slot="2"]')
  })

  it('another slot chosen points back at the shard\'s slot; the cards up point at their PLACE; placed is done and stays for FINISH', async () => {
    await import('../buildRoute')
    T().start({ at: 'choice' })
    T().choose('build')
    useTerrain.getState().selectSlot(0)
    expect(T().stepNote).toMatch(/Lantern is in slot 3\. Tap it\./)
    expect(T().stepHighlight).toBe('.terrain-hotbar [data-hotbar-slot="2"]')
    useTerrain.getState().selectSlot(2)
    expect(T().stepNote).toMatch(/press E/)
    // PLACE: the shard lined up, the cards up.
    useShards.getState().startDeployShard('lantern-1')
    expect(useShards.getState().pending).not.toBeNull()
    expect(T().stepHighlight).toBe(CARDS_PLACE)
    // The cards' own word for a shard (hud/DeployBar.tsx).
    expect(T().stepNote).toBe('Move it with the arrows if you like, then tap HIDE.')
    expect(T().done).toBe(false)
    useShards.setState({ placedLast: { pending: null, spot: 'x', count: 1 } as never })
    expect(T().done).toBe(true)
    vi.advanceTimersByTime(5000)
    expect(id()).toBe('build-place')
  })

  it('FINISH stands the copy lined up again (AGAIN) down, as DONE does; BACK keeps what the player lined up and never placed', async () => {
    await import('../buildRoute')
    T().start({ at: 'choice' })
    T().choose('build')
    useShards.getState().startDeployShard('lantern-1')
    const lined = useShards.getState().pending
    // Placed: the same thing lined up again, the cards docked with DONE.
    useShards.setState({ placedLast: { pending: lined, spot: 'x', count: 1 } as never })
    expect(T().done).toBe(true)
    T().next()
    expect(id()).toBe('choice')
    expect(useShards.getState().pending).toBeNull()
    // Again, but backed out before placing: the cards stay, the player's to place or cancel.
    T().choose('build')
    useShards.setState({ placedLast: null })
    useShards.getState().startDeployShard('lantern-1')
    T().back()
    expect(id()).toBe('choice')
    expect(useShards.getState().pending).not.toBeNull()
  })

  it('the menu or the bag open over the hotbar: its ✕ first', async () => {
    await import('../buildRoute')
    T().start({ at: 'choice' })
    T().choose('build')
    useMenuIsOpen.setState({ open: true })
    expect(T().stepNote).toBe('Close the menu.')
    useMenuIsOpen.setState({ open: false })
    useTerrain.setState({ sheet: true })
    expect(T().stepNote).toBe('Close the bag.')
    expect(T().stepHighlight).toBe('.terrain-sheet .modal-close')
  })

  it('a hotbar a newer version saved refuses the shard once: its own line, and it is not asked again', async () => {
    await import('../buildRoute')
    const real = useTerrain.getState().toSlot
    const toSlot = vi.fn(() => false)
    useTerrain.setState({ toSlot })
    try {
      T().start({ at: 'choice' })
      T().choose('build')
      expect(toSlot).toHaveBeenCalledTimes(1)
      expect(T().stepNote).toMatch(/saved by a newer version/)
      vi.advanceTimersByTime(2000)
      useMenuIsOpen.setState({ open: true })
      useMenuIsOpen.setState({ open: false })
      expect(toSlot).toHaveBeenCalledTimes(1)
    } finally {
      useTerrain.setState({ toSlot: real })
    }
  })

  it('a workshop read landing after the step is left writes nothing', async () => {
    await import('../buildRoute')
    const storage = await import('../../store/workshopStorage')
    let land: (m: never) => void = () => {}
    vi.spyOn(storage, 'workshopRead').mockReturnValue(new Promise((r) => { land = r as never }))
    T().start({ at: 'choice' })
    T().choose('build')
    T().back()
    expect(id()).toBe('choice')
    const before = useTerrain.getState().inventory
    useWorkshop.setState({ shards: [] })
    land('memory' as never)
    await Promise.resolve(); await Promise.resolve()
    expect(T().stepNote ?? '').not.toMatch(/Make one in the workshop/)
    expect(useTerrain.getState().inventory).toBe(before)
  })

  it('waits for the saved hotbar before it equips (the read would put it back), then equips', async () => {
    await import('../buildRoute')
    session('loading')
    T().start({ at: 'choice' })
    T().choose('build')
    expect(heldAt(useTerrain.getState().inventory, 2)).toBeNull()
    expect(T().stepNote).toBe('Putting a shard in your hotbar.')
    session('memory')
    vi.advanceTimersByTime(500)
    expect(heldAt(useTerrain.getState().inventory, 2)).toMatchObject({ kind: 'shard', id: 'lantern-1' })
    expect(T().stepNote).toMatch(/Lantern is in slot 3/)
  })

  it('a shard in hand already is the one placed: nothing is moved', async () => {
    await import('../buildRoute')
    useTerrain.setState({ inventory: withHeld(bar([5, 6]), { kind: 'shard', id: 'lantern-1', name: 'Lantern' }, 7) })
    const before = useTerrain.getState().inventory
    T().start({ at: 'choice' })
    T().choose('build')
    expect(useTerrain.getState().inventory).toBe(before)
    expect(T().stepNote).toMatch(/Lantern is in slot 8/)
  })

  it('an item in hand (a key from ITEMS) is never the one placed: the shard goes on the bar and is chosen', async () => {
    await import('../buildRoute')
    const { useInventory } = await import('../../store/useInventory')
    useInventory.setState((s) => ({ items: { ...s.items, 'key-1': { id: 'key-1', type: 'message', name: 'Door key', text: 'k' } as never } }))
    useTerrain.setState({ inventory: withHeld(bar([5, 6]), { kind: 'item', id: 'key-1', name: 'Door key' }, 4) })
    T().start({ at: 'choice' })
    T().choose('build')
    const inv = useTerrain.getState().inventory
    expect(heldAt(inv, 4)).toMatchObject({ kind: 'item', id: 'key-1' })
    expect(heldAt(inv, inv.slot)).toMatchObject({ kind: 'shard', id: 'lantern-1' })
    expect(T().stepNote).toMatch(/Lantern/)
  })

  it('no shard at all once the workshop is read: the line says to make one, nothing glows', async () => {
    await import('../buildRoute')
    const storage = await import('../../store/workshopStorage')
    vi.spyOn(storage, 'workshopRead').mockResolvedValue('memory' as never)
    useWorkshop.setState({ shards: [] })
    T().start({ at: 'choice' })
    T().choose('build')
    await vi.waitFor(() => expect(T().stepNote).toMatch(/Make one in the workshop/))
    expect(T().stepHighlight).toBeNull()
  })

  it('FINISH after a placement from the bag never opens the bag again over the choices', async () => {
    await import('../buildRoute')
    const { useStash } = await import('../../hud/stash')
    T().start({ at: 'choice' })
    T().choose('build')
    const { useBagOpen } = await import('../../terrain/bagOpen')
    // The bag's way back, lent as it loads in the app.
    await import('../../terrain/openBag')
    // Lined up from the BAG's SHARDS (its way back kept), then placed: the AGAIN copy stays docked, DONE goes to the bag.
    useBagOpen.setState({ returnTo: { tab: 'shards' } as never })
    useShards.getState().startDeployShard('lantern-1')
    const pending = useShards.getState().pending
    useShards.setState({ deployStatus: 'done', placedLast: { pending, spot: 'x', count: 1 } as never })
    expect(useStash.getState().doneTo).toMatchObject({ to: 'bag' })
    T().next()
    expect(id()).toBe('choice')
    expect(useShards.getState().pending).toBeNull()
    expect(useStash.getState().doneTo).toBeNull()
    vi.advanceTimersByTime(2000)
    expect(useTerrain.getState().sheet).toBe(false)
  })
})
