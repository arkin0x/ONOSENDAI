/**
 * spriteNotice.test.ts - a sprite is seen when a light of it was on the screen, bright enough and with nothing in
 * front, for a moment (scene/sprites/spriteNotice.ts): never for having been near.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4, PerspectiveCamera } from 'three'
import { CHECK_S, NOTICE_S, SpriteNotice, type NoticeFrame } from '../spriteNotice'
import { GLOW_LIGHT, KIND_GLOW, KIND_LIGHT } from '../spriteLights'

const cam = new PerspectiveCamera(60, 390 / 844, 0.1, 5000)
cam.updateMatrixWorld()
const toClip = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements

interface Light { id?: string; at: [number, number, number]; light?: number; radius?: number; kind?: number }
const frame = (lights: Light[], over: Partial<NoticeFrame> = {}): NoticeFrame => ({
  count: lights.length,
  head: lights.flatMap((l) => l.at),
  tail: lights.flatMap((l) => [...l.at, l.light ?? 1]),
  look: lights.flatMap((l) => [1, 1, 1, l.radius ?? 0.5]),
  seed: lights.flatMap((l) => [1, l.kind ?? KIND_LIGHT]),
  idOf: (k) => lights[k].id ?? 'a',
  matrix: new Matrix4().elements,
  toClip, eye: [0, 0, 0],
  pxPerUnit: 844 * 0.5 * cam.projectionMatrix.elements[5],
  fogNear: 80, fogFar: 300,
  ...over,
})
const all = (): boolean => true
const clear = (): boolean => false
/** Seen within `s` seconds of the same frame. */
const seenIn = (f: NoticeFrame, s = 2, hidden: Parameters<SpriteNotice['step']>[3] = clear, unseen: (id: string) => boolean = all): string[] => {
  const n = new SpriteNotice()
  const out: string[] = []
  for (let t = 0; t <= s; t += CHECK_S) out.push(...n.step(t, f, unseen, hidden))
  return [...new Set(out)]
}

describe('what is seen', () => {
  it('a light on the screen for a moment, and not at the first look', () => {
    const f = frame([{ at: [0, 0, -30] }])
    expect(seenIn(f)).toEqual(['a'])
    expect(seenIn(f, NOTICE_S - CHECK_S)).toEqual([])
  })

  it('not one behind the eye, or past the edge of the screen', () => {
    expect(seenIn(frame([{ at: [0, 0, 30] }]))).toEqual([])
    expect(seenIn(frame([{ at: [12, 0, -30] }]))).toEqual([])
    expect(seenIn(frame([{ at: [6, 0, -30] }]))).toEqual(['a'])
  })

  it('not one still faded, lost in the fog, or too small', () => {
    expect(seenIn(frame([{ at: [0, 0, -30], light: 0.2 }]))).toEqual([])
    expect(seenIn(frame([{ at: [0, 0, -30], light: 0.2 * GLOW_LIGHT, kind: KIND_GLOW }]))).toEqual([])
    expect(seenIn(frame([{ at: [0, 0, -260], radius: 5 }]))).toEqual([])
    expect(seenIn(frame([{ at: [0, 0, -100], radius: 0.2 }]))).toEqual([])
    expect(seenIn(frame([{ at: [0, 0, -150], radius: 2 }]))).toEqual(['a'])
  })

  it('not one hidden, but one with a light that is not', () => {
    const f = frame([{ at: [0, 0, -30] }, { at: [2, 0, -30] }])
    expect(seenIn(f, 2, all)).toEqual([])
    expect(seenIn(f, 2, (x) => x < 1)).toEqual(['a'])
  })

  it('hidden is asked with the place on the screen from its top left', () => {
    const got: number[][] = []
    seenIn(frame([{ at: [3, 8, -30] }]), 0, (_x, _y, _z, u, v) => { got.push([u, v]); return false })
    expect(got[0][0]).toBeGreaterThan(0.5)
    expect(got[0][1]).toBeLessThan(0.5)
  })

  it('a break begins again, and so does a page that slept', () => {
    const on = frame([{ at: [0, 0, -30] }]), off = frame([])
    const n = new SpriteNotice()
    const out = [n.step(0, on, all, clear), n.step(0.4, on, all, clear), n.step(0.6, off, all, clear), n.step(0.8, on, all, clear), n.step(1.2, on, all, clear), n.step(30, on, all, clear)]
    expect(out.flat()).toEqual([])
  })

  it('one already seen is not told again, and nothing is asked about it', () => {
    let asks = 0
    expect(seenIn(frame([{ at: [0, 0, -30] }]), 2, () => { asks++; return false }, () => false)).toEqual([])
    expect(asks).toBe(0)
  })

  it('told once while whoever was told does not keep it, not at every look', () => {
    const n = new SpriteNotice()
    const f = frame([{ at: [0, 0, -30] }])
    let told = 0
    for (let t = 0; t < 30; t += CHECK_S) told += n.step(t, f, all, clear).length
    expect(told).toBe(1)
  })
})
