/**
 * compassChunk.test.tsx: TERRAIN's compass has the chunk you are in at its
 * centre, a mint cube with the arrows starting on its faces, and your cell in
 * that chunk as a red dot (arkinox, 2026-11-29: "could the 3D compass in
 * terrain mode have a green cube in the center and the axis arrows attached
 * to the cube's appropriate faces; inside the cube you see a small red dot
 * indicating where you are in relation to the cube's volume").
 */

import inspector from 'node:inspector'
import { afterEach, describe, expect, it } from 'vitest'
import { Quaternion, Vector3, type Mesh, type Object3D, type CylinderGeometry } from 'three'
import { CHUNK_LAYOUT, CompassScene, dotAt, localDir, nowhere, overChunk, seeHere } from '../Compass3D'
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
    expect(lo.length()).toBeLessThan(0.02)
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

describe('overChunk', () => {
  it('fades a label seen end on over the cube, and only there', () => {
    // An 84px compass: its centre is over the cube, its edges and the usual label spots are not.
    expect(overChunk(42, 42, 84, 84)).toBe(true)
    expect(overChunk(42 + 8, 42, 84, 84)).toBe(true)
    expect(overChunk(42 + 25, 42, 84, 84)).toBe(false)
    expect(overChunk(42, 4, 84, 84)).toBe(false)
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
    // Warmed up first, so what is measured is running code and not its compile.
    await allocatedKb(rounds)
    await allocatedKb(rounds)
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

  for (const sun of [true, false]) {
    it(`starts each arrow on its face in TERRAIN and ends it where it always did (sun ${sun ? 'on' : 'off'})`, async () => {
      const spans = async (chunk: boolean): Promise<Array<[number, number, number]>> => {
        await show(chunk, sun)
        const shafts = find('compass-shaft') as Mesh[]
        const heads = find('compass-head') as Mesh[]
        expect(shafts).toHaveLength(3)
        const out = shafts.map((m, i): [number, number, number] => {
          const len = (m.geometry as CylinderGeometry).parameters.height
          return [m.position.y - len / 2, m.position.y + len / 2, heads[i].position.y]
        })
        await root!.unmount()
        root = null
        return out
      }
      const plain = await spans(false)
      const terrain = await spans(true)
      for (let i = 0; i < 3; i++) {
        expect(plain[i][0]).toBeCloseTo(0, 9)
        expect(terrain[i][0]).toBeCloseTo(half, 9) // on the face
        expect(terrain[i][1]).toBeCloseTo(plain[i][1], 9) // the same end
        expect(terrain[i][2]).toBeCloseTo(plain[i][2], 9) // the head where it was
      }
    })
  }

  it('puts the arrows on the faces their axes leave by: +X right, +Y top, +Z ahead', async () => {
    await show(true)
    const world = new Vector3()
    const tips = (find('compass-shaft') as Mesh[]).map((m) => {
      const len = (m.geometry as CylinderGeometry).parameters.height
      // The shaft's near end, on the face: in the arrow's own frame, `half` up its length.
      return m.parent!.localToWorld(world.set(0, m.position.y - len / 2, 0)).clone()
    })
    // X, Y, Z in the order drawn.
    close(tips[0], half, 0, 0)
    close(tips[1], 0, half, 0)
    close(tips[2], 0, 0, -half)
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
