/**
 * hotbarFlareWork.test.tsx - the hotbar's arc while your flare's work runs
 * (terrain/Hotbar.tsx, hud/flare/FlareWork.tsx; owner, 2026-12-11: "maybe in
 * the hotbar we need a spinner indicating that the flare is doing
 * something"): on that flare's slot only, from placing until the work is
 * done, gone at once if it fails or is put out; no words. Under reduced
 * motion it holds still (styles.css .flare-work), which a stylesheet rule
 * covers, so here only its presence is checked. No network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled, textOf, type Host } from '../../test/elementRoot'

vi.mock('../../store/padMode', async (orig) => ({ ...(await orig<typeof import('../../store/padMode')>()), currentPadMode: () => 'terrain' }))

import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { HotbarSlots } from '../Hotbar'
import { useCyberspace } from '../../store/useCyberspace'
import { useFlares, type OwnFlare } from '../../store/useFlares'
import { flareSlotOf } from '../../lib/flare/flareItem'

const ME = 'a'.repeat(64)
const at = { x: 1n, y: 2n, z: 3n }

const holds = (h: Host, inner: Host): boolean => h === inner || h.children.some((c) => typeof c !== 'string' && holds(c, inner))
const arcs = (all: Host[]): Host[] => all.filter((h) => String(h.props.className ?? '').split(' ').includes('flare-work'))

beforeEach(() => {
  useCyberspace.setState({ identity: { pubkey: ME, npub: '' } } as never)
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: ME, plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: () => {}, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
  const hotbar = [5, flareSlotOf(42), flareSlotOf(197), 0, 0, 0, 0, 0, 0]
  useTerrain.setState({ inventory: { ...emptyInventory(), hotbar, counts: { 5: 3 }, flares: { 42: 1, 197: 1 }, slot: 1 } as never, message: null })
  useFlares.setState({ own: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useFlares.setState({ own: null })
})

describe('the hotbar while a flare\'s work runs', () => {
  it('turns an arc round that flare\'s slot alone, with no words, until the work is done', async () => {
    const m = await mount(createElement(HotbarSlots))
    expect(arcs(m.all())).toHaveLength(0)
    const mining: OwnFlare = { owner: ME, block: 42, at, plane: 0, createdAt: 1_800_000_000, phase: 'mining' }
    useFlares.setState({ own: mining })
    await settled()
    expect(arcs(m.all())).toHaveLength(1)
    // On the flare's own slot, and no words.
    const slots = m.all().filter((h) => h.type === 'button' && String(h.props.className ?? '').includes('terrain-slot'))
    const arc = arcs(m.all())[0]
    expect(slots.findIndex((sl) => holds(sl, arc))).toBe(1)
    expect(textOf(arcs(m.all())[0])).toBe('')
    // Done (lit): the arc goes.
    useFlares.setState({ own: { ...mining, phase: 'lit' } })
    await settled()
    expect(arcs(m.all())).toHaveLength(0)
    await m.unmount()
  })

  it('goes at once when the work fails or the flare is put out on its fuse; another key\'s flare never shows it', async () => {
    const m = await mount(createElement(HotbarSlots))
    useFlares.setState({ own: { owner: ME, block: 197, at, plane: 0, createdAt: 1_800_000_000, phase: 'mining' } })
    await settled()
    expect(arcs(m.all())).toHaveLength(1)
    useFlares.setState({ own: null })
    await settled()
    expect(arcs(m.all())).toHaveLength(0)
    useFlares.setState({ own: { owner: 'b'.repeat(64), block: 42, at, plane: 0, createdAt: 1_800_000_000, phase: 'mining' } })
    await settled()
    expect(arcs(m.all())).toHaveLength(0)
    await m.unmount()
  })
})
