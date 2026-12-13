/**
 * flareToolOrange.test.tsx - a beacon flare wears the tools' orange (owner, 2026-12-12, from the BAG's MINING tab: "the
 * flare items should have an orange border like the compiler and the quarry charge"): its bag tile (TOOLS) and its
 * hotbar slot carry the flare class, and the stylesheet gives that class the very orange the Quarry Charges have,
 * colour, line, chosen line and greyed-out line alike. No network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { mount, type Host } from '../../test/elementRoot'

vi.mock('../../store/padMode', async (orig) => ({ ...(await orig<typeof import('../../store/padMode')>()), currentPadMode: () => 'terrain' }))

import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { emptyInventory, QUARRY_ID } from '../../lib/terrain/terrainDb'
import { useCyberspace } from '../../store/useCyberspace'
import { flareSlotOf } from '../../lib/flare/flareItem'
import { HotbarSlots } from '../Hotbar'
import { InventorySheet } from '../TerrainView'
import { bagClosed } from '../bagOpen'

const ME = 'a'.repeat(64)
const cls = (h: Host): string => String(h.props.className ?? '')

beforeEach(() => {
  useCyberspace.setState({ identity: { pubkey: ME, npub: '' } } as never)
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: ME, plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession)
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: () => {}, removeEventListener: () => {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
  bagClosed()
  useTerrain.setState({ inventory: { ...emptyInventory(), hotbar: [QUARRY_ID, flareSlotOf(42), 0, 0, 0, 0, 0, 0, 0], counts: {}, charges: 2, flares: { 42: 1 }, slot: 1 } as never, sheet: true, message: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  setTerrainSession(null)
})

describe('a flare wears the tools\' orange', () => {
  it('its hotbar slot carries the flare class', async () => {
    const m = await mount(createElement(HotbarSlots))
    const slots = m.all().filter((h) => h.type === 'button' && cls(h).split(' ').includes('terrain-slot'))
    expect(cls(slots[0])).toContain('terrain-slot--quarry')
    expect(cls(slots[1])).toContain('terrain-slot--flare')
    await m.unmount()
  })

  it('its bag tile sits with the tools and carries the flare class', async () => {
    const m = await mount(createElement(InventorySheet))
    const tiles = m.all().filter((h) => h.type === 'button' && cls(h).includes('terrain-kind--flare'))
    expect(tiles).toHaveLength(1)
    await m.unmount()
  })

  it('the stylesheet gives the flare every orange rule the Quarry Charges have', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    // Rule bodies for a selector list that names `sel` (grouped or alone).
    const bodyOf = (sel: string): string[] => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((r) => r[1].split(',').map((s) => s.trim()).includes(sel)).map((r) => r[2].trim())
    for (const suffix of ['', '.is-on', '.is-out']) {
      expect(bodyOf(`.terrain-slot--flare${suffix}`)).toEqual(bodyOf(`.terrain-slot--quarry${suffix}`))
      expect(bodyOf(`.terrain-slot--flare${suffix}`).length).toBeGreaterThan(0)
    }
    for (const suffix of ['', ' .chamfer', '.is-out', '.is-out .chamfer']) {
      expect(bodyOf(`.terrain-kind--flare${suffix}`)).toEqual(bodyOf(`.terrain-kind--quarry${suffix}`))
      expect(bodyOf(`.terrain-kind--flare${suffix}`).length).toBeGreaterThan(0)
    }
  })
})
