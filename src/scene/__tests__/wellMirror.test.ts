/**
 * wellMirror.test.ts - the gravity well's live reflection (scene/wellMirror.ts; owner, 2026-12-18: "reflecting your
 * avatar would be super fun, maybe make it low res like the portals"): only the nearest well on screen, big enough to
 * see, reflects; what is all round it is drawn a face at a time into one small cube, you in it whole; and with no such well
 * nothing is drawn.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { CubeCamera, Object3D, PerspectiveCamera, Scene, Vector3, WebGLCoordinateSystem, type WebGLRenderer } from 'three'
import { discView } from '../pointDisc'
import { keepOutOfMirror, makeMirrorKit, mirrorFrame, mirrorWeight, registerMirrorWell, showOnlyInMirror, WELL_MIRROR, wellMirrorStats, yourFaces, type MirrorWell } from '../wellMirror'

const uniforms = () => ({ uReflOn: { value: 0 }, uRefl: { value: null }, uReflD: { value: 1 } })
const well = (x: number, y: number, z: number, rc: number): MirrorWell =>
  ({ group: null, centre: new Vector3(x, y, z), rc, shown: true, mat: { uniforms: uniforms() } } as unknown as MirrorWell)

/** A renderer that only counts what it is asked to draw. */
function fakeGl() {
  const calls = { render: 0, target: [] as unknown[] }
  const faces: number[] = []
  let rt: unknown = null
  const gl = {
    getRenderTarget: () => rt,
    setRenderTarget: (t: unknown, face?: number) => { rt = t; calls.target.push(t); if (t) faces.push(face ?? -1) },
    clear: () => {},
    render: () => { calls.render++ },
  } as unknown as WebGLRenderer
  return { gl, calls, faces, rt: () => rt }
}

const camera = (): PerspectiveCamera => {
  const c = new PerspectiveCamera(70, 1, 0.1, 1000)
  c.position.set(0, 0, 0)
  c.lookAt(0, 0, -1)
  c.updateMatrixWorld()
  return c
}

const off: Array<() => void> = []
afterEach(() => { while (off.length) off.pop()!() })

describe('how strongly a well reflects', () => {
  it('nothing when small on screen or with the camera in its core; whole when big', () => {
    expect(mirrorWeight(4, 3, 70, 900)).toBe(0)
    expect(mirrorWeight(4, 4, 70, 900)).toBe(0)
    // Whole right down to the surface: standing on the largest core your eye is at 1.027 of its radius.
    expect(mirrorWeight(4, 4.01, 70, 900)).toBe(1)
    expect(mirrorWeight(32, 32.875, 70, 900)).toBe(1)
    expect(mirrorWeight(4, 2000, 70, 900)).toBe(0)
    expect(mirrorWeight(4, 16, 70, 900)).toBe(1)
    const mid = mirrorWeight(4, 75, 70, 900)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)
  })
})

describe('one frame of the mirror', () => {
  it('draws nothing with no well near and on screen: behind the camera, or far away', () => {
    const behind = well(0, 0, 16, 4)
    const far = well(0, 0, -3000, 4)
    off.push(registerMirrorWell(behind), registerMirrorWell(far))
    const kit = makeMirrorKit(false)
    const { gl, calls } = fakeGl()
    const views = wellMirrorStats.views
    for (let i = 0; i < 12; i++) mirrorFrame(kit, gl, new Scene(), camera(), 900)
    expect(calls.render).toBe(0)
    expect(calls.target).toHaveLength(0)
    expect(wellMirrorStats.views).toBe(views)
    expect(behind.mat.uniforms.uReflOn.value).toBe(0)
    expect(far.mat.uniforms.uReflOn.value).toBe(0)
  })

  /** Frames 16 ms apart, never more than one face in `every` of them. */
  function runner(cam: PerspectiveCamera) {
    const kit = makeMirrorKit(false)
    const g = fakeGl()
    const scene = new Scene()
    let now = 1000
    const run = (n: number, each?: () => void): void => { for (let i = 0; i < n; i++) { now += 16; mirrorFrame(kit, g.gl, scene, cam, 900, now); each?.() } }
    return { kit, run, ...g }
  }
  const look = (cam: PerspectiveCamera, x: number, y: number, z: number): void => { cam.lookAt(x, y, z); cam.updateMatrixWorld() }
  const on = (w: MirrorWell): number => w.mat.uniforms.uReflOn.value as number

  it('reflects only the nearest well in view: its six faces drawn one every few frames, then faded in, never a jump', () => {
    const near = well(0, 0, -16, 4)
    const other = well(10, 0, -60, 4)
    off.push(registerMirrorWell(other), registerMirrorWell(near))
    const { kit, run, calls, faces, rt } = runner(camera())
    run(1 + 4 * WELL_MIRROR.every, () => expect(on(near)).toBe(0))
    expect(calls.render).toBe(5)
    const seen: number[] = []
    run(60, () => seen.push(on(near)))
    expect([...faces.slice(0, 6)].sort()).toEqual([0, 1, 2, 3, 4, 5])
    expect(rt()).toBe(null)
    for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i] - seen[i - 1])).toBeLessThan(0.06)
    expect(on(near)).toBe(1)
    expect(near.mat.uniforms.uRefl.value).toBe(kit.target.texture)
    expect(near.mat.uniforms.uReflD.value).toBeCloseTo(16, 9)
    expect(on(other)).toBe(0)
    faces.length = 0
    run(WELL_MIRROR.every * 10)
    // You stand at +Z of it: that face on every other turn, the other five between them.
    expect(faces).toHaveLength(10)
    expect(faces.filter((f) => f === 4)).toHaveLength(5)
    expect(new Set(faces).size).toBe(6)
  })

  it('out of view and back: the reflection it had, at once, and nothing drawn while it is away', () => {
    const w = well(0, 0, -16, 4)
    off.push(registerMirrorWell(w))
    const cam = camera()
    const { run, calls } = runner(cam)
    run(100)
    expect(on(w)).toBe(1)
    look(cam, 0, 0, 1)
    const drawn = calls.render
    run(1000)
    expect(calls.render).toBe(drawn)
    look(cam, 0, 0, -1)
    run(1)
    expect(on(w)).toBe(1)
    run(3)
    expect(calls.render - drawn).toBeLessThanOrEqual(1)
  })

  it('two alike do not trade as you turn: the one with the mirror keeps it, and the other has it once it has been away a while', () => {
    const a = well(-12, 0, -16, 4), b = well(12, 0, -16.5, 4)
    off.push(registerMirrorWell(a), registerMirrorWell(b))
    const cam = camera()
    const { kit, run } = runner(cam)
    run(100)
    expect(kit.last).toBe(a)
    // Nearer b by a little, both in view; then away from a for a second, and back: a's all along.
    cam.position.x = 0.5
    look(cam, 0.5, 0, -1)
    run(100, () => { expect(kit.last).toBe(a); expect(on(a)).toBe(1); expect(on(b)).toBe(0) })
    look(cam, 12, 0, -16.5)
    run(60, () => expect(kit.last).toBe(a))
    look(cam, 0.5, 0, -1)
    run(1)
    expect(on(a)).toBe(1)
    look(cam, 12, 0, -16.5)
    run(300)
    expect(kit.last).toBe(b)
    expect(on(b)).toBe(1)
  })

  it('another clearly nearer takes it: the first fades out before, the second fades in after', () => {
    const a = well(-5, 0, -16, 4), b = well(5, 0, -16, 4)
    off.push(registerMirrorWell(a), registerMirrorWell(b))
    const cam = camera()
    const { kit, run } = runner(cam)
    run(100)
    expect(kit.last).toBe(a)
    // Both in view still, b half as large again.
    cam.position.set(4, 0, -6)
    look(cam, 4, 0, -7)
    let was = [on(a), on(b)]
    run(120, () => {
      const now = [on(a), on(b)]
      for (const i of [0, 1]) expect(Math.abs(now[i] - was[i])).toBeLessThan(0.06)
      expect(Math.min(...now)).toBe(0)
      was = now
    })
    expect(was).toEqual([0, 1])
  })

  it('a smaller target on touch screens', () => {
    expect(makeMirrorKit(true).target.width).toBe(WELL_MIRROR.sizeTouch)
    expect(WELL_MIRROR.sizeTouch).toBeLessThan(WELL_MIRROR.size)
  })
})

describe('the six views', () => {
  it('together look every way from the well\'s centre, so no part of the ball is left without a reflection', () => {
    const kit = makeMirrorKit(false)
    const seen = new Vector3()
    for (let a = 0; a < 24; a++) for (let b = 1; b < 12; b++) {
      const th = (a / 24) * 2 * Math.PI, ph = (b / 12) * Math.PI
      const way = new Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th))
      const inSome = kit.cube.children.some((c) => {
        const cam = c as PerspectiveCamera
        cam.updateMatrixWorld()
        cam.getWorldDirection(seen)
        return way.dot(seen) > 0 && Math.max(...[0, 1, 2].map((i) => Math.abs(way.getComponent(i)))) <= way.dot(seen) + 1e-9
      })
      expect(inSome).toBe(true)
    }
  })

  it('each is the picture three draws for that face, with the field of view the right way: what sizes itself by it (halos, points) gets a size above nothing', () => {
    const kit = makeMirrorKit(false)
    const theirs = new CubeCamera(1, 1000, kit.target)
    theirs.coordinateSystem = WebGLCoordinateSystem
    theirs.updateCoordinateSystem()
    kit.cube.children.forEach((c, i) => {
      const mine = c as PerspectiveCamera, three = theirs.children[i] as PerspectiveCamera
      mine.near = three.near; mine.far = three.far
      mine.updateProjectionMatrix(); three.updateProjectionMatrix()
      mine.updateMatrixWorld(); three.updateMatrixWorld()
      expect(mine.projectionMatrix.elements[0]).toBeGreaterThan(0)
      expect(mine.projectionMatrix.elements[5]).toBeGreaterThan(0)
      for (const p of [[3, 5, 7], [-4, 9, 2], [6, -3, -8], [-5, -7, 9]]) {
        const a = new Vector3(...p as [number, number, number]).project(mine), b = new Vector3(...p as [number, number, number]).project(three)
        expect(a.distanceTo(b)).toBeLessThan(1e-5)
      }
    })
  })

  it('your faces: the one you are in, and any other you reach into', () => {
    expect(yourFaces(new Vector3(0, 0, 9))).toBe(1 << 4)
    expect(yourFaces(new Vector3(-9, 1, 0))).toBe(1 << 1)
    expect(yourFaces(new Vector3(5, 0, -5))).toBe((1 << 0) | (1 << 5))
  })
})

describe('you in it (owner, 2026-12-20: "why doesnt my avatar show up in the gravity well reflection?")', () => {
  it('your whole avatar is drawn in a face and nowhere else, the body drawn for the eye inside you is not, and both are put back', () => {
    const w = well(0, 0, -16, 4)
    const whole = new Object3D(), own = new Object3D(), hiddenOwn = new Object3D()
    hiddenOwn.visible = false
    off.push(registerMirrorWell(w), showOnlyInMirror(whole), keepOutOfMirror(own), keepOutOfMirror(hiddenOwn))
    expect(whole.visible).toBe(false)
    const { gl } = fakeGl()
    const inView: boolean[][] = []
    const shares: number[] = []
    ;(gl as unknown as { render: () => void }).render = () => { inView.push([whole.visible, own.visible, hiddenOwn.visible]); shares.push(discView.value) }
    mirrorFrame(makeMirrorKit(false), gl, new Scene(), camera(), 900)
    expect(inView).toEqual([[true, false, false]])
    // GL points there are as much smaller as the face is than the screen, and their own size again after.
    expect(shares).toEqual([128 / 900])
    expect(discView.value).toBe(1)
    expect([whole.visible, own.visible, hiddenOwn.visible]).toEqual([false, true, false])
  })

  it('a draw that throws puts them back too', () => {
    const w = well(0, 0, -16, 4)
    const whole = new Object3D(), own = new Object3D()
    off.push(registerMirrorWell(w), showOnlyInMirror(whole), keepOutOfMirror(own))
    const { gl } = fakeGl()
    ;(gl as unknown as { render: () => void }).render = () => { throw new Error('lost') }
    expect(() => mirrorFrame(makeMirrorKit(false), gl, new Scene(), camera(), 900)).toThrow('lost')
    expect([whole.visible, own.visible]).toEqual([false, true])
    expect(discView.value).toBe(1)
  })
})
