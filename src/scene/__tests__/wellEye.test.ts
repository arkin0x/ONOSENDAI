/**
 * wellEye.test.ts - the WALK camera round a ball a gravity well holds you on (scene/walkEyeRig.ts, scene/wellRoll.ts):
 * wherever on it you stand, the camera is your eye's height over the ground under you, as it is on top. Before
 * 2026-12-22 the walls were asked about the eye the world's way up: on the underside it was drawn in the ground.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/contacts', () => ({ GENERAL_RELAYS: [], followsOf: async () => [], fetchContacts: async () => [] }))

import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { EYE_ROOM, WalkEyeRig } from '../walkEyeRig'
import { rollCamera, unrollCamera, wellTurn, wellUp } from '../wellRoll'
import { csDirection } from '../../lib/pose'
import type { AxisDirection, Position } from '../../lib/space'
import { WALL_AXES, clearWalls, wallItemsAt, wallsBuilt } from '../../store/walkWalls'
import { useShards, type WorldItem } from '../../store/useShards'
import { wellHold, wellView, resetWellHold } from '../../store/wellHold'
import { roundBall } from '../../store/fixtures/roundBall'

type V3 = [number, number, number]
const R = 40
const MID: Position = { x: 1000n, y: 1000n, z: 1000n }
const PLANE = 1
const WORLD_UP: AxisDirection = { axis: 'y', dir: 1 }
/** The icosahedron's eye over its origin. */
const EYE = 0.875
const original = useShards.getState().worldItems

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] }
/** Cyberspace to render: the axes' own inverse. */
const toRender = (v: V3): V3 => { const a = WALL_AXES, c = { x: v[0], y: v[1], z: v[2] }; return [c[a.right.axis] * a.right.dir, c[a.up.axis] * a.up.dir, c[a.out.axis] * a.out.dir] }

/** The walker's gibson at `p`: the nearest whose middle is outside the ball, as the walk is never in one inside it. */
function gibsonOf(p: V3): V3 {
  let best: V3 | null = null, d = Infinity
  for (let n = 0; n < 27; n++) {
    const c: V3 = [Math.round(p[0]) + (n % 3) - 1, Math.round(p[1]) + (Math.floor(n / 3) % 3) - 1, Math.round(p[2]) + Math.floor(n / 9) - 1]
    const away = Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2])
    if (away < d && Math.hypot(...c) > skin(unit(c)) + 1e-3) { best = c; d = away }
  }
  return best!
}

/** One frame of the camera for a walker at `p` from the ball's middle, its up `up`, as the rig draws it (Scene.tsx Rig): where it is, and its own up. */
function camera(rig: WalkEyeRig, p: V3, up: V3, look: V3, now: number): { at: V3; up: V3 } {
  wellView.turned = true
  wellHold.active = true
  wellView.up.set(up)
  const c = gibsonOf(p)
  const cursor: Position = { x: MID.x + BigInt(c[0]), y: MID.y + BigInt(c[1]), z: MID.z + BigInt(c[2]) }
  const cam = new PerspectiveCamera()
  const pivot = new Vector3(...toRender(p))
  const f = { x: look[0], y: look[1], z: look[2] }
  const eye = rig.offset({ shard: null, scaleExp: 0, axes: WALL_AXES, plane: PLANE, cursor, lead: toRender([p[0] - c[0], p[1] - c[1], p[2] - c[2]]), forward: f, up: wellUp() ?? WORLD_UP, turn: wellTurn(WALL_AXES), walls: true, stand: 2, now }, new Vector3())
  cam.position.copy(pivot).add(eye)
  rollCamera(cam, pivot, WALL_AXES, new Quaternion(), null)
  const at = csDirection(WALL_AXES, cam.position.toArray()) as V3
  const own = csDirection(WALL_AXES, new Vector3(0, 1, 0).applyQuaternion(cam.quaternion).toArray()) as V3
  unrollCamera(cam)
  return { at, up: own }
}

const ball = roundBall(R)
const corners = ball.vertices.map((q) => { const t = (q as { t?: V3 }).t ?? [0, 0, 0]; return [q.p[0] + t[0] / 120, q.p[1] + t[1] / 120, -(q.p[2] + t[2] / 120)] as V3 })
const flats = ball.faces.map((f) => f.map((i) => corners[i]) as [V3, V3, V3])
/** How far from the ball's middle its skin is along `u`: the flat faces lie a little under R. */
function skin(u: V3): number {
  for (const [a, b, c] of flats) {
    const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], x = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
    const n = x(sub(b, a), sub(c, a)), d = dot(n, u)
    if (Math.abs(d) < 1e-9) continue
    const s = dot(n, a) / d
    if (s <= 0) continue
    const q: V3 = [u[0] * s, u[1] * s, u[2] * s]
    const k = [dot(x(sub(b, a), sub(q, a)), n), dot(x(sub(c, b), sub(q, b)), n), dot(x(sub(a, c), sub(q, c)), n)]
    if (k.every((e) => e >= -1e-9) || k.every((e) => e <= 1e-9)) return s
  }
  throw new Error('no skin')
}

describe('the eye round a ball a well holds you on', () => {
  beforeEach(async () => {
    resetWellHold()
    clearWalls()
    const items = [{ key: 'ball', type: 'shard', at: MID, plane: PLANE, height: 84, mine: false, shard: ball }] as unknown as WorldItem[]
    useShards.setState({ worldItems: () => items })
    wallItemsAt(PLANE, { ...MID, y: MID.y + BigInt(R) })
    new WalkEyeRig().offset({ shard: null, scaleExp: 0, axes: WALL_AXES, plane: PLANE, cursor: { ...MID, y: MID.y + BigInt(R + 1) }, lead: [0, 0, 0], forward: { x: 0, y: 0, z: -1 }, up: WORLD_UP, walls: true, stand: 2, now: 0 }, new Vector3())
    await wallsBuilt()
  })
  afterEach(() => { resetWellHold(); wellTurnHome(); useShards.setState({ worldItems: original }); clearWalls() })

  const places: Array<[string, V3]> = [
    ['on top', [0.02, 1, 0.03]], ['at the side', [1, 0.02, 0.03]], ['at the other side', [-0.03, -0.02, 1]], ['underneath', [0.02, -1, 0.03]],
    ['on the way down', [0.7, 0.72, 0.1]], ['on the way under', [0.5, -0.8, -0.3]], ['on the diagonal', [-0.6, -0.55, 0.58]],
  ]
  for (const [where, way] of places) it(`${where}, the camera is over the ground, whichever way you look`, () => {
    const u = unit(way)
    const ground = skin(u)
    // From touching the ground to a little over it, as the walk stands on a slope.
    for (const over of [0.01, 0.1, 0.35, 0.8]) for (const stand of [false, true]) {
      const rig = new WalkEyeRig()
      const p: V3 = [u[0] * (ground + over), u[1] * (ground + over), u[2] * (ground + over)]
      const i = Math.abs(u[1]) > 0.57 ? 1 : Math.abs(u[0]) > 0.57 ? 0 : 2
      wellHold.stand = stand ? { axis: (['x', 'y', 'z'] as const)[i], dir: u[i] > 0 ? -1 : 1 } : null
      for (let k = 0; k < 8; k++) {
        const look: V3 = [Math.sin(k * 0.8), k % 2 ? -0.4 : 0.2, Math.cos(k * 0.8)]
        const c = camera(rig, p, u, look, 1000 + k * 400)
        // As on open flat ground: the eye's own height along your up, less nothing.
        expect(dot(c.at, u) - (ground + over)).toBeGreaterThan(EYE - EYE_ROOM)
        expect(dot(c.at, u) - (ground + over)).toBeLessThan(EYE + EYE_ROOM)
        expect(dot(c.up, u)).toBeGreaterThan(1 - 1e-9)
      }
    }
  })

  // In the air a step can draw the feet a little inside a slanted face, for a frame (walkRoundBallEye.test.ts). As deep
  // as they can be drawn there, the middle of the walker's gibson is still outside, and the eye is found from it.
  for (const [where, way] of places) it(`${where}, feet drawn inside the ground in the air keep the camera over it`, () => {
    const u = unit(way)
    for (const deep of [0.02, 0.05, 0.1, 0.2, 0.3]) {
      const high = skin(u) - deep
      const c = camera(new WalkEyeRig(), [u[0] * high, u[1] * high, u[2] * high], u, [0, 0, -1], 1000)
      expect(dot(c.at, u) - skin(u)).toBeGreaterThan(EYE - 0.2)
    }
  })

  it('a low ceiling over a slanted up keeps the camera under it, standing or in the air', async () => {
    // A second ball the other way over the walker, the gap between them lower than the eye.
    const gaps: Array<{ to: V3; u: V3; ground: number; gap: number }> = []
    for (let x = 40; x < 56; x++) for (let y = 40; y < 56; y++) for (let z = 40; z < 56; z++) {
      const to: V3 = [-x, -y, z]
      const l = Math.hypot(...to)
      if (l < 2 * R - 0.2 || l > 2 * R + 1) continue
      const u = unit(to)
      const ground = skin(u)
      const gap = l - ground - skin([-u[0], -u[1], -u[2]])
      if (gap < 0.4 || gap > 0.7) continue
      const c = gibsonOf([u[0] * (ground + 0.1), u[1] * (ground + 0.1), u[2] * (ground + 0.1)])
      const over: V3 = [c[0] - to[0], c[1] - to[1], c[2] - to[2]]
      if (Math.hypot(...over) > skin(unit(over)) + 0.02) gaps.push({ to, u, ground, gap })
    }
    expect(gaps.length).toBeGreaterThan(0)
    const { to, u, ground, gap } = gaps[0]
    const at2: Position = { x: MID.x + BigInt(to[0]), y: MID.y + BigInt(to[1]), z: MID.z + BigInt(to[2]) }
    const items = [MID, at2].map((at, i) => ({ key: `ball${i}`, type: 'shard', at, plane: PLANE, height: 84, mine: false, shard: ball })) as unknown as WorldItem[]
    useShards.setState({ worldItems: () => items })
    clearWalls()
    const over = (h: number): V3 => [u[0] * (ground + h), u[1] * (ground + h), u[2] * (ground + h)]
    camera(new WalkEyeRig(), over(0.1), u, [0, 0, -1], 0)
    await wallsBuilt()
    for (const stand of [null, { axis: 'y', dir: 1 }] as Array<AxisDirection | null>) {
      wellHold.stand = stand
      // The last two with the ceiling nearer over the feet than the lift (EYE_CREASE), and just touching it.
      for (const h of [0.1, gap / 2, gap - 0.04, gap - 0.005]) {
        const c = camera(new WalkEyeRig(), over(h), u, [0, 0, -1], 1000)
        expect(dot(c.at, u), `${h.toFixed(3)} of ${gap.toFixed(3)}`).toBeLessThan(ground + gap)
        expect(dot(c.at, u)).toBeGreaterThan(ground)
      }
    }
  })
})

/** The turn let go, for the next test. */
function wellTurnHome(): void {
  rollCamera(new PerspectiveCamera(), new Vector3(), WALL_AXES, new Quaternion(), null)
}
