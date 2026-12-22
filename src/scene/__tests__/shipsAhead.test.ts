/** Which ships are made ready ahead (scene/ships/ShipsAhead.tsx): yours, in the hotbar; none for a player with none. */
import { afterEach, describe, expect, it } from 'vitest'
import { SKIFF } from '../../lib/ships/shipDef'
import { useTerrain } from '../../store/useTerrain'
import { shipsInHotbar } from '../ships/ShipsAhead'

const was = useTerrain.getState().inventory
const put = (hotbar: number[], ships?: Record<string, 'made'>): void => useTerrain.setState({ inventory: { ...was, hotbar, ships } as typeof was })
afterEach(() => useTerrain.setState({ inventory: was }))

describe('shipsInHotbar', () => {
  it('is empty with no ship, with one in the bag only, and with one that is not yours', () => {
    put([1, 2, 0]); expect(shipsInHotbar()).toBe('')
    put([1, 2, 0], { [SKIFF.id]: 'made' }); expect(shipsInHotbar()).toBe('')
    put([1, SKIFF.itemId, 0]); expect(shipsInHotbar()).toBe('')
  })
  it('names yours in the hotbar', () => { put([1, SKIFF.itemId, 0], { [SKIFF.id]: 'made' }); expect(shipsInHotbar()).toBe(SKIFF.id) })
})
