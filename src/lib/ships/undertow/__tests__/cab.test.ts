import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Vector3, type Mesh, type Object3D } from 'three'
import type { UndertowBody } from '../body'
import { UNDERTOW_EYE, UNDERTOW_FRONT } from '../look'
import { ridePitch, saddleDrop, tanHalfFor } from '../../ground/ride'
import { FOV } from '../../../../scene/camera'
import { UNDERTOW_TUNE } from '../tune'

/** A canvas that takes any drawing and draws nothing: the model's pictures are not what is checked here. */
const pen: unknown = new Proxy(function () { /* nothing */ }, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : pen), set: () => true, apply: () => pen })
const had = (globalThis as { document?: unknown }).document
let build: (o?: { lite?: boolean; seat?: boolean }) => UndertowBody

beforeAll(async () => {
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => pen, style: {} }) }
  build = (await import('../body')).buildUndertowBody
})
afterAll(() => { (globalThis as { document?: unknown }).document = had })

const meshes = (o: Object3D): Mesh[] => { const out: Mesh[] = []; o.traverse((c) => { if ((c as Mesh).isMesh) out.push(c as Mesh) }); return out }
const tris = (list: Mesh[]): number => list.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3, 0)
/** The seat's eye in the craft's space (the group's). */
const EYE = new Vector3(UNDERTOW_EYE[0], UNDERTOW_EYE[1] - UNDERTOW_TUNE.seat.down, UNDERTOW_EYE[2] + UNDERTOW_TUNE.seat.back)

describe('UNDERTOW from the seat: the cab from within', () => {
  it('is only in the seat: the outside craft and the light craft have none of it', () => {
    for (const o of [{}, { lite: true }]) {
      const b = build(o)
      expect(b.cab).toBeNull()
      expect(meshes(b.group).map((m) => m.name).filter((n) => n.startsWith('cab'))).toHaveLength(0)
      b.dispose()
    }
  })

  it('is a part of its own, a few draws and well under a thousand triangles, its glass one see-through draw', () => {
    const b = build({ seat: true })
    expect(b.cab).not.toBeNull()
    const own = meshes(b.cab!)
    expect(own.length).toBeLessThanOrEqual(5)
    expect(tris(own)).toBeLessThan(800)
    const glass = own.filter((m) => m.name === 'cabGlass')
    expect(glass).toHaveLength(1)
    expect((glass[0].material as { transparent: boolean }).transparent).toBe(true)
    expect((glass[0].material as { depthWrite: boolean }).depthWrite).toBe(false)
    expect((glass[0].material as unknown as { uniforms: Record<string, unknown> }).uniforms.fade).toBeDefined()
    b.dispose()
  })

  it('leaves the road clear: nothing of the cab stands in the middle of the view ahead', () => {
    const b = build({ seat: true })
    b.group.updateMatrixWorld(true)
    const p = new Vector3()
    let worst = ''
    for (const m of meshes(b.cab!)) {
      const at = m.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld).sub(EYE)
        if (p.z > -0.02) continue
        // the view ahead, as tangents from the eye: across, and up from the level line
        const x = Math.abs(p.x / -p.z), y = p.y / -p.z
        if (x < 0.45 && y > -0.45 && y < 0.5) worst = `${m.name} at ${x.toFixed(2)}, ${y.toFixed(2)}`
      }
    }
    expect(worst).toBe('')
    b.dispose()
  })

  it('looking forward, on a phone, a narrow phone and a desk, the upper half of the view holds no glass and only thin frame lines out of its middle', () => {
    const b = build({ seat: true })
    const glassZ = (m: Mesh): number => ((m.material as unknown as { uniforms: Record<string, { value: number }> }).uniforms.ahead.value) + 0.1
    const front = { ...UNDERTOW_FRONT, ahead: UNDERTOW_FRONT.ahead + UNDERTOW_TUNE.seat.back, under: UNDERTOW_FRONT.under - UNDERTOW_TUNE.seat.down }
    const view = { horizon: UNDERTOW_TUNE.seat.horizon, crown: UNDERTOW_TUNE.seat.crown }
    const a = new Vector3(), c = new Vector3(), d = new Vector3(), p = new Vector3(), q = new Vector3()
    for (const [w, h] of [[412, 915], [390, 844], [1440, 900]]) {
      const aspect = w / h, tanV = tanHalfFor(FOV, aspect), tanH = tanV * aspect
      const drop = saddleDrop(tanV, view, front)
      b.fitCab(tanV, drop)
      b.lookCab(0)
      b.group.updateMatrixWorld(true)
      const eye = EYE.clone().setY(EYE.y + drop)
      // on a course the look is level with the craft; off one it is tipped down to put the horizon a third down the screen
      for (const tip of [0, ridePitch(tanV, view.horizon)]) {
        const cells = new Set<number>(), G = 48
        let glass = '', middle = ''
        for (const m of meshes(b.cab!)) {
          const at = m.geometry.getAttribute('position'), isGlass = m.name === 'cabGlass', N = 14
          for (let i = 0; i < at.count; i += 3) {
            a.fromBufferAttribute(at, i); c.fromBufferAttribute(at, i + 1); d.fromBufferAttribute(at, i + 2)
            for (let u = 0; u <= N; u++) for (let v = 0; v <= N - u; v++) {
              p.copy(a).multiplyScalar(1 - (u + v) / N).addScaledVector(c, u / N).addScaledVector(d, v / N)
              q.copy(p).applyMatrix4(m.matrixWorld).sub(eye)
              // into the camera's space: tipped down by `tip`
              const y = q.y * Math.cos(tip) - q.z * Math.sin(tip), z = q.y * Math.sin(tip) + q.z * Math.cos(tip)
              if (z > -0.01) continue
              const sx = q.x / -z / tanH, sy = y / -z / tanV
              if (Math.abs(sx) > 1 || sy < 0 || sy > 1) continue
              if (isGlass) { if (p.z >= glassZ(m)) glass = `${w}x${h} glass at ${sx.toFixed(2)}, ${sy.toFixed(2)}` }
              else {
                cells.add(Math.min(G - 1, Math.floor(((sx + 1) / 2) * G)) * G + Math.min(G - 1, Math.floor(sy * G)))
                if (Math.abs(sx) < 0.55 && sy < 0.6) middle = `${w}x${h} ${m.name} at ${sx.toFixed(2)}, ${sy.toFixed(2)}`
              }
            }
          }
        }
        expect(glass).toBe('')
        expect(middle).toBe('')
        // thin lines: the frame covers next to none of the upper half
        expect(cells.size / (G * G)).toBeLessThan(0.05)
      }
    }
    b.dispose()
  })

  it('brings the glass ahead of the eye in only as the head turns, and stands taller only on an upright screen', () => {
    const b = build({ seat: true })
    const glass = meshes(b.cab!).find((m) => m.name === 'cabGlass')!
    const look = (glass.material as unknown as { uniforms: Record<string, { value: number }> }).uniforms.look
    b.lookCab(0); expect(look.value).toBe(0)
    b.lookCab(0.4); expect(look.value).toBeCloseTo(0.4)
    b.lookCab(NaN); expect(look.value).toBe(0)
    b.lookCab(7); expect(look.value).toBe(1)
    b.fitCab(tanHalfFor(FOV, 1440 / 900), 0)
    expect(b.cab!.scale.y).toBe(1)
    expect(b.cab!.position.y).toBeCloseTo(0)
    b.fitCab(tanHalfFor(FOV, 412 / 915), 0.3)
    expect(b.cab!.scale.y).toBeGreaterThan(2)
    expect(b.cab!.scale.y).toBeLessThanOrEqual(3.2)
    b.fitCab(NaN, NaN)
    expect(b.cab!.scale.y).toBe(1)
    expect(Number.isFinite(b.cab!.position.y)).toBe(true)
    b.dispose()
  })

  it('stands round the eye: the ridge over it, a shoulder each side, the headrest behind and under it', () => {
    const b = build({ seat: true })
    b.group.updateMatrixWorld(true)
    const p = new Vector3()
    let over = false, left = false, right = false, behind = false
    for (const m of meshes(b.cab!)) {
      const at = m.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld).sub(EYE)
        if (Math.abs(p.x) < 0.05 && p.y > 0.2 && p.y < 0.6 && Math.abs(p.z) < 1) over = true
        if (p.x < -0.4 && p.x > -0.7 && Math.abs(p.y) < 0.2) left = true
        if (p.x > 0.4 && p.x < 0.7 && Math.abs(p.y) < 0.2) right = true
        if (p.z > 0.25 && p.z < 0.6 && p.y < -0.1 && p.y > -0.5 && Math.abs(p.x) < 0.3) behind = true
      }
    }
    expect({ over, left, right, behind }).toEqual({ over: true, left: true, right: true, behind: true })
    b.dispose()
  })

  it('lights its lamps with the airbrakes and its line with ACCEL, and never writes a NaN', () => {
    const b = build({ seat: true })
    const lamps = meshes(b.cab!).filter((m) => m.name === 'cabLamp').map((m) => (m.material as unknown as { color: { r: number } }).color)
    const line = (meshes(b.cab!).find((m) => m.name === 'cabLine')!.material as unknown as { color: { g: number } }).color
    const at = { brakeL: 0, brakeR: 0, squeeze: 0, accel: 0, speed: 100, top: 256, lip: 0, lipSide: 0, clock: 1 }
    b.live(at)
    const dark = [lamps[0].r, lamps[1].r], dim = line.g
    b.live({ ...at, brakeL: 1, accel: 1, clock: 1.02 })
    const lit = [lamps[0].r, lamps[1].r]
    expect(lit.filter((v, k) => v > dark[k] * 5)).toHaveLength(1)
    expect(line.g).toBeGreaterThan(dim * 1.5)
    b.live({ ...at, brakeL: NaN, brakeR: NaN, accel: NaN, clock: 1.04 })
    expect([lamps[0].r, lamps[1].r, line.g].every((v) => Number.isFinite(v))).toBe(true)
    b.dispose()
  })
})
