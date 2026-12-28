/**
 * heldAurora.test.tsx - the Aurora in your hand (owner, 2026-12-28: "selecting aurora in the hotbar doesnt show you
 * carrying anything. make it consistent with carrying other stuff"; terrain/HeldAurora.tsx): shown while its slot is
 * the chosen one and one is free to place, as its own model (lib/aurora/auroraModel.ts), in the carried block's own box
 * (.terrain-held, the hand's layer, over the LOOK ball's picture) as the charge and a flare are; hidden for another
 * slot and with none free; TerrainView mounts it. The canvas is stubbed: what it is given is what is checked.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const drawn = vi.hoisted(() => ({ shards: [] as string[], asked: [] as boolean[] }))
vi.mock('@react-three/fiber', () => ({
  useThree: (pick: (s: { invalidate: () => void }) => unknown) => pick({ invalidate: () => {} }),
}))
// The shared held canvas (scene/heldStage.tsx) stood in for: the view's scene drawn in place, as it is given.
vi.mock('../../scene/heldStage', () => ({ HeldView: ({ children }: { children: unknown }) => children }))
vi.mock('../../scene/ShardMesh', () => ({ ShardMesh: ({ shard }: { shard: { id: string } }) => { drawn.shards.push(shard.id); return null } }))
vi.mock('../../scene/shardLight', () => ({ ShardLights: () => null }))
vi.mock('../../lib/aurora/auroraModel', async (orig) => ({
  ...(await orig<typeof import('../../lib/aurora/auroraModel')>()),
  useAuroraModel: (on = true) => { drawn.asked.push(on); return on ? { id: 'aurora-sky-projector' } : null },
}))

import { createElement } from 'react'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { useTerrain } from '../../store/useTerrain'
import { AURORA_ID, emptyInventory } from '../../lib/terrain/terrainDb'
import { useCyberspace } from '../../store/useCyberspace'
import { HeldAurora } from '../HeldAurora'

const ME = 'a'.repeat(64)
const classes = (h: Host): string[] => String(h.props.className ?? '').split(' ')
const box = (m: Mounted): Host | undefined => m.all().find((h) => classes(h).includes('terrain-held--aurora'))
const shown = (m: Mounted): boolean => { const b = box(m); return !!b && (b.props.style as { visibility?: string } | undefined)?.visibility !== 'hidden' }
const choose = async (slot: number): Promise<void> => { useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot } }); await settled() }
const auroras = async (n: number): Promise<void> => { useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, auroras: n } }); await settled() }

beforeEach(() => {
  drawn.shards.length = 0
  drawn.asked.length = 0
  useCyberspace.setState({ identity: { pubkey: ME, npub: '' } } as never)
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }), addEventListener: () => {}, removeEventListener: () => {} })
  const hotbar = [5, AURORA_ID, 0, 0, 0, 0, 0, 0, 0]
  useTerrain.setState({ inventory: { ...emptyInventory(), hotbar, counts: { 5: 3 }, auroras: 2, slot: 0 } as never })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('the Aurora in your hand', () => {
  it('shows its own model while its slot is chosen, in the carried block\'s box, and hides for another slot', async () => {
    const m = await mount(createElement(HeldAurora))
    // Its model is not read until the slot is first chosen.
    expect(drawn.asked.every((on) => !on)).toBe(true)
    expect(shown(m)).toBe(false)
    await choose(1)
    expect(shown(m)).toBe(true)
    expect(drawn.shards.at(-1)).toBe('aurora-sky-projector')
    // The hand's own box and canvas, as the charge's and a flare's: the layer drawn over the LOOK ball's picture.
    const b = box(m)!
    expect(classes(b)).toContain('terrain-held')
    expect(b.props['aria-hidden']).toBeTruthy()
    expect(m.all().some((h) => classes(h).includes('terrain-held-charge__sway'))).toBe(true)
    await choose(0)
    expect(shown(m)).toBe(false)
    // Kept, hidden, for the next pass over its slot.
    expect(box(m)).toBeTruthy()
    await m.unmount()
  })

  it('hides with none free to place, and dips when one is placed from it', async () => {
    const m = await mount(createElement(HeldAurora))
    await choose(1)
    const dip = (): Host => m.all().find((h) => classes(h).includes('terrain-held-charge__dip'))!
    expect(classes(dip())).not.toContain('is-dip-a')
    await auroras(1)
    expect(shown(m)).toBe(true)
    expect(classes(dip())).toContain('is-dip-a')
    await auroras(0)
    expect(shown(m)).toBe(false)
    await m.unmount()
  })

  it('TerrainView mounts it with the other things in hand', () => {
    const view = readFileSync(resolve(__dirname, '../TerrainView.tsx'), 'utf8')
    expect(view).toContain("import { HeldAurora } from './HeldAurora'")
    expect(view).toMatch(/<HeldFlare \/><HeldAurora \/>/)
  })
})
