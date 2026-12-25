/**
 * The designed sprite bodies (ideation/sprite-designs): every design builds within its budget and has its shader, the
 * Lamp grid's frames and the Lifeship's ships are worked out exactly on the CPU, and the field draws a sprite of a
 * designed kind as its body near to and as its lights far off, with its tap point either way.
 */

import { describe, expect, it } from 'vitest'
import { AddEquation, HalfFloatType, MaxEquation, OneFactor, ShaderMaterial, UnsignedByteType, ZeroFactor, type Mesh } from 'three'
import { sha256 } from '@noble/hashes/sha2.js'
import { BODIES, bodyTone, GOLD } from '../bodies'
import { BODY_DESIGNS, bodyTemplate, KNOT_SEGS } from '../bodyDesigns'
import { newBodyMeshes } from '../bodyMeshes'
import { BODY_UNDER_ALPHA, HALO_PX, HOT_PX, BODY_FRAG, BODY_VERT_HEAD, BODY_VERT_MAIN } from '../bodyShader'
import { LAMP_CELLS, LAMP_FRAMES, LAMP_W, lampFrames, lampRung, lampSize } from '../lampFrames'
import { LIFE_H, LIFE_W, lifeShip, lifeTexture } from '../lifeShips'
import { BODY_CAP, BODY_MIN_PX, newBodyBatches, SpriteField, type FieldFrame, type FieldSprite, type FieldView } from '../spriteField'
import { KIND_TAP, MAX_INSTANCES } from '../spriteLights'
import { KINDS } from '../../../lib/sprites/kinds'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const view = (over: Partial<FieldView> = {}): FieldView => ({ cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: IDENTITY, eye: [0, 0, 20], pxPerUnit: 800, ...over })
const MOVING = { reduced: false, tails: true, fadeS: 0 }
const dnaOf = (i: number): Uint8Array => sha256(new TextEncoder().encode(`bodies:${i}`))

function sprite(i: number, kindId: string, side: FieldSprite['side'] = 'pale', extra: Partial<FieldSprite> = {}): FieldSprite {
  const idBytes = Uint8Array.from({ length: 33 }, (_, k) => (i * 37 + k * 11) & 255)
  return { id: `b${i}`, idBytes, lights: 8, reachQ: 200, boidSeed: Uint8Array.of(i, 2, 3, 4), side, hardness: side === 'pale' ? 2 : 6, hue: 128, kindId, digest: dnaOf(i), ...extra }
}

function frameOf(list: Array<{ s: FieldSprite; at: [number, number, number]; rho: number }>): FieldFrame {
  const n = list.length
  const f = { count: n, sprites: list.map((l) => l.s), centre: new Float64Array(n * 3), units: new Float64Array(n * 3), rho: new Float32Array(n) }
  list.forEach((l, i) => { f.centre.set(l.at, i * 3); f.units.set(l.at.map((v) => v * 65536), i * 3); f.rho[i] = l.rho })
  return f
}
const out = () => ({ head: new Float32Array(MAX_INSTANCES * 3), tail: new Float32Array(MAX_INSTANCES * 4), look: new Float32Array(MAX_INSTANCES * 4), seed: new Float32Array(MAX_INSTANCES * 2), bodies: newBodyBatches() })

describe('the cast', () => {
  it('is 17 designs, each its own entry, every kind drawn with a body there is, each design built within the lab\'s budget', () => {
    expect(Object.keys(BODY_DESIGNS).length).toBe(17)
    for (const k of KINDS) {
      const b = BODIES[k.body]
      expect(b).toBeDefined()
      if (b.design !== undefined) expect(BODY_DESIGNS[b.design]).toBeDefined()
    }
    for (const d of Object.values(BODY_DESIGNS)) {
      const t = bodyTemplate(d)
      expect(t.n).toBeGreaterThan(0)
      // The lab's heaviest was the Knot at 720 vertices; it is cut to KNOT_SEGS a strand here.
      expect(t.n).toBeLessThanOrEqual(d.id === 'knot' ? 2 * 2 * (KNOT_SEGS + 1) + 12 : 520)
      expect(t.idx.every((i) => i >= 0 && i < t.n)).toBe(true)
      expect(d.glsl).toMatch(/vec3 body\(float \w+, float \w+, float \w+\)/)
      // Each design's text joins the shared shader whole: no lab placeholder left unfilled.
      expect(BODY_VERT_HEAD + d.glsl + BODY_VERT_MAIN).not.toMatch(/\$\{/)
    }
  })

  it('the shader cannot write a light that is not a number', () => {
    expect(BODY_FRAG).toContain('clamp(lit, vec3(0.0), vec3(64.0))')
    expect(BODY_FRAG).toContain('if (!(m > 0.0004) || !(lit.r + lit.g + lit.b < 200.0)) discard;')
    expect(BODY_FRAG).toContain('BODY_NO_MARK')
  })

  it('a body\'s own pass never writes the alpha: what is behind it keeps its bloom wherever it crosses, with no hard-edged patch', () => {
    // A bloom mark of its own (least alpha wins) cut a hard-edged patch out of what was behind the core where its light
    // crossed the mark's threshold (#1579 pictures): the frame's alpha is left as it was, in both kinds of frame.
    expect(BODY_FRAG).toContain('#else\n  // The body\'s light; its alpha is not written (the blend keeps the frame\'s).\n  gl_FragColor = vec4(lit, 0.0);')
    expect(BODY_FRAG).not.toMatch(/-2\.0 -/)
    const float = newBodyMeshes(HalfFloatType), bytes = newBodyMeshes(UnsignedByteType)
    try {
      for (const [meshes, isFloat] of [[float, true], [bytes, false]] as const) {
        const own = (meshes.group.children as Mesh[]).filter((m) => !m.name.includes('under')).map((m) => m.material as ShaderMaterial)
        expect(own.length).toBe(Object.keys(BODY_DESIGNS).length)
        for (const mat of own) {
          expect(mat.blendEquationAlpha).toBe(AddEquation)
          expect(mat.blendSrcAlpha).toBe(ZeroFactor)
          expect(mat.blendDstAlpha).toBe(OneFactor)
          expect('BODY_NO_MARK' in mat.defines).toBe(!isFloat)
        }
      }
    } finally {
      float.dispose()
      bytes.dispose()
    }
  })

  it('a body\'s faint light never leaves colour with no alpha over the empty sky (a black patch): an under-pass goes first', () => {
    // In a float frame the alpha under a body is raised to the bloom-blind mark (the larger wins, the colour untouched);
    // in an 8-bit one the page's colour is laid under it (the larger wins, the alpha untouched). Before every body.
    expect(BODY_UNDER_ALPHA).toBeGreaterThan(0)
    expect(BODY_UNDER_ALPHA).toBeLessThan(0.0005)
    expect(BODY_FRAG).toContain('#elif defined(BODY_UNDER)')
    const float = newBodyMeshes(HalfFloatType), bytes = newBodyMeshes(UnsignedByteType)
    try {
      for (const [meshes, isFloat] of [[float, true], [bytes, false]] as const) {
        const all = meshes.group.children as Mesh[]
        const unders = all.filter((m) => m.name.includes('under'))
        expect(unders.length).toBe(Object.keys(BODY_DESIGNS).length)
        const own = all.filter((m) => !m.name.includes('under'))
        for (const u of unders) {
          const mat = u.material as ShaderMaterial
          expect('BODY_UNDER' in mat.defines).toBe(true)
          expect(u.renderOrder).toBeLessThan(Math.min(...own.map((m) => m.renderOrder)))
          if (isFloat) {
            expect(mat.blendEquationAlpha).toBe(MaxEquation)
            expect(mat.blendSrc).toBe(ZeroFactor)
          } else {
            expect(mat.blendEquation).toBe(MaxEquation)
            expect(mat.blendSrcAlpha).toBe(ZeroFactor)
          }
        }
        // One geometry for the pair: the under-pass draws exactly the body's footprint.
        for (const u of unders) expect(own.some((m) => m.geometry === u.geometry)).toBe(true)
      }
    } finally {
      float.dispose()
      bytes.dispose()
    }
  })

  it('a glow very near keeps a small hot point that falls off, never a flat white plate (the Seraph up close)', () => {
    // The fragment's glow, as written: hot point and halo by the glow's radius on the screen (R, device pixels).
    const minPx = 0.62 * 2
    const glow = (r: number, R: number): number => {
      const hot = Math.max(22, (R * R) / ((HOT_PX * minPx) ** 2))
      const halo = Math.min(1, Math.sqrt((HALO_PX * minPx) / R))
      return Math.exp(-r * r * hot) * 1.6 + Math.exp(-r * 4.2) * 0.55 * Math.max(0, 1 - r) * halo
    }
    // At the size a body is mostly seen, the lab's glow exactly.
    for (const R of [8, 20, 40]) for (const r of [0, 0.1, 0.3, 0.6]) {
      expect(glow(r, R)).toBeCloseTo(Math.exp(-r * r * 22) * 1.6 + Math.exp(-r * 4.2) * 0.55 * Math.max(0, 1 - r), 6)
    }
    // Filling the screen (a 450 px radius): the light above white (as the Seraph's tone and light take it, x3) spans a
    // few pixels, not a plate, and the light still falls from the middle out.
    const R = 450
    let whitePx = 0
    for (let px = 0; px < R; px++) if (glow(px / R, R) * 3 >= 1) whitePx = px
    expect(whitePx).toBeLessThanOrEqual(HOT_PX * minPx * 2) // under 10 CSS px of a 225 CSS px glow
    expect(glow(0.05, R)).toBeLessThan(glow(0, R))
    expect(glow(0.3, R)).toBeLessThan(glow(0.05, R))
    // The shader itself, not only this copy of it: the radius reaches the fragment, and the hot point and halo are these.
    expect(BODY_VERT_MAIN).toContain('vE.z = px * grow;')
    expect(BODY_FRAG).toContain('float R = max(vE.z, 1.0);')
    expect(BODY_FRAG).toContain(`float hot = max(22.0, (R * R) / max(${HOT_PX.toFixed(1)} * uMinPx * ${HOT_PX.toFixed(1)} * uMinPx, 1e-4));`)
    expect(BODY_FRAG).toContain(`float halo = min(1.0, sqrt(${HALO_PX.toFixed(1)} * uMinPx / R));`)
    expect(BODY_FRAG).toContain('i = exp(-r * r * hot) * 1.6 + exp(-r * 4.2) * 0.55 * max(0.0, 1.0 - r) * halo;')
  })

  it('a body is coloured by its ground: pale a cool white, a nebula its tier\'s colour at full light, the landfall gold', () => {
    const pale = bodyTone({ side: 'pale', hardness: 2, hue: 0 })
    expect(pale[3]).toBeCloseTo(0.95)
    const blue = bodyTone({ side: 'blue', hardness: 6, hue: 128 })
    expect(Math.max(blue[0], blue[1], blue[2])).toBeCloseTo(1)
    expect(BODIES.corona.tone!({ side: 'pale', hardness: 2, hue: 0 }).slice(0, 3)).toEqual([...GOLD])
  })
})

describe('the Lamp grid\'s frames, from the CPU', () => {
  it('a ladder of 25, 10, 4 and 1 in 40', () => {
    const per = [0, 0, 0, 0]
    for (let b = 0; b < 256; b++) per[lampRung(b)]++
    expect(per).toEqual([160, 64, 26, 6])
    expect([0, 1, 2, 3].map((r) => lampSize(r).frames)).toEqual([2, 3, 5, 8])
  })

  it('the same genome lights the same lamps; mirrored left to right; only its own lamps and frames', () => {
    for (let i = 0; i < 20; i++) {
      const dna = dnaOf(i)
      for (let rung = 0; rung < 4; rung++) {
        const a = lampFrames(dna, rung), b = lampFrames(dna, rung)
        expect(a).toEqual(b)
        expect(a.length).toBe(LAMP_FRAMES * LAMP_CELLS)
        const { across, down, frames } = lampSize(rung)
        let lit = 0
        for (let f = 0; f < LAMP_FRAMES; f++) for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
          const v = a[f * LAMP_CELLS + c + LAMP_W * r]
          if (f >= frames || c >= across || r >= down) { expect(v).toBe(0); continue }
          expect(v === 0 || v === 255).toBe(true)
          expect(v).toBe(a[f * LAMP_CELLS + (across - 1 - c) + LAMP_W * r])
          if (v) lit++
        }
        expect(lit).toBeGreaterThan(0)
      }
    }
    expect(lampFrames(dnaOf(1), 2)).not.toEqual(lampFrames(dnaOf(2), 2))
  })
})

describe('the Lifeship\'s ships, run by the rules of Life', () => {
  it('four real spaceships, four generations each, in their window; the glider commonest', () => {
    const t = lifeTexture()
    expect([t.width, t.height]).toEqual([LIFE_W * 4, LIFE_H * 4])
    // The lightweight, middleweight and heavyweight ships move two cells in four generations, the glider one each way.
    expect(t.shift).toEqual([[2, 0], [2, 0], [2, 0], [1, 1]])
    const per = [0, 0, 0, 0]
    for (let b = 0; b < 256; b++) per[lifeShip(b)]++
    expect(per[3]).toBeGreaterThan(per[0] + per[1] + per[2])
  })
})

describe('the field draws a designed kind', () => {
  const near = (s: FieldSprite) => frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 2 }])

  it('near to, as its body: one instance in its design\'s batch, in the world, and a tap point the lights never draw', () => {
    const o = out()
    const field = new SpriteField()
    const n = field.fill(near(sprite(1, 'wire-jelly')), view(), 0, 0, MOVING, o)
    expect(n).toBe(1)
    expect(o.seed[1]).toBe(KIND_TAP)
    expect(o.tail[3]).toBe(1)
    const b = o.bodies.get('jelly')!
    expect(b.n).toBe(1)
    expect([...b.pos.subarray(0, 3)]).toEqual([0, 0, 0])
    expect(b.col[3]).toBeCloseTo(0.95)
    // Its body radius on screen, its genome's look bytes, its heading a unit vector.
    expect(b.state[2]).toBeCloseTo(2)
    const d = dnaOf(1)
    expect([...b.dna.subarray(0, 4)].map((x) => Math.round(x * 255))).toEqual([d[20], d[21], d[22], d[23]])
    expect(Math.hypot(b.fwd[0], b.fwd[1], b.fwd[2])).toBeCloseTo(1)
    expect([field.bodies, field.lights]).toEqual([1, 0])
    for (const [id, other] of o.bodies) if (id !== 'jelly') expect(other.n).toBe(0)
  })

  it('far off, under BODY_MIN_PX, as its lights; the Lights kind and a sprite with no genome always so; and so with bodies off', () => {
    const o = out()
    const field = new SpriteField()
    // 2 gibsons of radius at 20 away and 800 px a unit is 80 px; at 200 cells away it is 8, under BODY_MIN_PX.
    expect(BODY_MIN_PX).toBe(14)
    field.fill(frameOf([{ s: sprite(1, 'wire-jelly'), at: [0.5, 0.5, -180], rho: 2 }]), view(), 0, 0, MOVING, o)
    expect([o.bodies.get('jelly')!.n, field.lights]).toEqual([0, 8])
    const f2 = new SpriteField()
    f2.fill(near(sprite(2, 'lights')), view(), 0, 0, MOVING, o)
    expect([f2.bodies, f2.lights]).toEqual([0, 8])
    const f3 = new SpriteField()
    f3.fill(near(sprite(3, 'wire-jelly', 'pale', { digest: undefined })), view(), 0, 0, MOVING, o)
    expect([f3.bodies, f3.lights]).toEqual([0, 8])
    const f4 = new SpriteField()
    f4.fill(near(sprite(4, 'wire-jelly')), view(), 0, 0, { ...MOVING, noBodies: true }, o)
    expect([f4.bodies, f4.lights]).toEqual([0, 8])
  })

  it('from lights to body over the fade, both drawn while it changes', () => {
    const o = out()
    const field = new SpriteField()
    const s = sprite(5, 'glyph-moth')
    field.fill(frameOf([{ s, at: [0.5, 0.5, -180], rho: 2 }]), view(), 0, 0.016, { reduced: false, tails: true }, o)
    field.fill(near(s), view(), 0.1, 0.1, { reduced: false, tails: true }, o)
    expect(field.bodies).toBe(1)
    expect(field.lights).toBe(8)
    for (let k = 0; k < 20; k++) field.fill(near(s), view(), 0.2 + k * 0.1, 0.1, { reduced: false, tails: true }, o)
    expect([field.bodies, field.lights]).toEqual([1, 0])
  })

  it('a wall dweller faces out of its wall, toward you; a Lamp grid\'s frames go to its slot once', () => {
    const o = out()
    const field = new SpriteField()
    field.fill(frameOf([{ s: sprite(6, 'tessel', 'pale', { axis: 2 }), at: [0.5, 0.5, 0.5], rho: 2 }]), view(), 0, 0, MOVING, o)
    const t = o.bodies.get('tessel')!
    expect([t.fwd[0], t.fwd[1], t.fwd[2]]).toEqual([0, 0, 1])
    const g = new SpriteField()
    const s = sprite(7, 'lamp-grid')
    g.fill(near(s), view(), 0, 0, MOVING, o)
    const lamp = o.bodies.get('grid')!.lamp!
    expect(lamp.ids[0]).toBe(s.id)
    expect(lamp.rows.subarray(0, LAMP_FRAMES * LAMP_CELLS)).toEqual(lampFrames(s.digest!, lampRung(s.digest![25])))
    lamp.dirty = false
    g.fill(near(s), view(), 0.1, 0.016, MOVING, o)
    expect(lamp.dirty).toBe(false)
    expect(o.bodies.get('grid')!.state[3]).toBe(lampRung(s.digest![25]))
  })

  it('keeps no more bodies of a design than its batch holds', () => {
    expect(BODY_CAP).toBeGreaterThanOrEqual(48)
  })
})
