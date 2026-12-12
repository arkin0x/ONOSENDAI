/**
 * flareMarkers.test.ts - how many flare markers show and whose (review of
 * #1250): the nearest FLARE_MARKERS; a lighter hidden in the sector chip has
 * no flare marker, a target keeps its own marker; none during the
 * first-arrival tutorial. And where the unknown block reads "Any block": on
 * the flare's guide blueprint only.
 */

import { describe, expect, it } from 'vitest'
import { nearestFirst } from '../flareView'
import { withoutFlares, withoutHidden, type CyberTarget } from '../../targets'
import { FLARE_RECIPE, ANY_INDEX, flareRecipeOf, isFlareGuideView } from '../flareRecipe'
import { fullView } from '../../blueprint/format'

const pk = (n: number): string => n.toString(16).padStart(64, '0')
const from = { x: 1_000_000n, y: 1_000_000n, z: 1_000_000n }

describe('flare markers', () => {
  it('are the nearest few, nearest first', () => {
    const flares = Array.from({ length: 20 }, (_, i) => ({ id: i, at: { x: from.x + BigInt((20 - i) * 1000), y: from.y, z: from.z } }))
    const shown = nearestFirst(flares, from, 8)
    expect(shown.map((f) => f.id)).toEqual([19, 18, 17, 16, 15, 14, 13, 12])
  })

  it('go with their lighter when hidden in the sector chip; a target keeps its own marker and its mark', () => {
    const flare = (n: number, onTarget = false): CyberTarget => ({ id: onTarget ? pk(n) : `flare:${pk(n)}`, label: 'X', color: '#fff', at: from, flare: { pubkey: pk(n), plane: 0, color: '#f00', line: false, ...(onTarget ? { onTarget: true } : {}) } })
    const list = [flare(1), flare(2), flare(3, true), { id: 'earth', label: 'EARTH', color: '#00f', at: from }]
    const hidden = (p: string): boolean => p === pk(1) || p === pk(3)
    expect(withoutHidden(list, hidden).map((t) => t.id)).toEqual([`flare:${pk(2)}`, pk(3), 'earth'])
    // The tutorial: no flare marker, and the mark off a target's own.
    const none = withoutFlares(list)
    expect(none.map((t) => t.id)).toEqual([pk(3), 'earth'])
    expect(none.every((t) => t.flare === undefined)).toBe(true)
  })
})

describe('the unknown block as "Any block"', () => {
  it('only on the flare guide', () => {
    expect(isFlareGuideView(fullView(FLARE_RECIPE))).toBe(true)
    // A flare's own recipe (its centre a real block) is not the guide.
    expect(isFlareGuideView(fullView(flareRecipeOf(42)))).toBe(false)
    // Another 3x3x3 picture with the unknown block in the same cell is not either.
    const other = fullView(FLARE_RECIPE)
    const cells = new Map(other.revealed)
    cells.set(0, 7)
    expect(isFlareGuideView({ size: other.size, revealed: cells })).toBe(false)
    expect(cells.get(ANY_INDEX)).toBe(255)
  })
})
