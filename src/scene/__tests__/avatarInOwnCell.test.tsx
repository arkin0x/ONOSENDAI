/**
 * avatarInOwnCell.test.tsx: zoomed out to the top of the ladder, your avatar
 * (and anyone else's) is drawn inside the cell it stands in, the cell VIEW's
 * cursor box outlines when the cursor is on you (owner, 2026-12-17: "I just
 * spawned with a fresh pubkey, and when I zoom out to 2^84 ... the avatar red
 * icosahedron is outside of the cursor which is on the octant that I'm
 * currently inside").
 *
 * The cause was the rest drop (scene/useRestDrop.ts): zoomed out past a
 * gibson an avatar stands on its cell's floor, half a cell under the cell's
 * centre. From 2^80 up the avatar is placed at its true point, not the
 * centre, so the drop put it half a cell under the point, and its marker,
 * shrunk to a sixteenth of a cell at 2^84, sank out of the bottom of its own
 * cell wherever the point was in the cell's lower half.
 *
 * Real Avatar and OtherAvatar in a real R3F root, at the throwaway spawn the
 * owner used (its point sits a quarter of the way up its 2^84 cell) and at
 * corners of a cell: the drawn group is at the true point from 2^80 to 2^84,
 * inside the cursor's cell, and below 2^80 the drop is unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../AvatarShape', async () => {
  const { createElement } = await import('react')
  return { AvatarShape: (props: { outline?: boolean }) => createElement('group', { name: props.outline ? 'proven-outline' : 'avatar-shape' }) }
})
vi.mock('../TapTarget', async (real) => ({ ...(await real<object>()), TapTarget: () => null }))
vi.mock('../WorldLabel', () => ({ WorldLabel: () => null }))
vi.mock('../../store/useAvatars', async (real) => ({ ...(await real<object>()), useAvatarShard: () => null }))

import { createElement } from 'react'
import { Vector3 } from 'three'
import { coordToXyz } from 'cyberspace-core'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Avatar } from '../Avatar'
import { OtherAvatar } from '../OtherAvatar'
import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { cubeAt } from '../../lib/buildCursor'
import { aimCentres, CONTINUOUS_SCALE_MIN, placeCentre, type Position } from '../../lib/space'
import { MARKER_LIFT } from '../avatarMarker'
import { spectatorScale } from '../../lib/avatar'
import { REST_FLOOR } from '../../store/walkWalls'
import { restShift } from '../useRestDrop'

/** The owner's throwaway identity's spawn (public key only): ideaspace, y a quarter of the way up its 2^84 cell. */
const SPAWN_PK = '64e4ff3fca3960240c5ac2f58ad14e807c8a855a23c5b78ae6565a6019cac3b1'
const SPAWN = (() => { const p = coordToXyz(BigInt('0x' + SPAWN_PK)); return { x: p.x, y: p.y, z: p.z } })()
const TOP = (1n << 85n) - 1n
/** The low and high corners of the space, and a point just over the middle of the top cell on every axis. */
const CORNERS: Position[] = [
  { x: 0n, y: 0n, z: 0n },
  { x: TOP, y: TOP, z: TOP },
  { x: 1n << 84n, y: (1n << 84n) + 1n, z: TOP - (1n << 83n) },
]
const PK = 'c'.repeat(64)

let r: R3fRoot
let before: ReturnType<typeof useCyberspace.getState>

beforeEach(async () => {
  before = useCyberspace.getState()
  r = await r3fRoot()
})

afterEach(async () => {
  await r?.unmount()
  useCyberspace.setState({ identity: before.identity, anchor: before.anchor, position: before.position, cursor: before.cursor, focus: before.focus, scaleExp: before.scaleExp, plane: before.plane, anchorPlane: before.anchorPlane, walking: false })
})

/** VIEW over your own avatar at `at`, zoomed to 2^`scaleExp`: the cursor on you, the view centred there (viewToggle). */
async function viewAt(at: Position, scaleExp: number): Promise<void> {
  useCyberspace.setState({
    identity: { ...before.identity, pubkey: PK },
    position: at, cursor: at, anchor: at, plane: 1, headPlane: 1, anchorPlane: 1, scaleExp, walking: false,
    spectate: null, exploreIndex: null,
    focus: { position: { ...at }, plane: 1, label: 'VIEW', drive: true, view: true },
  })
  commitAnchor(at)
  commitScale(scaleExp)
}

/** The drawn avatar's centre in the world, after enough frames for the drop's ease to settle. */
async function drawnAt(name: string): Promise<Vector3> {
  for (let i = 0; i < 90; i++) await r.frame()
  const shape = r.state().scene.getObjectByName(name)
  expect(shape).toBeDefined()
  return shape!.getWorldPosition(new Vector3())
}

/** Whether `p` lies in the unit cube about `c` (the cursor's cell outline: a 1 x 1 x 1 box at the cell's centre). */
function inside(p: Vector3, c: readonly number[]): boolean {
  return Math.abs(p.x - c[0]) <= 0.5 && Math.abs(p.y - c[1]) <= 0.5 && Math.abs(p.z - c[2]) <= 0.5
}

describe('your avatar zoomed out to the top of the ladder', () => {
  for (const scaleExp of [84, 83, 82, 81, 80]) {
    it(`at the owner's spawn, 2^${scaleExp}: drawn at its true point, inside the cursor's cell`, async () => {
      await viewAt(SPAWN, scaleExp)
      await r.render(createElement(Avatar))
      const p = await drawnAt('avatar-shape')
      const s = useCyberspace.getState()
      const axes = s.axes()
      const origin = alignedOrigin(s.anchor, scaleExp)
      const cell = aimCentres(cubeAt(s, false), origin, scaleExp, axes).cell
      const point = placeCentre(SPAWN, origin, scaleExp, axes)
      expect(p.x).toBeCloseTo(point[0], 6)
      expect(p.y).toBeCloseTo(point[1], 6)
      expect(p.z).toBeCloseTo(point[2], 6)
      expect(inside(p, cell)).toBe(true)
    })
  }

  it('at the corners of the space, 2^84 and 2^83: inside the cursor cell every time', async () => {
    await r.render(createElement(Avatar))
    for (const at of CORNERS) {
      for (const scaleExp of [84, 83]) {
        await viewAt(at, scaleExp)
        const p = await drawnAt('avatar-shape')
        const s = useCyberspace.getState()
        const cell = aimCentres(cubeAt(s, false), alignedOrigin(s.anchor, scaleExp), scaleExp, s.axes()).cell
        expect(inside(p, cell), `${at.x},${at.y},${at.z} at 2^${scaleExp}`).toBe(true)
      }
    }
  })

  it('was half a cell low before: the shift the drop used to give at 2^84 takes the spawn out of its cell', () => {
    const lift = MARKER_LIFT * spectatorScale(84)
    // What the drop drew (lift less the floor), against the spawn's place in its 2^84 cell, 0.245 of the way up.
    const old = lift - REST_FLOOR
    const up = Number(((SPAWN.y - ((SPAWN.y >> 84n) << 84n)) * 10_000n) >> 84n) / 10_000
    expect(up - 0.5 + old).toBeLessThan(-0.5)
    expect(restShift(lift, REST_FLOOR, 84)).toBe(0)
  })
})

describe('below the continuous range nothing changes', () => {
  it('the marker still stands on its cell floor, lifted onto it: no net shift at 2^40', async () => {
    await viewAt(SPAWN, 40)
    await r.render(createElement(Avatar))
    const p = await drawnAt('avatar-shape')
    const s = useCyberspace.getState()
    const cell = aimCentres(cubeAt(s, false), alignedOrigin(s.anchor, 40), 40, s.axes()).cell
    // At the cell's centre (placeCentre snaps below 2^80), as before.
    expect(p.x).toBeCloseTo(cell[0], 6)
    expect(p.y).toBeCloseTo(cell[1], 6)
    expect(p.z).toBeCloseTo(cell[2], 6)
  })

  it('restShift is lift less drop below 2^80 and nothing from it up', () => {
    expect(restShift(0.5, 0.5, 79)).toBe(0)
    expect(restShift(0, REST_FLOOR, 79)).toBe(-REST_FLOOR)
    expect(restShift(0.3, 0.1, 0)).toBeCloseTo(0.2)
    for (let e = CONTINUOUS_SCALE_MIN; e <= 84; e++) expect(restShift(MARKER_LIFT * spectatorScale(e), REST_FLOOR, e)).toBe(0)
  })
})

describe("someone else's avatar zoomed out", () => {
  it('stands at their true point inside their cell at 2^84, as yours does', async () => {
    await viewAt(SPAWN, 84)
    const other: Position = { x: SPAWN.x + 5n, y: SPAWN.y, z: SPAWN.z }
    const s = useCyberspace.getState()
    const axes = s.axes()
    const origin = alignedOrigin(s.anchor, 84)
    const place = (q: Position) => placeCentre(q, origin, 84, axes)
    const at = place(other)
    await r.render(createElement(OtherAvatar, { pubkey: 'd'.repeat(64), color: '#fff', center: at, position: other, place, label: 'them', labelOpacity: 1 }))
    const p = await drawnAt('avatar-shape')
    expect(p.x).toBeCloseTo(at[0], 6)
    expect(p.y).toBeCloseTo(at[1], 6)
    expect(p.z).toBeCloseTo(at[2], 6)
    const cell = aimCentres(other, origin, 84, axes).cell
    expect(inside(p, cell)).toBe(true)
  })
})
