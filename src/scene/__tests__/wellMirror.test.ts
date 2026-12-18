/**
 * wellMirror.test.ts - the gravity well's live reflection (scene/wellMirror.ts; owner, 2026-12-18: "reflecting your
 * avatar would be super fun, maybe make it low res like the portals"): only the nearest well on screen, big enough to
 * see, reflects; its view is drawn every few frames into one small target; and with no such well nothing is drawn.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Matrix4, PerspectiveCamera, Scene, Vector3, type WebGLRenderer } from 'three'
import { makeMirrorKit, mirrorFrame, mirrorWeight, registerMirrorWell, WELL_MIRROR, wellMirrorStats, type MirrorWell } from '../wellMirror'

const uniforms = () => ({ uReflOn: { value: 0 }, uRefl: { value: null }, uReflVP: { value: new Matrix4() } })
const well = (x: number, y: number, z: number, rc: number): MirrorWell =>
  ({ group: null, centre: new Vector3(x, y, z), rc, shown: true, mat: { uniforms: uniforms() } } as unknown as MirrorWell)

/** A renderer that only counts what it is asked to draw. */
function fakeGl() {
  const calls = { render: 0, target: [] as unknown[] }
  let rt: unknown = null
  const gl = {
    getRenderTarget: () => rt,
    setRenderTarget: (t: unknown) => { rt = t; calls.target.push(t) },
    clear: () => {},
    render: () => { calls.render++ },
  } as unknown as WebGLRenderer
  return { gl, calls, rt: () => rt }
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
  it('nothing when small on screen or with the camera at its core; whole when big', () => {
    expect(mirrorWeight(4, 3, 70, 900)).toBe(0)
    expect(mirrorWeight(4, 4.1, 70, 900)).toBe(0)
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

  it('reflects only the nearest well in view, drawn at once and then every few frames, the target given back', () => {
    const near = well(0, 0, -16, 4)
    const other = well(10, 0, -60, 4)
    off.push(registerMirrorWell(other), registerMirrorWell(near))
    const kit = makeMirrorKit(false)
    const { gl, calls, rt } = fakeGl()
    const scene = new Scene()
    const cam = camera()
    mirrorFrame(kit, gl, scene, cam, 900)
    expect(calls.render).toBe(1)
    expect(rt()).toBe(null)
    expect(near.mat.uniforms.uReflOn.value).toBe(1)
    expect(near.mat.uniforms.uRefl.value).toBe(kit.target.texture)
    expect(other.mat.uniforms.uReflOn.value).toBe(0)
    for (let i = 0; i < WELL_MIRROR.every * 3; i++) mirrorFrame(kit, gl, scene, cam, 900)
    expect(calls.render).toBe(1 + 3)
    expect(kit.target.width).toBe(WELL_MIRROR.size)
  })

  it('a smaller target on touch screens', () => {
    expect(makeMirrorKit(true).target.width).toBe(WELL_MIRROR.sizeTouch)
    expect(WELL_MIRROR.sizeTouch).toBeLessThan(WELL_MIRROR.size)
  })
})
