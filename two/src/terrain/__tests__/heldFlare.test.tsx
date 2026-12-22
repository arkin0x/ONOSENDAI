/**
 * heldFlare.test.tsx - a beacon flare in your hand (terrain/HeldFlare.tsx):
 * shown while its slot is the chosen one and one of that colour is free to
 * place, as the stick in that colour (lib/flare/flareModel.ts); hidden for
 * another slot, and while the only one of it burns (it is out in the world).
 * The canvas is stubbed: what it is given is what is checked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const drawn = vi.hoisted(() => ({ shards: [] as string[] }))
vi.mock('@react-three/fiber', () => ({
  useThree: (pick: (s: { invalidate: () => void }) => unknown) => pick({ invalidate: () => {} }),
}))
// The shared held canvas (scene/heldStage.tsx) stood in for: the view's scene drawn in place, as it is given.
vi.mock('../../scene/heldStage', () => ({ HeldView: ({ children }: { children: unknown }) => children }))
vi.mock('../../scene/ShardMesh', () => ({ ShardMesh: ({ shard }: { shard: { id: string } }) => { drawn.shards.push(shard.id); return null } }))
vi.mock('../../scene/shardLight', () => ({ ShardLights: () => null }))
vi.mock('../../scene/renderBudget', async (orig) => ({ ...(await orig<typeof import('../../scene/renderBudget')>()), heldDpr: () => 1 }))

import { createElement } from 'react'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { useTerrain } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { useCyberspace } from '../../store/useCyberspace'
import { useFlares, type OwnFlare } from '../../store/useFlares'
import { flareSlotOf } from '../../lib/flare/flareItem'
import { HeldFlare } from '../HeldFlare'

const ME = 'a'.repeat(64)
const box = (m: Mounted): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes('terrain-held--flare'))
const shown = (m: Mounted): boolean => { const b = box(m); return !!b && (b.props.style as { visibility?: string } | undefined)?.visibility !== 'hidden' }
const choose = async (slot: number): Promise<void> => { useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot } }); await settled() }

beforeEach(() => {
  drawn.shards.length = 0
  useCyberspace.setState({ identity: { pubkey: ME, npub: '' } } as never)
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }), addEventListener: () => {}, removeEventListener: () => {} })
  const hotbar = [5, flareSlotOf(42), flareSlotOf(197), 0, 0, 0, 0, 0, 0]
  useTerrain.setState({ inventory: { ...emptyInventory(), hotbar, counts: { 5: 3 }, flares: { 42: 1, 197: 2 }, slot: 0 } as never })
  useFlares.setState({ own: null })
})
afterEach(() => { vi.unstubAllGlobals(); useFlares.setState({ own: null }) })

describe('a flare in your hand', () => {
  it('shows the stick in its colour while its slot is chosen, and hides for another slot', async () => {
    const m = await mount(createElement(HeldFlare))
    expect(shown(m)).toBe(false)
    await choose(1)
    expect(shown(m)).toBe(true)
    expect(drawn.shards.at(-1)).toBe('flare-42')
    await choose(2)
    expect(shown(m)).toBe(true)
    expect(drawn.shards.at(-1)).toBe('flare-197')
    await choose(0)
    expect(shown(m)).toBe(false)
  })

  it('straight from one flare slot to another, never draws the old colour, not even for a frame', async () => {
    const m = await mount(createElement(HeldFlare))
    await choose(1)
    expect(drawn.shards.at(-1)).toBe('flare-42')
    drawn.shards.length = 0
    await choose(2)
    expect(shown(m)).toBe(true)
    expect(drawn.shards.length).toBeGreaterThan(0)
    expect(drawn.shards.every((id) => id === 'flare-197')).toBe(true)
  })

  it('hides while the only one of its colour burns, and stays while another is free', async () => {
    const m = await mount(createElement(HeldFlare))
    await choose(1)
    const lit: OwnFlare = { owner: ME, block: 42, at: { x: 1n, y: 2n, z: 3n }, plane: 0, createdAt: 1_800_000_000, phase: 'lit' }
    useFlares.setState({ own: lit })
    await settled()
    expect(shown(m)).toBe(false)
    useFlares.setState({ own: { ...lit, block: 197 } })
    await settled()
    expect(shown(m)).toBe(true)
    await choose(2)
    expect(shown(m)).toBe(true)
  })
})
