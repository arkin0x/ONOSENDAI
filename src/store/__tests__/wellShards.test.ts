/**
 * wellShards.test.ts - a shard put on a gravity well keeps the spin it was placed at, facing the player with the TURN
 * card's quarter turns on top, and stands at that spin after a reload (store/wellBuilds.ts placeOnWell, buildsOf; owner,
 * 2026-12-30: "the shard should default to treat the user's sight as Z+ and the user as Z-"). Nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gridOf, pointAt } from '../../lib/wellGrid/wellGrid'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { facingSpin } from '../../lib/wellGrid/shardPose'
import { withHeld } from '../../lib/terrain/hotbarSlots'
import { useTerrain } from '../useTerrain'
import { buildsOf, mineOnWell, placeOnWell, placedWell, resetWellBuildForTest, useWellBuilds, wellPlaceAim } from '../wellBuilds'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const AT = { x: (5n << 12n) + 2000n, y: (9n << 12n) + 2000n, z: (2n << 12n) + 2000n }
const g = gridOf(32)!
const field = (q: readonly number[]): { x: number; y: number; z: number } => ({ x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 })

beforeEach(() => {
  localStorage.clear(); setWellBuildForTest(true); resetWellBuildForTest()
  useWellBuilds.setState({ wells: [placedWell(AT, 0)] })
  useTerrain.setState({ inventory: { ...withHeld(useTerrain.getState().inventory, { kind: 'shard', id: 'crystal' }, 0), slot: 0 } })
})
afterEach(() => { resetWellBuildForTest(); setWellBuildForTest(null) })

describe('a shard placed on a well', () => {
  it('on the side of the well, facing the player, with quarter turns on top, kept through a reload', () => {
    // Standing on the +x face, 2 cells along its down axis from the target, looking down at the ground ahead.
    const eye = pointAt(g, 0, 30.5, 36.5, 2.2)
    const ground = pointAt(g, 0, 30.5, 32.5, 0.0)
    const toward = { x: ground[0] - eye[0], y: ground[1] - eye[1], z: ground[2] - eye[2] }
    const aim = wellPlaceAim(AT, 0, field(eye), toward, null, 3, true)
    expect(aim?.target).toBeTruthy()
    const t = aim!.target!
    const l = Math.hypot(toward.x, toward.y, toward.z)
    const facing = facingSpin(g, t, [toward.x / l, toward.y / l, toward.z / l])
    expect(placeOnWell(aim!, 1)).toBe(true)
    const key = `${t.f}:${t.i}:${t.j}:${t.k}`
    const W = useWellBuilds.getState().wells[0].id
    expect(buildsOf(W).shards.get(key)).toBe('crystal')
    expect(buildsOf(W).spins.get(key)).toBe((facing + 90) % 360)
    // Reloaded: the same spin from this device's storage.
    resetWellBuildForTest()
    useWellBuilds.setState({ wells: [placedWell(AT, 0)] })
    expect(buildsOf(W).shards.get(key)).toBe('crystal')
    expect(buildsOf(W).spins.get(key)).toBe((facing + 90) % 360)
    // Mined: the spin goes with it.
    mineOnWell({ ...aim!, hit: { ...aim!.hit, cell: t, core: false }, air: false })
    expect(buildsOf(W).shards.has(key)).toBe(false)
    expect(buildsOf(W).spins.has(key)).toBe(false)
  })
})
