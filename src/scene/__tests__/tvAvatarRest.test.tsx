/**
 * tvAvatarRest.test.tsx: on Cyberspace TV an avatar stands on the surface under it as it does in the live game (owner,
 * 2026-12-28, TV parity: TV drew every avatar half a block over the floor).
 *
 * - On TV (OtherAvatar given `scaleExp`) a worn shape's origin, its feet, stands on its gibson's floor, exactly where
 *   the live game draws the same avatar. The icosahedron is lifted onto the floor by its half height, half a block,
 *   so it stays where it was.
 * - A TERRAIN walker's glide (`rise`) puts it at a footing's centre; it then stands on that footing's floor.
 * - On a Mossweave wall (`up`, lib/tv/tapeFacing.ts tapeUp) its feet are on the wall, not on the floor.
 * - Stepping from the floor onto a wall it swings onto the wall along the glide, and settles there (AvatarRest).
 * - TV's camera and trail still follow its gibson's centre (restedFrom), so their framing is as it was.
 * - Its name is drawn over the scene on TV (WorldLabel onTop, drawOver): standing at a wall's foot, half the name was
 *   inside the wall and the wall hid it. The live game's names keep the depth test.
 *
 * Real OtherAvatar in a real R3F root (test/r3fRoot.ts), the shape and the label stubbed, as avatarInOwnCell does.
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
  return { AvatarShape: () => createElement('group', { name: 'avatar-shape' }) }
})
vi.mock('../TapTarget', async (real) => ({ ...(await real<object>()), TapTarget: () => null }))
/** The name label's props as last drawn: the label itself is stubbed (troika fetches a font). */
const named = vi.hoisted(() => ({ props: null as null | { onTop?: boolean } }))
vi.mock('../WorldLabel', async (real) => ({ ...(await real<object>()), WorldLabel: (p: { onTop?: boolean }) => { named.props = p; return null } }))
/** What the walker wears: a worn shape (its origin its feet), or null for the icosahedron. */
const wear = vi.hoisted(() => ({ shard: null as unknown }))
vi.mock('../../store/useAvatars', async (real) => ({ ...(await real<object>()), useAvatarShard: () => wear.shard }))

import { createElement } from 'react'
import { BufferGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { OtherAvatar } from '../OtherAvatar'
import { alignedOrigin, useCyberspace } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { placeCentre, renderDirection, type AxisDirection, type Position, type ViewAxes } from '../../lib/space'
import { MARKER_LIFT } from '../avatarMarker'
import { spectatorScale } from '../../lib/avatar'
import { REST_FLOOR } from '../../store/walkWalls'
import { AvatarRest, restedFrom, upOfAxis } from '../useRestDrop'
import { drawnAvatars } from '../../lib/targets'
import { ON_TOP_ORDER, drawOver } from '../WorldLabel'

const BASE = 1n << 70n
const ANCHOR: Position = { x: BASE, y: BASE, z: BASE }
const THEM: Position = { x: BASE + 3n, y: BASE, z: BASE + 2n }
const PK = 'e'.repeat(64)
/** The icosahedron's lift onto its lowest vertex at a gibson a cell (avatarLift.ts liftOf). */
const LIFT = MARKER_LIFT * spectatorScale(0)
/** A small dart, its feet at its origin, as a worn shape is: no lift. */
const v = (x: number, y: number, z: number) => ({ p: [0, 0, 0], t: [x, y, z], c: [1, 0.5, 0.2] })
const DART = { id: 'dart', name: 'Dart', unit: 0, extent: 1, mode: 'solid', up: false, spin: 0,
  vertices: [v(0, 12, 60), v(-36, 0, -36), v(36, 0, -36), v(0, 66, -36)], faces: [[0, 2, 1], [0, 3, 2], [0, 1, 3], [1, 2, 3]] }

let r: R3fRoot
let before: ReturnType<typeof useCyberspace.getState>

beforeEach(async () => {
  before = useCyberspace.getState()
  useCyberspace.setState({ anchor: ANCHOR, position: ANCHOR, cursor: ANCHOR, plane: 0, anchorPlane: 0, scaleExp: 0, walking: false, spectate: null, focus: null })
  commitAnchor(ANCHOR)
  commitScale(0)
  wear.shard = DART
  r = await r3fRoot()
})

afterEach(async () => {
  await r?.unmount()
  useCyberspace.setState({ anchor: before.anchor, position: before.position, cursor: before.cursor, focus: before.focus, scaleExp: before.scaleExp, plane: before.plane, anchorPlane: before.anchorPlane, walking: false })
})

const place = (q: Position): [number, number, number] => placeCentre(q, alignedOrigin(ANCHOR, 0), 0, useCyberspace.getState().axes())

async function drawnAt(): Promise<Vector3> {
  for (let i = 0; i < 30; i++) await r.frame()
  const shape = r.state().scene.getObjectByName('avatar-shape')
  expect(shape).toBeDefined()
  return shape!.getWorldPosition(new Vector3())
}

/** Render direction of `up` in the store's view. */
const upOf = (up: AxisDirection): Vector3 => new Vector3(...renderDirection(useCyberspace.getState().axes(), up.axis)).multiplyScalar(up.dir)

function avatar(tv: boolean, extra: Partial<Parameters<typeof OtherAvatar>[0]> = {}) {
  const centre = place(THEM)
  return createElement(OtherAvatar, { pubkey: PK, color: '#f00', center: centre, position: THEM, place, label: 'them', labelOpacity: 1, ...(tv ? { scaleExp: 0, keepShape: true, tappable: false } : {}), ...extra })
}

describe('an avatar on Cyberspace TV stands on the floor, as in the game', () => {
  it('on TV: a worn shape\'s feet on its gibson\'s floor, not at the cell\'s centre', async () => {
    await r.render(avatar(true))
    const p = await drawnAt()
    const c = new Vector3(...place(THEM))
    const want = c.clone().addScaledVector(upOf({ axis: 'y', dir: 1 }), -REST_FLOOR)
    expect(p.distanceTo(want)).toBeLessThan(1e-6)
    // What TV drew before: the cell's centre, half a block over the floor.
    expect(p.distanceTo(c)).toBeGreaterThan(0.4)
  })

  it('the icosahedron, lifted onto the floor by its half height, stays where it was', async () => {
    wear.shard = null
    await r.render(avatar(true))
    const p = await drawnAt()
    const want = new Vector3(...place(THEM)).addScaledVector(upOf({ axis: 'y', dir: 1 }), LIFT - REST_FLOOR)
    expect(p.distanceTo(want)).toBeLessThan(1e-6)
  })

  it('where the live game draws the same avatar', async () => {
    await r.render(avatar(false))
    const live = await drawnAt()
    await r.render(null)
    await r.render(avatar(true))
    const tv = await drawnAt()
    expect(tv.distanceTo(live)).toBeLessThan(1e-6)
  })

  it('a TERRAIN walker\'s glide puts it at a footing\'s centre, and it stands on that footing\'s floor', async () => {
    // A stand-in for lib/tv/terrainGlide.ts GroundGlide: the footing it walks onto is centred 2 cells up.
    const footing = place(THEM)[1] + 2
    await r.render(avatar(true, { rise: { apply: (q: Vector3) => { q.y = footing } } }))
    const p = await drawnAt()
    expect(p.y).toBeCloseTo(footing - REST_FLOOR, 6)
  })

  it('leaves TV\'s camera and trail following its gibson\'s centre', async () => {
    await r.render(avatar(true, { up: { axis: 'x', dir: 1 } }))
    await drawnAt()
    const g = drawnAvatars[PK]
    expect(g).toBeDefined()
    expect(restedFrom(g, new Vector3()).distanceTo(new Vector3(...place(THEM)))).toBeLessThan(1e-6)
  })

  it('on a Mossweave wall its feet are on the wall', async () => {
    const wall: AxisDirection = { axis: 'x', dir: -1 }
    await r.render(avatar(true, { up: wall }))
    const p = await drawnAt()
    const want = new Vector3(...place(THEM)).addScaledVector(upOf(wall), -REST_FLOOR)
    expect(p.distanceTo(want)).toBeLessThan(1e-6)
  })
})

describe('its name on Cyberspace TV', () => {
  it('is drawn over the scene on TV, so a wall at its feet cannot hide it', async () => {
    await r.render(avatar(true, { up: { axis: 'x', dir: -1 } }))
    await drawnAt()
    expect(named.props?.onTop).toBe(true)
  })

  it('keeps the depth test in the live game', async () => {
    await r.render(avatar(false))
    await drawnAt()
    expect(named.props?.onTop).toBe(false)
  })

  it('drawOver: the line and its outline skip the depth test, drawn after the terrain and the vines', () => {
    // A troika line with an outline draws as one mesh of two materials, the outline first.
    const mats = [new MeshBasicMaterial({ transparent: true }), new MeshBasicMaterial({ transparent: true })]
    const t = new Mesh(new BufferGeometry(), mats)
    drawOver(t)
    for (const m of mats) {
      expect(m.depthTest).toBe(false)
      expect(m.depthWrite).toBe(false)
    }
    expect(t.renderOrder).toBe(ON_TOP_ORDER)
    expect(ON_TOP_ORDER).toBeGreaterThan(10)
  })
})

describe('AvatarRest, how an avatar settles on a new surface', () => {
  /** The view unturned: render x, y, z are cyberspace x, y, z. */
  const SAME: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
  const at = (rest: AvatarRest, left: number, now: number, up: readonly [number, number, number], lift = 0, axes: ViewAxes = SAME): Vector3 => {
    const p = new Vector3()
    rest.shift(p, left, now, REST_FLOOR, lift, 0, up, axes)
    return p
  }
  it('stands at once where it is first drawn', () => {
    expect(at(new AvatarRest(), 0, 0, [0, 1, 0]).y).toBeCloseTo(-REST_FLOOR, 9)
  })
  it('swings from the floor onto a wall along the glide, and is on the wall when it lands', () => {
    const rest = new AvatarRest()
    at(rest, 0, 0, [0, 1, 0])
    rest.moved(4)
    const mid = at(rest, 2, 100, [1, 0, 0])
    expect(mid.x).toBeCloseTo(-REST_FLOOR / 2, 9)
    expect(mid.y).toBeCloseTo(-REST_FLOOR / 2, 9)
    // Landed, then settled.
    let end = at(rest, 0, 200, [1, 0, 0])
    for (let t = 300; t < 3000; t += 16) end = at(rest, 0, t, [1, 0, 0])
    expect(end.x).toBeCloseTo(-REST_FLOOR, 4)
    expect(end.y).toBeCloseTo(0, 4)
  })
  it('keeps a walker on the ground exactly as before: the drop blended along the glide', () => {
    const rest = new AvatarRest()
    const p = new Vector3()
    rest.shift(p, 0, 0, 0.2, 0, 0, [0, 1, 0], SAME)
    expect(p.y).toBeCloseTo(-0.2, 9)
    rest.moved(2)
    p.set(0, 0, 0)
    rest.shift(p, 1, 50, 0.5, 0, 0, [0, 1, 0], SAME)
    expect(p.y).toBeCloseTo(-0.35, 9)
  })
  it('a turn of the view moves the rest with the world at once, never sliding it off the floor (the live game)', () => {
    const rest = new AvatarRest()
    // Settled on the floor, cyberspace +Y up, in the unturned view.
    for (let t = 0; t < 1000; t += 16) at(rest, 0, t, upOfAxis(null))
    // The view turned so cyberspace +Y is drawn along render +X (and render up is cyberspace -X): on the very next frame
    // the drop is along render -X, whole, with nothing left over along the old way.
    const turned: ViewAxes = { right: { axis: 'y', dir: 1 }, up: { axis: 'x', dir: -1 }, out: { axis: 'z', dir: 1 } }
    const p = at(rest, 0, 1016, upOfAxis(null), 0, turned)
    expect(p.x).toBeCloseTo(-REST_FLOOR, 9)
    expect(p.y).toBeCloseTo(0, 9)
    expect(p.z).toBeCloseTo(0, 9)
    // And back again, as at once.
    const q = at(rest, 0, 1032, upOfAxis(null))
    expect(q.y).toBeCloseTo(-REST_FLOOR, 9)
    expect(q.x).toBeCloseTo(0, 9)
  })
  it('a turn of the view during a glide moves the rest with the world at once (the live game)', () => {
    const turned: ViewAxes = { right: { axis: 'y', dir: 1 }, up: { axis: 'x', dir: -1 }, out: { axis: 'z', dir: 1 } }
    const rest = new AvatarRest()
    for (let t = 0; t < 1000; t += 16) at(rest, 0, t, upOfAxis(null))
    // A walk along the floor: halfway along its glide, the view turns.
    rest.moved(4)
    at(rest, 3, 1016, upOfAxis(null))
    const p = at(rest, 2, 1032, upOfAxis(null), 0, turned)
    expect(p.x).toBeCloseTo(-REST_FLOOR, 9)
    expect(p.y).toBeCloseTo(0, 9)
    expect(p.z).toBeCloseTo(0, 9)
    // Turned back, mid glide still: back on the floor at once.
    const q = at(rest, 1, 1048, upOfAxis(null))
    expect(q.y).toBeCloseTo(-REST_FLOOR, 9)
    expect(q.x).toBeCloseTo(0, 9)
  })
  it('a turn of the view while it swings onto a wall keeps the swing where it was in the world (TV Mossweave)', () => {
    const turned: ViewAxes = { right: { axis: 'y', dir: 1 }, up: { axis: 'x', dir: -1 }, out: { axis: 'z', dir: 1 } }
    const rest = new AvatarRest()
    at(rest, 0, 0, upOfAxis(null))
    rest.moved(4)
    // Halfway from the floor (cyberspace +Y) onto a wall (cyberspace +X): its up is half of each, in cyberspace.
    const p = at(rest, 2, 100, upOfAxis({ axis: 'x', dir: 1 }), 0, turned)
    // In the turned view cyberspace +Y is render +X, and cyberspace +X is render -Y.
    expect(p.x).toBeCloseTo(-REST_FLOOR / 2, 9)
    expect(p.y).toBeCloseTo(REST_FLOOR / 2, 9)
    expect(p.z).toBeCloseTo(0, 9)
  })
  it('upOfAxis gives each of the six ways, cyberspace +Y for none', () => {
    expect(upOfAxis(null)).toEqual([0, 1, 0])
    expect(upOfAxis({ axis: 'x', dir: -1 })).toEqual([-1, 0, 0])
    expect(upOfAxis({ axis: 'z', dir: 1 })).toEqual([0, 0, 1])
    expect(upOfAxis({ axis: 'y', dir: -1 })).toBe(upOfAxis({ axis: 'y', dir: -1 }))
  })
})
