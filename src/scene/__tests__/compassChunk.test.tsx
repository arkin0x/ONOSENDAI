/**
 * compassChunk.test.tsx: TERRAIN's compass is the chunk you are in, a mint
 * cube with your cell in it as a red dot (arkinox, 2026-11-29: "could the 3D
 * compass in terrain mode have a green cube in the center ... inside the cube
 * you see a small red dot indicating where you are in relation to the cube's
 * volume"), large, with no arrows and each axis label at its + face's
 * centre (then: "make the box much bigger, ditch the arrows, put the letters
 * directly on their respective faces"; and after the screenshots: "keep the
 * letters it had before centered in their faces. The faces should not be
 * green. Just keep the green box outline").
 */

import inspector from 'node:inspector'
import { afterEach, describe, expect, it } from 'vitest'
import { BackSide, Group, MeshBasicMaterial, Quaternion, Vector3, type Mesh, type Object3D, type SphereGeometry } from 'three'
import { CompassScene, CHUNK_LAYOUT, dotAt, labelAt, localDir, nowhere, placeTerrainSun, seeHere, type LabelPosition, type SunParts } from '../Compass3D'
import { canonicalQuaternion, renderDirection, topDownQuaternion, viewAxes, type Position } from '../../lib/space'
import { useCyberspace } from '../../store/useCyberspace'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { afterFirst } from '../../test/leastOf'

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
    const kb = await afterFirst(() => allocatedKb(rounds), 16)
    // 100,000 rounds: even 8 bytes each would be 780 KB.
    expect(kb).toBeLessThan(16)
  })

  it('allocates nothing on a drawn frame: the labels placed on their faces, and the sun placed, grown and dimmed', async () => {
    const at = new Vector3()
    const pose = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.3)
    const parts: SunParts = { group: new Group(), disc: new MeshBasicMaterial({ transparent: true }), ring: new MeshBasicMaterial({ transparent: true }) }
    const rounds = (): void => {
      for (let i = 0; i < 100_000; i++) {
        labelAt(CANON.x, true, 1, at); labelAt(CANON.y, true, 1, at); labelAt(CANON.z, true, 1, at)
        placeTerrainSun(parts, CANON.z, pose, 1)
      }
    }
    // Warmed up first, so what is measured is running code and not its compile.
    for (let k = 0; k < 6; k++) await allocatedKb(rounds)
    const kb = await afterFirst(() => allocatedKb(rounds), 16)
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

  /** The scene drawn once at 128px, the labels it hands up kept (a copy of each). */
  async function labelsFor(chunk: boolean, pose = new Quaternion(), given = CANON): Promise<LabelPosition[]> {
    let got: LabelPosition[] = []
    root = await r3fRoot({ width: 128, height: 128 })
    await root.render(<CompassScene onLabelsUpdate={(l) => { got = l.map((p) => ({ ...p, screen: { ...p.screen } })) }} onSun={() => {}} pose={pose} given={given} sun chunk={chunk} />)
    await root.frame()
    await root.frame()
    return got
  }
  /** Where a point in the compass's frame lands on a 128px panel for a pose. */
  const onPanel = (p: Vector3, pose: Quaternion): { x: number; y: number } => {
    const cam = root!.state().camera
    cam.quaternion.copy(pose); cam.position.set(0, 0, 5).applyQuaternion(pose); cam.updateMatrixWorld()
    const v = p.clone().project(cam)
    return { x: (v.x * 0.5 + 0.5) * 128, y: (-v.y * 0.5 + 0.5) * 128 }
  }

  it('drops the arrows and the green faces in TERRAIN, keeping only the box\'s outline, and keeps the arrows in every other mode', async () => {
    await show(false)
    expect(find('compass-shaft')).toHaveLength(3)
    expect(find('compass-head')).toHaveLength(3)
    await root!.unmount()
    await show(true)
    expect(find('compass-shaft')).toHaveLength(0)
    expect(find('compass-head')).toHaveLength(0)
    // The chunk is its outline and the dot, and nothing else: no fill.
    const chunk = find('compass-chunk')[0]
    expect(chunk.children.map((c) => c.name).sort()).toEqual(['compass-chunk-edges', 'compass-here'])
    let meshes = 0
    chunk.traverse((o) => { if ((o as Mesh).isMesh && !['compass-here', 'compass-here-rim', 'compass-chunk-edges'].includes(o.name)) meshes++ })
    expect(meshes).toBe(0)
  })

  it('puts the dot inside the cube: smaller, dark-rimmed, drawn after the edges and depth tested against them, which write depth', async () => {
    await show(true)
    const edges = find('compass-chunk-edges')[0] as Mesh
    const dot = find('compass-here')[0] as Mesh
    const rim = find('compass-here-rim')[0] as Mesh
    const mat = (m: Mesh) => m.material as MeshBasicMaterial
    // The edges write depth; the dot and its rim test against it, so an edge in front crosses the dot and one behind passes behind it.
    expect((edges.material as unknown as { depthWrite: boolean }).depthWrite).toBe(true)
    expect(mat(dot).depthTest).toBe(true)
    expect(mat(rim).depthTest).toBe(true)
    expect(dot.renderOrder).toBeGreaterThan(edges.renderOrder)
    expect(rim.renderOrder).toBeGreaterThan(edges.renderOrder)
    expect(rim.renderOrder).toBeLessThan(dot.renderOrder)
    // The rim: a larger dark ball round the red, seen from inside, riding with the dot.
    expect(rim.parent).toBe(dot)
    expect(mat(rim).side).toBe(BackSide)
    const r = (m: Mesh) => (m.geometry as SphereGeometry).parameters.radius
    expect(r(rim)).toBeGreaterThan(r(dot))
    expect(r(rim)).toBeLessThan(r(dot) * 1.5)
    expect(r(rim)).toBeCloseTo(CHUNK_LAYOUT.dotRadius, 9)
    // Smaller than before beside the cube: under a sixth of its half side.
    expect(r(dot)).toBeLessThan(half / 6)
  })

  it('puts each label at the centre of its own + face in the field frame (§11.1, left handed): X right, Y up, Z ahead', async () => {
    const pose = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.5).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.4))
    const got = await labelsFor(true, pose)
    expect(got.map((l) => l.axis)).toEqual(['x', 'y', 'z'])
    const centre: Record<string, Vector3> = { x: new Vector3(half, 0, 0), y: new Vector3(0, half, 0), z: new Vector3(0, 0, -half) }
    for (const l of got) {
      const want = onPanel(centre[l.axis], pose)
      expect(l.screen.x).toBeCloseTo(want.x, 6)
      expect(l.screen.y).toBeCloseTo(want.y, 6)
    }
  })

  it('reads the frame the right way round: facing +Z with +Y up, X is right of centre, Y above it, Z at the centre', async () => {
    const got = await labelsFor(true)
    const [x, y, z] = got
    expect(x.screen.x).toBeGreaterThan(64 + 10)
    expect(x.screen.y).toBeCloseTo(64, 6)
    expect(y.screen.y).toBeLessThan(64 - 10)
    expect(y.screen.x).toBeCloseTo(64, 6)
    expect(z.screen.x).toBeCloseTo(64, 6)
    expect(z.screen.y).toBeCloseTo(64, 6)
  })

  it('keeps the labels out past the arrows in every other mode', async () => {
    const got = await labelsFor(false)
    expect(got[0].screen.x).toBeGreaterThan(onPanel(new Vector3(half, 0, 0), new Quaternion()).x + 2)
  })

  it('follows the view: in the top-down map the Z label sits on the face toward the top of the screen', async () => {
    const got = await labelsFor(true, new Quaternion(), dirsFor(topDownQuaternion()))
    expect(got[2].screen.y).toBeLessThan(64 - 10)
  })

  it('places a TERRAIN label at its face\'s centre, and every other mode\'s out past its arrow', () => {
    expect(labelAt(CANON.y, true, 1, new Vector3()).toArray()).toEqual([0, half, 0])
    expect(labelAt(CANON.x, false, 1, new Vector3()).x).toBeGreaterThan(1)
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
