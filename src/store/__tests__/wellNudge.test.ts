/**
 * wellNudge.test.ts - the placing cursor's arrows (NUDGE's pad, the MOVE card, the keys) while a gravity well takes the
 * shard lined up: each steps the shard's cell in the well face's own frame at the top, a side, the underside, a seam
 * and a corner, over MAIN and in VIEW, and the shard goes exactly where its ghost stood, on the well's own up (owner,
 * 2026-12-31). Nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cellCentre, gridOf, type Cell } from '../../lib/wellGrid/wellGrid'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { cellAxes, offsetCell, stepCell } from '../../lib/wellGrid/wellStep'
import { wellShardMatrix } from '../../lib/wellGrid/shardPose'
import type { AxisDirection } from '../../lib/space'
import { useCyberspace } from '../useCyberspace'
import { useShards } from '../useShards'
import { stepCursor, canStepCursor } from '../cursorStep'
import { buildsOf, cellKey, linedLowestSeat, placedWell, resetWellBuildForTest, resetWellNudge, shardSeatedAt, useWellBuilds, wellAim, wellCursor, wellLook, wellShardAim, type WellAim } from '../wellBuilds'
import { deployOnWell, wellStepHook } from '../wellShardTurn'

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
const N = g.N
type V = [number, number, number]
const unit = (a: readonly number[]): V => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l] }
const cross = (a: readonly number[], b: readonly number[]): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** The screen's axes as VIEW snaps them: right +x, up +y, out of the screen +z. */
const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const
/** The screen step each arrow sends (lib/moves.ts moveDirection). */
const DIR: Record<string, AxisDirection> = { up: AXES.up, down: { axis: 'y', dir: -1 }, right: AXES.right, left: { axis: 'x', dir: -1 }, toward: AXES.out, away: { axis: 'z', dir: -1 } }

/** The camera standing on cell `c`, looking along its face's `across` way at a slant down. */
function look(c: Cell): void {
  const ax = cellAxes(g, c)
  const f = unit([ax.across[0] - 0.4 * ax.up[0], ax.across[1] - 0.4 * ax.up[1], ax.across[2] - 0.4 * ax.up[2]])
  const r = unit(cross(f, ax.up))
  const u = unit(cross(r, f))
  wellLook.forward = f; wellLook.right = r; wellLook.up = u
}

/** The base aim: the cross's cell `c`, as scene/TerrainLayer.tsx writes it (a fresh object each frame). */
function crossOn(c: Cell): WellAim {
  const w = useWellBuilds.getState().wells[0]
  wellAim.now = { well: w, hit: { cell: { ...c, k: c.k - 1 }, prev: { ...c }, t: 2, normal: [0, 0, 0], through: 'k', core: false } as never, target: { ...c }, look: [...wellLook.forward] as V }
  return wellAim.now
}

const PLACES: Array<[string, Cell]> = [
  ['top', { f: 2, i: N >> 1, j: N >> 1, k: 2 }],
  ['side', { f: 0, i: 10, j: 20, k: 2 }],
  ['underside', { f: 3, i: 12, j: 7, k: 2 }],
  ['seam', { f: 4, i: N - 1, j: 15, k: 2 }],
  ['corner', { f: 1, i: N - 1, j: N - 1, k: 2 }],
]

function lineUp(id: string): void {
  const shard = { id, name: 'Feed', unit: 0, extent: 16, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 2, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]] }
  const address = `33331:${'ab'.repeat(32)}:${id}`
  const object = { id: 'cd'.repeat(32), pubkey: 'ab'.repeat(32), createdAt: 1, d: id, address, shard, event: { id: 'cd'.repeat(32), pubkey: 'ab'.repeat(32), created_at: 1, kind: 33331, tags: [['d', id]], content: '', sig: '' } }
  useShards.getState().startDeployObject(object as never)
}

beforeEach(() => {
  localStorage.clear(); setWellBuildForTest(true); resetWellBuildForTest()
  useWellBuilds.setState({ wells: [placedWell(AT, 0)] })
  useCyberspace.setState({ screenAxes: AXES as never })
})
afterEach(() => {
  wellAim.now = null; wellCursor.now = null
  useShards.getState().cancelDeploy()
  useCyberspace.setState({ placeAim: null, screenAxes: null as never })
  resetWellBuildForTest(); setWellBuildForTest(null)
})

describe('over MAIN, the arrows step the shard on the well face, held over the cross', () => {
  for (const [name, c] of PLACES) {
    it(`${name}: each arrow one step in the face's frame, and the shard goes where its ghost stood, standing on the well's up`, () => {
      lineUp(`main-${name}`)
      useCyberspace.setState({ placeAim: { ...AT } })
      look(c)
      crossOn(c)
      expect(wellShardAim()!.target).toEqual(c)
      // No arrow is dimmed on a well.
      for (const m of ['up', 'down', 'left', 'right', 'away', 'toward'] as const) expect(canStepCursor(m)).toBe(true)
      const off = { away: 0, right: 0, up: 0 }
      for (const m of ['up', 'right', 'away', 'down', 'left', 'toward'] as const) {
        const from = { ...wellShardAim()!.target! }
        const placeAimBefore = useCyberspace.getState().placeAim
        stepCursor(m)
        crossOn(c)
        const to = wellShardAim()!.target!
        // The world's aim is not moved: the well took the step.
        expect(useCyberspace.getState().placeAim).toBe(placeAimBefore)
        if (m === 'up' || m === 'down') off.up += m === 'up' ? 1 : -1
        else if (m === 'right' || m === 'left') off.right += m === 'right' ? 1 : -1
        else off.away += m === 'away' ? 1 : -1
        expect(to).toEqual(offsetCell(g, c, off, wellLook))
        // The first three are each one step from the last.
        if (m === 'up' || m === 'right' || m === 'away') expect(to).toEqual(stepCell(g, from, m, wellLook))
      }
      // Back where it began, all six pressed once.
      expect(wellShardAim()!.target).toEqual(c)
      // Up once, then the shard goes in exactly the ghost's cell.
      stepCursor('up')
      crossOn(c)
      const ghost = { ...wellShardAim()!.target! }
      expect(ghost).toEqual({ ...c, k: c.k + 1 })
      expect(deployOnWell()).toBe(true)
      const W = useWellBuilds.getState().wells[0].id
      const key = `${ghost.f}:${ghost.i}:${ghost.j}:${ghost.k}`
      expect(buildsOf(W).shards.has(key)).toBe(true)
      expect(buildsOf(W).shards.size).toBe(1)
      // Standing on the well's own up there.
      const m = wellShardMatrix(g, ghost, buildsOf(W).spins.get(key) ?? 0)
      expect(dot([m[4], m[5], m[6]], unit(cellCentre(g, ghost)))).toBeGreaterThan(0.999)
    })
  }

  it('the offset follows the cross: a new cross cell carries the same steps', () => {
    lineUp('main-follow')
    useCyberspace.setState({ placeAim: { ...AT } })
    const a = PLACES[1][1]
    look(a)
    crossOn(a)
    stepCursor('right')
    stepCursor('right')
    const b = { ...a, j: a.j - 3 }
    crossOn(b)
    expect(wellShardAim()!.target).toEqual(stepCell(g, stepCell(g, b, 'right', wellLook), 'right', wellLook))
    // The cards closed: the steps are forgotten.
    resetWellNudge()
    crossOn(b)
    expect(wellShardAim()!.target).toEqual(b)
  })
})

describe('in VIEW, the arrows move the shard’s cell on the well face, and the cursor with it', () => {
  for (const [name, c] of PLACES) {
    it(`${name}: each arrow one step in the face's frame; the cursor goes to that cell`, () => {
      lineUp(`view-${name}`)
      look(c)
      const w = useWellBuilds.getState().wells[0]
      // The cursor's cell (scene/TerrainLayer.tsx wellCursor), a fresh object each frame.
      const cursorOn = (cell: Cell): void => { wellCursor.now = { well: w, hit: { cell, prev: null, t: 0, normal: [0, 0, 0], through: 'start', core: false }, target: { ...cell }, air: true, look: [...wellLook.forward] as V } }
      cursorOn(c)
      expect(wellShardAim()!.target).toEqual(c)
      let at = { ...c }
      for (const m of ['away', 'right', 'up', 'toward', 'left', 'down'] as const) {
        const to = wellStepHook(DIR[m], useCyberspace.getState().cursor)
        expect(typeof to).toBe('object')
        useCyberspace.setState({ cursor: to as never })
        cursorOn(c)
        const want = stepCell(g, at, m, wellLook)
        expect(wellShardAim()!.target).toEqual(want)
        // The cursor is in that cell's middle gibson, so the view follows.
        const mid = cellCentre(g, want)
        const p = to as { x: bigint; y: bigint; z: bigint }
        expect(Number(p.x - AT.x)).toBe(Math.floor(0.5 + mid[0]))
        expect(Number(p.y - AT.y)).toBe(Math.floor(0.5 + mid[1]))
        expect(Number(p.z - AT.z)).toBe(Math.floor(0.5 + mid[2]))
        at = want
      }
      // Anything else moving the cursor: the cursor's own cell again.
      useCyberspace.setState({ cursor: { ...AT } })
      cursorOn(c)
      expect(wellShardAim()!.target).toEqual(c)
    })
  }

  it('the world’s steps go on as ever with nothing lined up', () => {
    look(PLACES[1][1])
    expect(wellStepHook(DIR.up, useCyberspace.getState().cursor)).toBe(false)
  })
})

describe('a shard nudged down past the ground: its origin goes under the surface while it still reaches above it (owner, 2027-01-02)', () => {
  // lineUp's shard reaches 2 gibsons over its origin at its base: on r 32 (layers 0.785 high) its origin may go down to
  // layer -2 (the top 0.43 over the ground), never -3 (it would be under it).
  const LOWEST = -2
  const GROUND: Array<[string, Cell]> = PLACES.filter(([n]) => n === 'top' || n === 'side' || n === 'underside').map(([n, c]) => [n, { ...c, k: 0 }])
  for (const [name, c] of GROUND) {
    it(`${name}, over MAIN: five presses of down stop at layer ${LOWEST}, it is kept there, and after a reload it is still there and met at the ground cell`, () => {
      lineUp(`deep-main-${name}`)
      useCyberspace.setState({ placeAim: { ...AT } })
      look(c)
      crossOn(c)
      expect(linedLowestSeat(g)).toBe(LOWEST)
      for (let n = 0; n < 5; n++) { stepCursor('down'); crossOn(c) }
      expect(wellShardAim()!.target).toEqual({ ...c, k: LOWEST })
      // Up one comes back up a layer: the presses past the lowest were not banked.
      stepCursor('up'); crossOn(c)
      expect(wellShardAim()!.target).toEqual({ ...c, k: LOWEST + 1 })
      stepCursor('down'); crossOn(c)
      expect(deployOnWell()).toBe(true)
      const W = useWellBuilds.getState().wells[0].id
      const key = cellKey({ ...c, k: LOWEST })
      expect([...buildsOf(W).shards.keys()]).toEqual([key])
      // Met (aimed at, mined) at the ground cell it comes out of.
      expect(shardSeatedAt(W, c)).toBe(key)
      // Reloaded: read back from this device's storage, the same cell.
      const well = useWellBuilds.getState().wells[0]
      resetWellBuildForTest(); setWellBuildForTest(true)
      useWellBuilds.setState({ wells: [well] })
      expect([...buildsOf(W).shards.keys()]).toEqual([key])
      expect(shardSeatedAt(W, c)).toBe(key)
    })
  }

  it('in VIEW: down steps past the ground to the same lowest layer, the cursor staying on the ground cell over it', () => {
    const c = GROUND[0][1]
    lineUp('deep-view')
    look(c)
    const w = useWellBuilds.getState().wells[0]
    const cursorOn = (cell: Cell): void => { wellCursor.now = { well: w, hit: { cell, prev: null, t: 0, normal: [0, 0, 0], through: 'start', core: false }, target: { ...cell }, air: true, look: [...wellLook.forward] as V } }
    cursorOn(c)
    for (let n = 0; n < 5; n++) {
      const to = wellStepHook(DIR.down, useCyberspace.getState().cursor)
      expect(typeof to).toBe('object')
      useCyberspace.setState({ cursor: to as never })
      cursorOn(c)
      const mid = cellCentre(g, c)
      const p = to as { x: bigint; y: bigint; z: bigint }
      expect(Number(p.y - AT.y)).toBe(Math.floor(0.5 + mid[1]))
    }
    expect(wellShardAim()!.target).toEqual({ ...c, k: LOWEST })
    expect(deployOnWell()).toBe(true)
    expect([...buildsOf(w.id).shards.keys()]).toEqual([cellKey({ ...c, k: LOWEST })])
  })

  it('a block in hand never goes under the ground: the arrows stop at layer 0 with nothing lined up that reaches', () => {
    expect(stepCell(g, { f: 2, i: 3, j: 3, k: 0 }, 'down', wellLook)).toEqual({ f: 2, i: 3, j: 3, k: 0 })
    expect(offsetCell(g, { f: 2, i: 3, j: 3, k: 1 }, { away: 0, right: 0, up: -4 }, wellLook)).toEqual({ f: 2, i: 3, j: 3, k: 0 })
  })
})
