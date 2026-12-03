/**
 * hotbarBuild.test.tsx - the same hotbar in BUILD (build plan step 4;
 * hud/BuildBar.tsx, store/hotbarPlace.ts): the slots in place of the button
 * row, the makers under TOOLS, PLACE (Space) putting a block at the build
 * cursor within 16 of you at 2^0 and a typed slot's cards anywhere, a block
 * slot dimmed with its line past reach, and 1 to 9 in HOP opening BUILD.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled, type Host } from '../../test/elementRoot'

const pad = vi.hoisted(() => ({ mode: 'hop' as string, switched: [] as string[] }))
vi.mock('../../store/padMode', async (orig) => {
  const real = await orig<typeof import('../../store/padMode')>()
  return {
    ...real,
    currentPadMode: () => pad.mode,
    switchMode: (to: string) => { pad.switched.push(to); pad.mode = to },
    enterTerrainMode: () => { pad.mode = 'terrain'; return true },
  }
})

import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { HotbarSlots, tapSlot, useViewLine } from '../Hotbar'
import { BLOCKS_AT_ZERO, BLOCKS_IN_REACH, BLOCKS_OWN_PLANE, CHOOSE_FIRST, buildBlockWhy, hopToBuildWith, hotbarOffered, placeHeldInBuild } from '../../store/hotbarPlace'
import { useCyberspace } from '../../store/useCyberspace'
import { useWorkshop } from '../../store/useWorkshop'
import { useShards } from '../../store/useShards'
import { useStash } from '../../hud/stash'
// Imported before any test stubs the window: a library under it reads the browser once, as it loads.
import { BuildBar } from '../../hud/BuildBar'
import { useBuilder } from '../../store/useBuilder'
import { effectiveModes, TEACHING_MODES } from '../../store/modeOrder'
import { useNewcomer } from '../../newcomer/useNewcomer'

const shardEntry: HeldEntry = { kind: 'shard', id: 'lantern-1', name: 'Lantern' }

function bar(hotbar: number[], extra: Partial<Inventory> = {}): Inventory {
  return { ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3 }, ...extra }
}
const slotButtons = (all: Host[]): Host[] => all.filter((h) => h.type === 'button' && String(h.props.className ?? '').includes('terrain-slot'))

let cursorBefore = useCyberspace.getState().cursor
let scaleBefore = useCyberspace.getState().scaleExp

beforeEach(() => {
  const cs = useCyberspace.getState()
  cursorBefore = cs.cursor
  scaleBefore = cs.scaleExp
  // A field read and never ready, so the field's follow leaves it be (as in hotbarAnything.test.tsx).
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: () => {}, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
  useTerrain.setState({ inventory: bar([5]), message: null })
  useCyberspace.setState({ scaleExp: 0, cursor: { ...cs.position, x: cs.position.x + 3n } })
  pad.mode = 'hop'
  pad.switched = []
})
afterEach(() => {
  vi.unstubAllGlobals()
  useCyberspace.setState({ cursor: cursorBefore, scaleExp: scaleBefore })
  useShards.getState().cancelDeploy()
  useStash.getState().close()
  setTerrainSession(null)
})

describe('blocks in BUILD', () => {
  it('go at the build cursor within 16 of you at 2^0; past reach or at another zoom, the line says why', () => {
    expect(buildBlockWhy()).toBeNull()
    const p = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...p, x: p.x + 200n } })
    expect(buildBlockWhy()).toBe(BLOCKS_IN_REACH)
    useCyberspace.setState({ cursor: { ...p, x: p.x + 3n }, scaleExp: 2 })
    expect(buildBlockWhy()).toBe(BLOCKS_AT_ZERO)
  })

  it('PLACE puts the block in hand at the build cursor through TERRAIN\'s own place, in open air', () => {
    const place = vi.fn(() => true)
    useTerrain.setState({ place })
    expect(placeHeldInBuild(() => {})).toBe(true)
    expect(place).toHaveBeenCalledWith(null, { cell: [3, 0, 0], eye: null })
  })

  it('a refusal comes back as TERRAIN\'s words in the line', () => {
    useTerrain.setState({ place: () => { useTerrain.getState().say('Survey this chunk first.'); return false } })
    const said: string[] = []
    expect(placeHeldInBuild((w) => said.push(w))).toBe(false)
    expect(said).toEqual(['Survey this chunk first.'])
  })

  it('past reach nothing is placed and the line says BLOCKS within 16 of you', () => {
    const place = vi.fn(() => true)
    useTerrain.setState({ place })
    const p = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...p, y: p.y + 100n } })
    const said: string[] = []
    expect(placeHeldInBuild((w) => said.push(w))).toBe(false)
    expect(place).not.toHaveBeenCalled()
    expect(said).toEqual([BLOCKS_IN_REACH])
  })

  it('Quarry Charges never arm from BUILD: one Space away from a blast is too near', () => {
    const place = vi.fn(() => true)
    useTerrain.setState({ place, inventory: bar([1000, 1001, 5], { compiler: 'made', charges: 7, slot: 1 }) })
    const said: string[] = []
    expect(placeHeldInBuild((w) => said.push(w))).toBe(false)
    expect(place).not.toHaveBeenCalled()
    expect(said).toEqual(['Quarry Charges go in first person.'])
  })

  it('in the other plane than the ground round you, the line says so', () => {
    const cs = useCyberspace.getState()
    setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane === 0 ? 1 : 0, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
    expect(buildBlockWhy()).toBe(BLOCKS_OWN_PLANE)
  })

  it('before the saved hotbar is read, the keys leave BUILD and HOP alone', () => {
    const cs = useCyberspace.getState()
    setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'loading', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
    expect(hotbarOffered()).toBe(false)
  })

  it('an empty slot asks for a slot or a maker', () => {
    useTerrain.setState({ inventory: { ...bar([5]), slot: 4 } })
    const said: string[] = []
    placeHeldInBuild((w) => said.push(w))
    expect(said).toEqual([CHOOSE_FIRST])
  })
})

describe('typed slots in BUILD', () => {
  it('PLACE opens a shard\'s cards at the build cursor, at any distance', () => {
    useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
    useTerrain.setState({ inventory: withHeld(bar([5]), shardEntry, 2) })
    const p = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...p, x: p.x + 5000n }, scaleExp: 6 })
    expect(placeHeldInBuild(() => {})).toBe(true)
    const pending = useShards.getState().pending
    expect(pending?.type).toBe('shard')
  })
})

describe('the bar in BUILD', () => {
  it('a block slot past reach is dimmed with its amber dot, in place; choosing it says why', async () => {
    const p = useCyberspace.getState().position
    useCyberspace.setState({ cursor: { ...p, x: p.x + 200n } })
    const m = await mount(createElement(HotbarSlots, { build: true }))
    const block = slotButtons(m.all())[0]
    expect(String(block.props.className)).toContain('is-build-far')
    expect(block.children.some((c) => typeof c !== 'string' && String(c.props.className).includes('terrain-slot__dot'))).toBe(true)
    tapSlot(0, 'build')
    expect(useViewLine.getState().words).toBe(BLOCKS_IN_REACH)
    // Back within reach: the dot goes, the slot stays where it was.
    useCyberspace.setState({ cursor: { ...p, x: p.x + 2n } })
    await settled()
    expect(String(slotButtons(m.all())[0].props.className)).not.toContain('is-build-far')
    expect(slotButtons(m.all())).toHaveLength(9)
    await m.unmount()
  })
})

describe('1 to 9 in HOP', () => {
  it('chooses the slot and opens BUILD at the hop cursor', () => {
    hopToBuildWith(3)
    expect(useTerrain.getState().inventory.slot).toBe(3)
    expect(pad.switched).toEqual(['build'])
  })
})

describe('BUILD\'s bar', () => {
  it('in the teaching list (no TERRAIN, so no blocks) the row stays as it was', async () => {
    useNewcomer.setState({ record: { stage: 'newcomer', seen: [] } })
    useBuilder.setState({ active: true })
    const m = await mount(createElement(BuildBar))
    expect(m.buttons('OBJECT')).toHaveLength(1)
    expect(slotButtons(m.all())).toHaveLength(0)
    useBuilder.setState({ active: false })
    await m.unmount()
  })

  it('the hotbar takes the button row\'s place; TOOLS opens the makers and a maker shuts it', async () => {
    // A player past the newcomer view: their own MODES, TERRAIN in them.
    useNewcomer.setState({ record: { seen: [] } })
    expect(effectiveModes()).not.toBe(TEACHING_MODES)
    useBuilder.setState({ active: true })
    const m = await mount(createElement(BuildBar))
    {
      expect(slotButtons(m.all())).toHaveLength(9)
      expect(m.buttons('OBJECT')).toHaveLength(0)
      await m.press('TOOLS')
      expect(m.buttons('OBJECT')).toHaveLength(1)
      expect(m.buttons('DOOR')).toHaveLength(1)
      await m.press('OBJECT')
      expect(useStash.getState().models).toBe(true)
      expect(m.buttons('OBJECT')).toHaveLength(0)
      // Something lined up: PLACE stands by in place (HIDE on the cards places it).
      useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
      await settled()
      expect(m.buttons('PLACE')[0].props.disabled).toBe(true)
      useShards.setState({ pending: null })
    }
    useBuilder.setState({ active: false })
    await m.unmount()
  })
})
