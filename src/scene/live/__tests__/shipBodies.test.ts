import { describe, expect, it } from 'vitest'
import { MeshBasicMaterial, type Material, type Mesh, type Object3D, type ShaderMaterial } from 'three'
import { BRAWLER, HORNET_KINDS, SHIP_KINDS, SAILFIN, SKIFF } from '../../../lib/ships/shipDef'
import { materialsFade } from '../../../lib/ships/hornet/hornetOutside'
import { loadBrawler } from '../../../lib/ships/brawler/data'
import { seatPod } from '../../../lib/ships/seatWeapon'
import { shipOutside } from '../../../lib/ships/outside'
import { PLAIN, bodyKind, shareOf, shipBodyOf } from '../shipBodies'
import { sailfinParts } from '../../../lib/ships/sailfin/model'
import { plainHullParts, skiffParts } from '../../../lib/ships/skiff/model'

const meshes = (o: Object3D): Mesh[] => { const out: Mesh[] = []; o.traverse((c) => { if ((c as Mesh).isMesh) out.push(c as Mesh) }); return out }
const mats = (m: Mesh): Material[] => (Array.isArray(m.material) ? m.material : [m.material])
const triangles = (of: Mesh[]): number => of.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3, 0)
const flight = (): { on: boolean; power: number; burn: number } => ({ on: true, power: 1, burn: 0 })
/** The most triangles another's ship may cost, fire and all. */
const LIGHT_MAX = 12_000

describe("other people's ships, by kind", () => {
  it('the Skiff is the light ship in black metal, built with its own fire', () => {
    const look = shipBodyOf(SKIFF.id)
    expect(typeof look.build).toBe('function')
    expect(look.width).toBe(3)
    expect(look.steps).toBe(SKIFF.steps)
  })
  it('the Skiff and the Sailfin are light, their shapes shared by all of their kind', () => {
    for (const kind of [SKIFF, SAILFIN]) {
      expect(bodyKind(kind.id), kind.id).toBe(kind.id)
      const look = shipBodyOf(kind.id)
      expect(look.steps, kind.id).toBe(kind.steps)
      const a = look.build!(flight), b = look.build!(flight), of = meshes(a.object), other = meshes(b.object)
      expect(of, kind.id).toHaveLength(2)
      of.forEach((m, i) => expect(m.geometry, kind.id).toBe(other[i].geometry))
      expect(triangles(of), kind.id).toBeLessThan(2_000)
      // One of them gone, the shapes stay for the rest.
      let gone = 0
      for (const m of of) m.geometry.addEventListener('dispose', () => { gone++ })
      a.dispose()
      expect(gone, kind.id).toBe(0)
      expect((other[0].material as ShaderMaterial).isShaderMaterial, kind.id).toBe(true)
      b.dispose()
    }
  })
  it('every ship you can fly has a body of its own, never the plain hull, as wide as you see your own from behind', () => {
    for (const kind of SHIP_KINDS) {
      expect(bodyKind(kind.id), kind.id).toBe(kind.id)
      const look = shipBodyOf(kind.id)
      expect(look, kind.id).not.toBe(shipBodyOf(PLAIN))
      expect(typeof look.build, kind.id).toBe('function')
      expect(look.steps, kind.id).toBe(kind.steps)
      const own = shipOutside(kind.id)!
      expect(!!look.rides, kind.id).toBe(!!own.rides)
      // The Skiff is drawn narrower than its full span on purpose (above).
      // The Hornet's light bike has no fans, so it is drawn at your own bike's scale rather than measured to its span.
      if (own.rides) expect(look.scale, kind.id).toBe(own.scale)
      else if (kind !== SKIFF) expect(look.width, kind.id).toBeCloseTo(own.span! * own.scale, 5)
    }
    // Each Hornet colorway its own body: the kind's id says its color, so nothing more is sent.
    expect(new Set(HORNET_KINDS.map((k) => shipBodyOf(k.id))).size).toBe(HORNET_KINDS.length)
  })
  it('the Brawler is its whole build in the simple metal, its lights lit and its fire, and comes and goes', async () => {
    await loadBrawler()
    // Your own seat's swarm pod is not another's: its launchers are built once, with no pod, whatever yours is.
    const was = seatPod.docked
    seatPod.docked = true
    const a = shipBodyOf(BRAWLER.id).build!(flight), of = meshes(a.object)
    seatPod.docked = was
    expect(of.length).toBeGreaterThan(1)
    // What is drawn with no pod: not the missiles in its tubes (tubeMissiles.ts, hidden from the first frame without a
    // pod) nor its Salvage rings (rings.ts, hidden without Salvage).
    const shown = of.filter((m) => m.visible && !mats(m).some((x) => (x as ShaderMaterial).uniforms?.uLoad))
    expect(triangles(shown)).toBeLessThan(LIGHT_MAX)
    expect(of.some((m) => mats(m).some((x) => (x as ShaderMaterial).uniforms?.uLen))).toBe(true)
    // Its lights (brawler/lights.ts): the light build has none.
    const lit = of.filter((m) => mats(m).some((x) => (x as ShaderMaterial).uniforms?.uCoreAt))
    expect(triangles(lit.filter((m) => m.geometry.getAttribute('position')))).toBeGreaterThan(100)
    a.fade(0.4)
    expect(of.some((m) => mats(m).some((x) => x.blendAlpha === 0.4))).toBe(true)
    a.fade(1)
    a.dispose()
  })
  it("a Hornet's fade leaves each material as it was made once whole again, its glass and glows still see-through", () => {
    const solid = new MeshBasicMaterial(), glow = new MeshBasicMaterial({ transparent: true, opacity: 0.6 })
    const fade = materialsFade(() => [solid, glow])
    fade(0.5)
    expect([solid.transparent, solid.opacity, glow.transparent, glow.opacity]).toEqual([true, 0.5, true, 0.3])
    fade(NaN)
    expect(solid.opacity).toBe(0)
    fade(1)
    expect([solid.transparent, solid.opacity, glow.transparent, glow.opacity]).toEqual([false, 1, true, 0.6])
  })
  it('the Sailfin is as wide as you see your own from behind, its Glowcore and its blade lit', () => {
    const own = shipOutside(SAILFIN.id)!
    expect(shipBodyOf(SAILFIN.id).width).toBeCloseTo(own.span! * own.scale, 5)
    const fx = sailfinParts('lite').solid.geometry().getAttribute('aFx')
    let lit = 0
    for (let i = 0; i < fx.count; i++) if (fx.getX(i) >= 1) lit++
    expect(lit).toBeGreaterThan(24)
  })
  it('a kind this version does not know is the plain hull, with its own build: not the Skiff and not nothing', () => {
    const skiff = shipBodyOf(SKIFF.id)
    for (const kind of [undefined, '', 'frigate-from-next-year']) {
      const look = shipBodyOf(kind)
      expect(typeof look.build).toBe('function')
      expect(look).not.toBe(skiff)
      expect(look.steps).toBeUndefined()
      expect(look.width).toBeLessThan(skiff.width)
    }
  })
  it('the plain hull is a slim dark dart: pointed, far wider than tall, cheaper than the light Skiff, with lights but no fire', () => {
    const k = plainHullParts(), light = skiffParts('lite').solid
    expect(k.triangles).toBeGreaterThan(40)
    expect(k.triangles).toBeLessThan(light.triangles)
    const g = k.geometry(); g.computeBoundingBox()
    const b = g.boundingBox!
    expect(b.max.x - b.min.x).toBeGreaterThan((b.max.y - b.min.y) * 4)
    expect(b.max.z - b.min.z).toBeGreaterThan(b.max.x - b.min.x)
    expect(-b.min.x).toBeCloseTo(b.max.x, 5)
    // The nose: at the front the hull is a point on the middle line.
    const pos = g.getAttribute('position'), fx = g.getAttribute('aFx'), col = g.getAttribute('aCol')
    let lit = 0
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) < b.min.z + 0.05) expect(Math.abs(pos.getX(i))).toBeLessThan(0.05)
      if (fx.getX(i) >= 1) lit++
      // Dark metal everywhere but its lights.
      else expect(Math.max(col.getX(i), col.getY(i), col.getZ(i))).toBeLessThan(0.5)
    }
    expect(lit).toBeGreaterThan(0)
    expect(lit).toBeLessThan(pos.count / 2)
  })
  it("a name that is something on every object is a kind not known, and is kept under one name", () => {
    for (const kind of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 42, null, {}, ['skiff']]) {
      const look = shipBodyOf(kind)
      expect(look).toBe(shipBodyOf(undefined))
      expect(typeof look.width).toBe('number')
      expect(bodyKind(kind)).toBe(PLAIN)
    }
    expect(bodyKind(SKIFF.id)).toBe(SKIFF.id)
  })
  it('a number out of a message is a share, and anything else is nothing', () => {
    expect(shareOf(0.4)).toBe(0.4)
    expect(shareOf(7)).toBe(1)
    expect(shareOf(Infinity)).toBe(1)
    for (const x of [-1, NaN, -Infinity, '1', null, undefined, {}]) expect(shareOf(x)).toBe(0)
  })
})
