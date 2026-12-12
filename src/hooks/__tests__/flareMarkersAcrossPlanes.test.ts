/**
 * flareMarkersAcrossPlanes.test.ts - a beacon flare in the other plane is marked
 * all the same (owner's ruling, 2026-12-12: "a flare in I-space is seen from
 * D-space, and the other way round"): its lighter's marker at the flare, with
 * the thin far line, as a flare out of its sector carries. Still at most
 * FLARE_MARKERS, the nearest by the flare's own coordinate whatever its plane;
 * still none during the first-arrival tutorial (App's TargetsHere,
 * lib/targets.ts withoutFlares, unchanged).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mountHook } from '../../test/hookRoot'
import { FLARE_MARKERS, useTargets } from '../useTargets'
import { useCyberspace } from '../../store/useCyberspace'
import { usePresence } from '../../store/usePresence'
import { resetFlaresForTest, useFlares } from '../../store/useFlares'
import { FLARE_LIFE_S, type Flare } from '../../lib/flare/flareEvent'
import { withoutFlares, type CyberTarget } from '../../lib/targets'
import type { Plane } from 'cyberspace-core'

const pk = (n: number): string => (n + 1).toString(16).padStart(64, 'a')
const here = { x: 1n << 80n, y: 1n << 80n, z: 1n << 80n }
const now = Math.floor(Date.now() / 1000)
function flare(n: number, plane: Plane, dx: bigint): Flare {
  return { id: n.toString(16).padStart(64, 'f'), pubkey: pk(n), at: { x: here.x + dx, y: here.y, z: here.z }, plane, block: 42, chainId: 'c'.repeat(64), createdAt: now - 5, expiresAt: now - 5 + FLARE_LIFE_S }
}
const flareMarks = (ts: CyberTarget[]): CyberTarget[] => ts.filter((t) => t.flare && !t.flare.onTarget)

beforeEach(() => {
  resetFlaresForTest()
  usePresence.setState({ people: {} })
  useCyberspace.setState({ anchor: { ...here }, anchorPlane: 0, position: { ...here }, plane: 0, headPlane: 0, spectate: null, focus: null, targets: {} })
})
afterEach(() => resetFlaresForTest())

describe('a flare in the other plane', () => {
  it('is marked with the far line, from D-space and from I-space', async () => {
    useFlares.setState({ live: [flare(1, 1, 10n)] })
    const h = mountHook(() => useTargets(), {})
    try {
      const d = flareMarks(h.current())
      expect(d).toHaveLength(1)
      expect(d[0]).toMatchObject({ id: `flare:${pk(1)}`, flare: { pubkey: pk(1), plane: 1, line: true } })
    } finally { await h.unmount() }

    useFlares.setState({ live: [flare(2, 0, 10n)] })
    useCyberspace.setState({ anchorPlane: 1, plane: 1, headPlane: 1 })
    const i = mountHook(() => useTargets(), {})
    try {
      expect(flareMarks(i.current())).toEqual([expect.objectContaining({ id: `flare:${pk(2)}`, flare: expect.objectContaining({ plane: 0, line: true }) })])
    } finally { await i.unmount() }
  })

  it('in this plane and near, no line, as before', async () => {
    useFlares.setState({ live: [flare(3, 0, 10n)] })
    const h = mountHook(() => useTargets(), {})
    try {
      expect(flareMarks(h.current())).toEqual([expect.objectContaining({ flare: expect.objectContaining({ plane: 0, line: false }) })])
    } finally { await h.unmount() }
  })

  it('counts toward the cap, the nearest by its own coordinate first, whatever the plane', async () => {
    // Twelve flares, alternating planes, each further than the last.
    const live = Array.from({ length: 12 }, (_, n) => flare(n, (n % 2) as Plane, BigInt((n + 1) * 100_000)))
    useFlares.setState({ live: [...live].reverse() })
    const h = mountHook(() => useTargets(), {})
    try {
      const shown = flareMarks(h.current())
      expect(shown).toHaveLength(FLARE_MARKERS)
      expect(shown.map((t) => t.flare!.pubkey)).toEqual(live.slice(0, FLARE_MARKERS).map((f) => f.pubkey))
      expect(new Set(shown.map((t) => t.flare!.plane))).toEqual(new Set([0, 1]))
    } finally { await h.unmount() }
  })

  it('leaves the lighter\'s presence marker here, where they stand', async () => {
    usePresence.setState({ people: { [pk(4)]: { pubkey: pk(4), position: { ...here, z: here.z + 50n }, plane: 0, lastActive: now, type: 'hop', checkedAt: now, actionId: 'a'.repeat(64) } } })
    useFlares.setState({ live: [flare(4, 1, 10n)] })
    const h = mountHook(() => useTargets(), {})
    try {
      expect(h.current().some((t) => t.id === pk(4) && t.presence)).toBe(true)
      expect(flareMarks(h.current()).map((t) => t.id)).toEqual([`flare:${pk(4)}`])
    } finally { await h.unmount() }
  })

  it('is still not shown during the first-arrival tutorial', async () => {
    useFlares.setState({ live: [flare(5, 1, 10n)] })
    const h = mountHook(() => useTargets(), {})
    try {
      expect(flareMarks(h.current())).toHaveLength(1)
      expect(flareMarks(withoutFlares(h.current()))).toHaveLength(0)
    } finally { await h.unmount() }
  })
})
