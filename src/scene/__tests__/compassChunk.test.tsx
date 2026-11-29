/**
 * compassChunk.test.tsx: TERRAIN's compass is the chunk you are in, a mint
 * cube with your cell in it as a red dot (arkinox, 2026-11-29: "could the 3D
 * compass in terrain mode have a green cube in the center ... inside the cube
 * you see a small red dot indicating where you are in relation to the cube's
 * volume"), large, with no arrows and each axis letter on its + face (then:
 * "make the box much bigger, ditch the arrows, put the letters directly on
 * their respective faces").
 */

import inspector from 'node:inspector'
import { afterEach, describe, expect, it } from 'vitest'
import { Group, MeshBasicMaterial, Quaternion, Vector3, type Mesh, type Object3D } from 'three'
import { CHUNK_LAYOUT, CompassScene, dotAt, faceSeen, localDir, nowhere, placeTerrainSun, seeHere, type FaceLetter, type SunParts } from '../Compass3D'
import { canonicalQuaternion, renderDirection, topDownQuaternion, viewAxes, type Position } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'

const { half, dotRadius, dotSpan } = CHUNK_LAYOUT

/** The compass's directions for a view: each cyberspace axis in the scene's local frame. */
function dirsFor(view: Quaternion): Record<'x' | 'y' | 'z', Vector3> {
  const axes = viewAxes(view)
  return { x: localDir(axes, 'x'), y: localDir(axes, 'y'), z: localDir(axes, 'z') }
}

const CANON = dirsFor(canonicalQuaternion())
const at = (cell: number[], dirs = CANON): Vector3 => dotAt(cell, dirs, new Vector3())
const close = (v: Vector3, x: number, y: number, z: number): void => {
  expect(v.x).toBeCloseTo(x, 9); expect(v.y).toBeCloseTo(y, 9); expect(v.z).toBeCloseTo(z, 9)
}

describe('the field frame', () => {
  it('is the frame the scene uses: the compass directions match renderDirection in every view', () => {
    for (const view of [canonicalQuaternion(), topDownQuaternion()]) {
      const axes = viewAxes(view)
      for (const a of ['x', 'y', 'z'] as const) expect(localDir(axes, a).toArray()).toEqual(renderDirection(axes, a).map((n) => n + 0))
    }
  })

  it('is left handed in the canonical view (§11.1): facing +Z with +Y up, +X is on the right', () => {
    close(CANON.x, 1, 0, 0) // screen right
    close(CANON.y, 0, 1, 0) // up
    close(CANON.z, 0, 0, -1) // ahead, into the screen
  })
})

describe('dotAt', () => {
  it('puts the corner cells in the cube corners, just inside the faces', () => {
    close(at([0, 0, 0]), -dotSpan, -dotSpan, dotSpan)
    close(at([31, 31, 31]), dotSpan, dotSpan, -dotSpan)
    // Every corner: the dot touches three faces from inside and never pokes out.
    for (const x of [0, 31]) for (const y of [0, 31]) for (const z of [0, 31]) {
      const v = at([x, y, z])
      for (const c of [v.x, v.y, v.z]) {
        expect(Math.abs(c) + dotRadius).toBeCloseTo(half, 9)
      }
    }
  })

  it('puts the middle of the chunk at the centre, and cells either side of it as mirror images', () => {
    close(at([15.5, 15.5, 15.5]), 0, 0, 0)
    const lo = at([15, 15, 15]), hi = at([16, 16, 16])
    close(lo.clone().add(hi), 0, 0, 0)
    expect(lo.length()).toBeLessThan(dotSpan / 15)
  })

  it('carries each offset along its own axis with the right sign', () => {
    // Out toward +X: to the right in the canonical view.
    close(at([31, 15.5, 15.5]), dotSpan, 0, 0)
    // Toward +Y: up.
    close(at([15.5, 31, 15.5]), 0, dotSpan, 0)
    // Toward +Z: ahead, into the screen, the way the Z arrow and the sun point.
    close(at([15.5, 15.5, 31]), 0, 0, -dotSpan)
    close(at([15.5, 15.5, 0]), 0, 0, dotSpan)
  })

  it('follows the view: in the top-down map +Z runs up the screen, so does the dot', () => {
    const top = dirsFor(topDownQuaternion())
    const v = at([15.5, 15.5, 31], top)
    expect(v.clone().normalize().dot(top.z)).toBeCloseTo(1, 9)
    expect(top.z.y).toBeCloseTo(1)
  })

  it('moves monotonically, one step a cell, along each axis', () => {
    let last = -Infinity
    for (let c = 0; c < 32; c++) {
      const x = at([c, 0, 0]).x
      expect(x).toBeGreaterThan(last)
      last = x
    }
  })

  it('writes into the vector it is given', () => {
    const out = new Vector3(9, 9, 9)
    expect(dotAt([0, 0, 0], CANON, out)).toBe(out)
  })
})

describe('seeHere', () => {
  const p = (x: bigint, y: bigint, z: bigint): Position => ({ x, y, z })

  it('reads the cell as the low five bits of each axis, at any size of coordinate', () => {
    const h = nowhere()
    expect(seeHere(h, p(31n, 32n, 33n))).toBe(true)
    expect(h.cell).toEqual([31, 0, 1])
    expect(seeHere(h, p((1n << 84n) + 37n, (1n << 85n) - 1n, 64n))).toBe(true)
    expect(h.cell).toEqual([5, 31, 0])
  })

  it('says a change only when the cell changes', () => {
    const h = nowhere()
    const a = p(100n, 200n, 300n)
    expect(seeHere(h, a)).toBe(true)
    expect(seeHere(h, a)).toBe(false)
    // A new position in the same cell of another chunk is no change to the dot.
    expect(seeHere(h, p(100n + 32n, 200n, 300n))).toBe(false)
    expect(seeHere(h, p(101n, 200n, 300n))).toBe(true)
  })
})

/** What `run` allocated in KB, by V8's sampling heap profiler (as frameAlloc.test.ts). */
async function allocatedKb(run: () => void): Promise<number> {
  const s = new inspector.Session()
  s.connect()
  const post = <T,>(method: string, params?: object): Promise<T> =>
    new Promise((resolve, reject) => { s.post(method, params as never, (e, r) => (e ? reject(e) : resolve(r as T))) })
  try {
    await post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
    run()
    interface Node { selfSize: number; children: Node[] }
    const { profile } = await post<{ profile: { head: Node } }>('HeapProfiler.stopSampling')
    const sum = (n: Node): number => n.selfSize + n.children.reduce((t, c) => t + sum(c), 0)
    return sum(profile.head) / 1024
  } finally {
    s.disconnect()
  }
}

describe('the update path', () => {
  it('allocates nothing: a store change that leaves you put, and the dot placed on each drawn frame', async () => {
    const h = nowhere()
    const you = { x: 1234n, y: 5678n, z: 91011n }
    seeHere(h, you)
    const out = new Vector3()
    const rounds = (): void => { for (let i = 0; i < 100_000; i++) { seeHere(h, you); dotAt(h.cell, CANON, out) } }
    await allocatedKb(rounds)
    await allocatedKb(rounds)
    const kb = await allocatedKb(rounds)
    // 100,000 rounds: even 8 bytes each would be 780 KB.
    expect(kb).toBeLessThan(16)
  })

  it('allocates nothing on a drawn frame: the letters turned to the eye, and the sun placed, grown and dimmed', async () => {
    const stub = (): FaceLetter => ({ axis: 'x', group: new Group(), ink: { opacity: 1 }, shade: { opacity: 1 }, outward: new Quaternion(), inward: new Quaternion(0, 1, 0, 0) }) as unknown as FaceLetter
    const letters = [stub(), stub(), stub()]
    const eye = new Vector3(3, 2, 4)
    const pose = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.3)
    const parts: SunParts = { group: new Group(), disc: new MeshBasicMaterial({ transparent: true }), ring: new MeshBasicMaterial({ transparent: true }) }
    const rounds = (): void => {
      for (let i = 0; i < 100_000; i++) {
        faceSeen(letters[0], CANON.x, eye); faceSeen(letters[1], CANON.y, eye); faceSeen(letters[2], CANON.z, eye)
        placeTerrainSun(parts, CANON.z, pose, 1)
      }
    }
    // Warmed up first, so what is measured is running code (optimised, its helpers inlined) and not its compile.
    for (let k = 0; k < 6; k++) await allocatedKb(rounds)
    const kb = await allocatedKb(rounds)
    // 100,000 rounds: even 8 bytes each would be 780 KB.
    expect(kb).toBeLessThan(16)
  })
})

describe('CompassScene', () => {
  let root: R3fRoot | null = null
  afterEach(async () => { await root?.unmount(); root = null })

  const find = (name: string): Object3D[] => {
    const all: Object3D[] = []
    root!.state().scene.traverse((o) => { if (o.name === name) all.push(o) })
    return all
  }

  async function show(chunk: boolean, sun = true): Promise<void> {
    root = await r3fRoot({ width: 84, height: 84 })
    await root.render(<CompassScene onLabelsUpdate={() => {}} onSun={() => {}} pose={new Quaternion()} given={CANON} sun={sun} chunk={chunk} />)
    await root.frame()
  }

  it('shows the cube and the red dot only in TERRAIN, and the white centre dot otherwise', async () => {
    await show(false)
    expect(find('compass-chunk')).toHaveLength(0)
    expect(find('compass-here')).toHaveLength(0)
    expect(find('compass-centre')).toHaveLength(1)
    await root!.unmount()
    await show(true)
    expect(find('compass-chunk')).toHaveLength(1)
    expect(find('compass-chunk-edges')).toHaveLength(1)
    expect(find('compass-here')).toHaveLength(1)
    expect(find('compass-centre')).toHaveLength(0)
  })

  it('drops the arrows and the floating labels\' places in TERRAIN, and keeps them in every other mode', async () => {
    await show(false)
    expect(find('compass-shaft')).toHaveLength(3)
    expect(find('compass-head')).toHaveLength(3)
    for (const a of ['x', 'y', 'z']) expect(find(`compass-letter-${a}`)).toHaveLength(0)
    await root!.unmount()
    let labels = 0
    root = await r3fRoot({ width: 128, height: 128 })
    await root.render(<CompassScene onLabelsUpdate={() => { labels++ }} onSun={() => {}} pose={new Quaternion()} given={CANON} sun chunk />)
    await root.frame()
    await root.frame()
    expect(find('compass-shaft')).toHaveLength(0)
    expect(find('compass-head')).toHaveLength(0)
    expect(labels).toBe(0)
    for (const a of ['x', 'y', 'z']) expect(find(`compass-letter-${a}`)).toHaveLength(1)
  })

  it('puts each letter on its own + face in the field frame (§11.1, left handed): X on the right, Y on top, Z ahead', async () => {
    await show(true)
    const centre = (a: string): Vector3 => find(`compass-letter-${a}`)[0].getWorldPosition(new Vector3())
    const lift = half * CHUNK_LAYOUT.letterLift
    // Facing +Z with +Y up: +X is to the right, +Y up, +Z ahead (into the screen, -z in three's frame).
    close(centre('x'), lift, 0, 0)
    close(centre('y'), 0, lift, 0)
    close(centre('z'), 0, 0, -lift)
  })

  /** A letter's own axes in the compass's frame, seen by a camera turned `yaw` about +Y and tipped `pitch` about +X. */
  async function letterAxes(a: string, yawRad: number, pitchRad = 0): Promise<{ right: Vector3; up: Vector3; normal: Vector3 }> {
    root = await r3fRoot({ width: 128, height: 128 })
    const pose = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yawRad).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitchRad))
    await root.render(<CompassScene onLabelsUpdate={() => {}} onSun={() => {}} pose={pose} given={CANON} sun chunk />)
    await root.frame()
    const q = find(`compass-letter-${a}`)[0].getWorldQuaternion(new Quaternion())
    const out = { right: new Vector3(1, 0, 0).applyQuaternion(q), up: new Vector3(0, 1, 0).applyQuaternion(q), normal: new Vector3(0, 0, 1).applyQuaternion(q) }
    await root.unmount()
    root = null
    return out
  }

  it('lays each letter flat on its face, upright, reading from outside: X and Z with +Y up, Y with +Z up', async () => {
    // Each seen from outside its face (the camera past it): its normal the face's outward normal, its right the screen's right.
    const x = await letterAxes('x', Math.PI / 2) // the camera out past +X
    close(x.normal, 1, 0, 0); close(x.up, 0, 1, 0); close(x.right, 0, 0, -1)
    const z = await letterAxes('z', Math.PI) // the camera out past +Z (three's -z)
    close(z.normal, 0, 0, -1); close(z.up, 0, 1, 0); close(z.right, -1, 0, 0)
    const y = await letterAxes('y', 0, -Math.PI / 2) // the camera over the top, looking down
    close(y.normal, 0, 1, 0); close(y.up, 0, 0, -1); close(y.right, 1, 0, 0)
  })

  it('turns a letter seen from inside, through the cube, half round about its up, so it still reads left to right', async () => {
    // The canonical camera, in front of the cube facing +Z, sees the +Z face from inside: Z faces the camera, its right still the screen's right.
    const z = await letterAxes('z', 0)
    close(z.normal, 0, 0, 1); close(z.up, 0, 1, 0); close(z.right, 1, 0, 0)
    // Never mirrored: a mirroring scale would cull its strokes.
    await show(true)
    for (const a of ['x', 'y', 'z']) expect(find(`compass-letter-${a}`)[0].scale.toArray()).toEqual([1, 1, 1])
  })

  it('follows the view: in the top-down map the Z letter lies on the face toward the top of the screen', async () => {
    root = await r3fRoot({ width: 128, height: 128 })
    const top = dirsFor(topDownQuaternion())
    await root.render(<CompassScene onLabelsUpdate={() => {}} onSun={() => {}} pose={new Quaternion()} given={top} sun chunk />)
    await root.frame()
    const z = find('compass-letter-z')[0].getWorldPosition(new Vector3())
    expect(z.clone().normalize().dot(top.z)).toBeCloseTo(1, 9)
    expect(z.y).toBeGreaterThan(0)
  })

  it('sees a face from outside only past its plane, and dims the letter on the far side', () => {
    const inward = new Quaternion(0, 1, 0, 0)
    const l = { axis: 'x', group: new Group(), ink: { opacity: 1 }, shade: { opacity: 1 }, outward: new Quaternion(), inward } as unknown as FaceLetter
    expect(faceSeen(l, CANON.x, new Vector3(5, 0, 0))).toBe(true)
    expect(l.group.quaternion.equals(l.outward)).toBe(true)
    expect(l.ink.opacity).toBe(1)
    expect(faceSeen(l, CANON.x, new Vector3(half - 0.01, 0, 5))).toBe(false)
    expect(l.group.quaternion.equals(inward)).toBe(true)
    expect(l.ink.opacity).toBeLessThan(1)
    expect(l.ink.opacity).toBeGreaterThan(0.2)
  })

  it('draws a frame when TERRAIN comes on or goes off, though the view holds still', async () => {
    useCyberspace.setState({ walking: false, position: { x: 5n, y: 6n, z: 7n } })
    root = await r3fRoot({ width: 84, height: 84 })
    const pose = new Quaternion()
    const scene = (chunk: boolean): JSX.Element => <CompassScene onLabelsUpdate={() => {}} onSun={() => {}} pose={pose} given={CANON} sun chunk={chunk} />
    await root.render(scene(false))
    // Count the compass's own draws (the test renderer it is handed, which draws nothing).
    const gl = root.state().gl as unknown as { render: (...a: unknown[]) => void }
    const real = gl.render
    let draws = 0
    gl.render = (...a) => { draws++; real(...a) }
    const settle = async (): Promise<number> => { const before = draws; for (let i = 0; i < 3; i++) await root!.frame(); return draws - before }
    expect(await settle()).toBeGreaterThan(0)
    expect(await settle()).toBe(0)
    await root.render(scene(true))
    expect(await settle()).toBe(1)
    const dot = find('compass-here')[0] as Mesh
    expect(dot.visible).toBe(true)
    close(dot.position, ...at([5, 6, 7]).toArray())
    await root.render(scene(false))
    expect(await settle()).toBe(1)
    expect(find('compass-centre')).toHaveLength(1)
  })

  it('places the red dot at your cell, and moves it when you step to another', async () => {
    useCyberspace.setState({ walking: false, position: { x: 64n + 31n, y: 0n, z: 32n + 16n } })
    await show(true)
    const dot = find('compass-here')[0] as Mesh
    expect(dot.visible).toBe(true)
    close(dot.position, ...at([31, 0, 16]).toArray())
    // Walking: the dot follows the walk's gibson.
    useCyberspace.setState({ walking: true, cursor: { x: 0n, y: 31n, z: 0n } })
    await root!.frame()
    close(dot.position, ...at([0, 31, 0]).toArray())
    useCyberspace.setState({ walking: false })
  })
})
