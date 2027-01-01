/**
 * spectateCeiling.test.tsx: the avatar you spectate, upside down on a Mossweave ceiling, hangs from it: feet on the
 * ceiling's face, top toward cyberspace down (owner, 2027-01-01: a spectator far away saw him upright, his head stuck
 * in the ceiling he stood on).
 *
 * Real Avatar in a real R3F root, spectating in VIEW. Off live state, the ceiling is read off the blocks drawn round a
 * far focus (store/useTvTerrain.ts tvTerrainVoxels, as scene/FarTerrain.tsx fills them), as Cyberspace TV reads it.
 * Live, where and how they stand is live state's, drawn as OtherAvatar draws everybody live. On open ground, as
 * before: upright, on its gibson's floor.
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
import { Quaternion, Vector3 } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Avatar } from '../Avatar'
import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { placeCentre, renderDirection, type AxisDirection, type Position } from '../../lib/space'
import { MARKER_LIFT } from '../avatarMarker'
import { spectatorScale } from '../../lib/avatar'
import { REST_FLOOR } from '../../store/walkWalls'
import { tvTerrainVoxels } from '../../store/useTvTerrain'
import { useLiveDrawn } from '../../store/liveState'
import { facing } from '../../lib/live/turn'
import type { Drawn } from '../../lib/live/viewer'
import { idx } from '../../lib/terrain/coords'
import { MOSSWEAVE } from '../../lib/materials/materialRecipes'
import { GRIDSTONE } from '../../lib/blueprint/recipes'
import { spectatedUp } from '../spectateSurface'

/** The far focus's 3 x 3 x 3 chunks, and the cell he stands in, in the middle one. */
const CORNER = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n, plane: 0 }
const W: Position = { x: CORNER.x + 48n, y: CORNER.y + 48n, z: CORNER.z + 48n }
const at = (dx: number, dy = 0, dz = 0): Position => ({ x: W.x + BigInt(dx), y: W.y + BigInt(dy), z: W.z + BigInt(dz) })
const HIM = 'd'.repeat(64)
const ME = 'c'.repeat(64)
/** The icosahedron's lift onto its lowest vertex at a gibson a cell (avatarLift.ts liftOf). */
const LIFT = MARKER_LIFT * spectatorScale(0)
/** His chain: three steps along under the ceiling, to W. */
const chain = [at(-3), at(-2), at(-1), at(0)].map((position, i) => ({ id: String(i).repeat(64), pubkey: HIM, createdAt: 1_795_000_000 + i * 10, type: 'hop', name: 'hop', role: 'link', coordHex: '', position, plane: 0 as const }))

function put(dx: number, dy: number, dz: number, id: number): void {
  const lx = 48 + dx, ly = 48 + dy, lz = 48 + dz
  ;(tvTerrainVoxels.cells[(lx >> 5) + 3 * (ly >> 5) + 9 * (lz >> 5)] as Uint8Array)[idx(lx & 31, ly & 31, lz & 31)] = id
}
/** Open air round him; `ceiling`: a Mossweave slab right over his head; else a rock floor under his feet. */
function blocks(ceiling: boolean): void {
  tvTerrainVoxels.corner = CORNER
  for (let i = 0; i < 27; i++) tvTerrainVoxels.cells[i] = new Uint8Array(32768)
  for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) put(dx, ceiling ? 1 : -1, dz, ceiling ? MOSSWEAVE : GRIDSTONE)
}

let r: R3fRoot
let before: ReturnType<typeof useCyberspace.getState>

beforeEach(async () => {
  before = useCyberspace.getState()
  // Spectating him in VIEW, far from your own head: the cursor on him.
  useCyberspace.setState({
    identity: { ...before.identity, pubkey: ME },
    position: { x: 1n, y: 1n, z: 1n }, anchor: W, cursor: W, plane: 0, headPlane: 0, anchorPlane: 0, scaleExp: 0, walking: false, exploreIndex: null,
    focus: { position: { ...W }, plane: 0, label: 'VIEW', drive: true, view: true },
    spectate: { pubkey: HIM, npub: '', events: [], actions: chain, lastActive: chain[3].createdAt, status: 'live', returnView: before.view, known: null },
    focusChain: () => chain,
    focusStand: (i: number) => chain[i] ?? null,
  } as never)
  commitAnchor(W)
  commitScale(0)
  useLiveDrawn.setState({ drawn: {} })
  r = await r3fRoot(undefined, { frameClock: true })
})

afterEach(async () => {
  await r?.unmount()
  tvTerrainVoxels.corner = null
  tvTerrainVoxels.cells.fill(undefined)
  useLiveDrawn.setState({ drawn: {} })
  useCyberspace.setState({ identity: before.identity, anchor: before.anchor, position: before.position, cursor: before.cursor, focus: before.focus, scaleExp: before.scaleExp, plane: before.plane, anchorPlane: before.anchorPlane, walking: false, spectate: null, focusChain: before.focusChain, focusStand: before.focusStand } as never)
})

/** Where cyberspace `up` is drawn in the store's view. */
const drawnAs = (up: AxisDirection): Vector3 => new Vector3(...renderDirection(useCyberspace.getState().axes(), up.axis)).multiplyScalar(up.dir)
const DOWN: AxisDirection = { axis: 'y', dir: -1 }
const UP: AxisDirection = { axis: 'y', dir: 1 }
/** The centre of his cell, as drawn. */
const centre = (): Vector3 => new Vector3(...placeCentre(W, alignedOrigin(W, 0), 0, useCyberspace.getState().axes()))

/** The drawn shape's place and the way its top points, after enough frames for every ease to settle. */
async function drawn(): Promise<{ at: Vector3; top: Vector3 }> {
  for (let i = 0; i < 120; i++) await r.frame()
  const shape = r.state().scene.getObjectByName('avatar-shape')
  expect(shape).toBeDefined()
  return { at: shape!.getWorldPosition(new Vector3()), top: new Vector3(0, 1, 0).applyQuaternion(shape!.getWorldQuaternion(new Quaternion())) }
}

describe('the avatar you spectate, upside down on a Mossweave ceiling', () => {
  it('reads the ceiling off the far focus\'s blocks', () => {
    blocks(true)
    expect(spectatedUp([at(-1), at(0)], 0)).toEqual(DOWN)
    blocks(false)
    expect(spectatedUp([at(-1), at(0)], 0)).toBeNull()
  })

  it('off live state: hangs from the ceiling, feet on its face, top toward cyberspace down', async () => {
    blocks(true)
    await r.render(createElement(Avatar))
    const { at: p, top } = await drawn()
    // Its feet on the ceiling's face, half a gibson over the cell's centre, the icosahedron lifted down off it.
    const want = centre().addScaledVector(drawnAs(DOWN), LIFT - REST_FLOOR)
    expect(p.distanceTo(want)).toBeLessThan(1e-4)
    expect(top.dot(drawnAs(DOWN))).toBeGreaterThan(0.999)
    // What was drawn before: upright on the cell's floor, its head in the ceiling.
    expect(p.distanceTo(centre().addScaledVector(drawnAs(UP), LIFT - REST_FLOOR))).toBeGreaterThan(0.2)
  })

  it('live: where and how live state has them, its up a ceiling\'s', async () => {
    blocks(false)
    const live: Drawn = {
      origin: W, x: 0.5, y: 1, z: 0.5, turn: facing([1, 0, 0], [0, -1, 0], null, [0, 0, 0, 1]), up: [0, -1, 0], mode: 0,
      item: '', itemSize: 0, ship: null, shipSize: 0, size: 1, opacity: 1, live: 1, source: 'live', cut: false, blending: false,
    }
    useLiveDrawn.setState({ drawn: { [HIM]: live } })
    await r.render(createElement(Avatar))
    const { at: p, top } = await drawn()
    // Their feet at the ceiling's face (a gibson up from the cell's corner), lifted down off it along their up.
    const want = centre().addScaledVector(drawnAs(UP), 0.5 - LIFT)
    expect(p.distanceTo(want)).toBeLessThan(1e-4)
    expect(top.dot(drawnAs(DOWN))).toBeGreaterThan(0.999)
  })

  it('on open ground, as before: upright on its gibson\'s floor', async () => {
    blocks(false)
    await r.render(createElement(Avatar))
    const { at: p, top } = await drawn()
    expect(p.distanceTo(centre().addScaledVector(drawnAs(UP), LIFT - REST_FLOOR))).toBeLessThan(1e-4)
    expect(top.dot(drawnAs(UP))).toBeGreaterThan(0.999)
  })
})
