/**
 * hammerGlow.test.tsx - the Hammer's hotbar slot glows from its find until it is first picked, then never again; a
 * player who had the Hammer before never glows (owner, 2026-12-26: "can you glow around the hammer in the hotbar slot
 * until the user picks it?"). Kept on this device per identity (store/hammerGlow.ts), never in the inventory record.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled, type Host } from '../../test/elementRoot'
import { armHammerGlow, glowKey, hammerGlows, noteSlotChosen } from '../hammerGlow'
import { kvGet } from '../../lib/kvStore'
import { HAMMER_ID, emptyInventory, withHammer, type Inventory } from '../../lib/terrain/terrainDb'
import { setTerrainSession, useTerrain, type TerrainSession } from '../useTerrain'
import { useCyberspace } from '../useCyberspace'
import { HotbarSlots } from '../../terrain/Hotbar'

let n = 0
let A = ''
const onBar = (slot: number): Inventory => { const inv = withHammer(emptyInventory()); return { ...inv, slot } }

// This device's storage (lib/kvStore.ts keeps these records in localStorage).
const store = new Map<string, string>()
const local = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, String(v)) }, removeItem: (k: string) => { store.delete(k) } }

beforeEach(() => {
  vi.stubGlobal('localStorage', local)
  n++
  A = n.toString(16).padStart(64, 'b')
  useCyberspace.setState({ identity: { pubkey: A, npub: '' } })
})

describe('the glow (store/hammerGlow.ts)', () => {
  it('found here: glows while another slot is chosen, and once its slot is picked, never again', () => {
    const inv = onBar(4)
    expect(inv.hotbar.indexOf(HAMMER_ID)).not.toBe(4)
    expect(hammerGlows(A, inv)).toBe(false)
    armHammerGlow(A)
    expect(kvGet(glowKey(A))).toBe('new')
    expect(hammerGlows(A, inv)).toBe(true)
    // Picked: not while chosen, and not after either.
    const picked = { ...inv, slot: inv.hotbar.indexOf(HAMMER_ID) }
    expect(hammerGlows(A, picked)).toBe(false)
    noteSlotChosen(A, picked)
    expect(kvGet(glowKey(A))).toBe('seen')
    expect(hammerGlows(A, inv)).toBe(false)
    // Found again (a preview's hammer=again) never lights it again.
    armHammerGlow(A)
    expect(hammerGlows(A, inv)).toBe(false)
  })

  it("choosing another slot does not end it; another identity's glow is its own", () => {
    armHammerGlow(A)
    noteSlotChosen(A, onBar(6))
    expect(hammerGlows(A, onBar(6))).toBe(true)
    expect(hammerGlows('c'.repeat(64), onBar(6))).toBe(false)
  })

  it('not on the bar (in the bag, the bar full): nothing glows', () => {
    armHammerGlow(A)
    expect(hammerGlows(A, { ...emptyInventory(), slot: 3 })).toBe(false)
  })
})

describe('who glows (store/useTerrain.ts gainHammer)', () => {
  const session = (): TerrainSession => ({ owner: A, plane: 0, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { x: 0n, y: 0n, z: 0n } } } as unknown as TerrainSession)
  afterEach(() => setTerrainSession(null))

  it('a player finding the Hammer now: its slot glows', () => {
    setTerrainSession(session())
    useTerrain.setState({ inventory: { ...emptyInventory(), slot: 8 } })
    useTerrain.getState().gainHammer()
    expect(useTerrain.getState().inventory.hammer).toBe('found')
    expect(kvGet(glowKey(A))).toBe('new')
    expect(hammerGlows(A, useTerrain.getState().inventory)).toBe(true)
  })

  it('a player who had the Hammer before this: never glows', () => {
    setTerrainSession(session())
    useTerrain.setState({ inventory: { ...withHammer(emptyInventory()), slot: 8 } })
    useTerrain.getState().gainHammer()
    expect(kvGet(glowKey(A))).toBeNull()
    expect(hammerGlows(A, useTerrain.getState().inventory)).toBe(false)
  })
})

describe('on the bar (terrain/Hotbar.tsx)', () => {
  const slotOf = (all: Host[], i: number): Host => all.find((h) => h.props['data-hotbar-slot'] === i)!
  beforeEach(() => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 412, innerHeight: 915, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {} }))
    vi.stubGlobal('document', Object.assign(new EventTarget(), { documentElement: { classList: { toggle: () => {} } }, querySelector: () => null, elementFromPoint: () => null }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it("the Hammer's slot wears the glow until it is picked, then never again; no other slot ever does", async () => {
    const inv = onBar(8)
    const at = inv.hotbar.indexOf(HAMMER_ID)
    useTerrain.setState({ inventory: inv })
    armHammerGlow(A)
    const m = await mount(createElement(HotbarSlots))
    try {
      await settled()
      expect(String(slotOf(m.all(), at).props.className)).toContain('is-new')
      for (let i = 0; i < 9; i++) if (i !== at) expect(String(slotOf(m.all(), i).props.className)).not.toContain('is-new')
      useTerrain.setState({ inventory: { ...inv, slot: at } })
      await settled()
      expect(String(slotOf(m.all(), at).props.className)).not.toContain('is-new')
      useTerrain.setState({ inventory: { ...inv, slot: 8 } })
      await settled()
      expect(String(slotOf(m.all(), at).props.className)).not.toContain('is-new')
      expect(kvGet(glowKey(A))).toBe('seen')
    } finally { await m.unmount() }
  })
})
