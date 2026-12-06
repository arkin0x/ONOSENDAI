/**
 * bagMakeEscape.test.tsx - Escape over MAKE (unified BAG plan, PR 6): a composer opened from a MAKE tile stands over
 * the bag, so Escape closes the composer first and the bag only on the next press, the bag back on MAKE between them.
 * The bag and the stash's windows mounted together, as the app has them (test/elementRoot.ts). No network.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
;(globalThis as { document?: unknown }).document ??= { body: { nodeType: 1 }, addEventListener: () => undefined, removeEventListener: () => undefined, querySelector: () => null, querySelectorAll: () => [] }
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

vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
// The windows go through a portal to document.body; drawn in place here.
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (children: unknown) => children }))

import { act } from 'react'
import { mount } from '../../test/elementRoot'
import { escapeTop } from '../../hooks/useEscape'
import { useTerrain } from '../../store/useTerrain'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { InventorySheet } from '../../terrain/TerrainView'
import { useBagOpen } from '../../terrain/bagOpen'
import { openBagOnMake } from '../../terrain/openBag'
import { StashModals } from '../StashModals'
import { makeTile } from '../BagMake'
import { useStash } from '../stash'

afterEach(() => {
  useStash.getState().close()
  useTerrain.setState({ sheet: false })
})

describe('Escape over MAKE', () => {
  it('closes the composer first, then the bag', async () => {
    useTerrain.setState({ inventory: { ...emptyInventory() } })
    const m = await mount(<><InventorySheet /><StashModals /></>)
    await act(async () => { openBagOnMake() })
    expect(useTerrain.getState().sheet).toBe(true)
    await act(async () => { makeTile('message') })
    expect(useStash.getState().message).toBe(true)

    await act(async () => { escapeTop() })
    expect(useStash.getState().message).toBe(false)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('make')

    await act(async () => { escapeTop() })
    expect(useTerrain.getState().sheet).toBe(false)
    await m.unmount()
  })

  it('CASHU the same: Escape closes HIDE CASHU first, the bag back on MAKE, then the bag', async () => {
    useTerrain.setState({ inventory: { ...emptyInventory() } })
    const m = await mount(<><InventorySheet /><StashModals /></>)
    await act(async () => { openBagOnMake() })
    await act(async () => { makeTile('cashu') })
    expect(useStash.getState().cashu).toBe(true)
    expect(m.says('Hide cashu')).toBe(true)

    await act(async () => { escapeTop() })
    expect(useStash.getState().cashu).toBe(false)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('make')

    await act(async () => { escapeTop() })
    expect(useTerrain.getState().sheet).toBe(false)
    await m.unmount()
  })
})
