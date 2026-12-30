/**
 * model.ts - the Brawler's shape, from its packed model (data.ts): a wide chest between two armoured shoulder pods, a
 * low helm, a launcher of seven hex tubes high on each side of it, a gatling under the chin, a deck over the back with
 * the Singularity core set in it, danger lines and outlined triangles on its plates. No limbs (owner, 2026-12-28).
 *
 * Ship units: nose -Z, up +Y, right +X; the pilot's eye at BRAWLER_EYE. Drawn outside at BRAWLER_SCALE a unit, twice
 * the Sailfin's (4.8 gibsons wide, 5.2 long, 3.0 tall). Three builds:
 *   outside  the whole ship from behind you in VIEW, its launchers at their mounts
 *   seat     what the pilot sees: the chest ahead, the open canopy's sill, and the two launchers, placed for the screen
 *            (a seat placement, as a held tool is placed: on an upright phone their true place is outside the frame)
 *   lite     the whole ship in the simple metal, for a gravity well's reflection
 * Each build gives its solid metal, its glass, its lights (what each answers: lights.ts) and its launchers apart, so a
 * docked pod and an empty one are one swap.
 */

import { BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three'
import { shipPieces, type Piece, type ShipView } from '../cut'
import { BRAWLER } from '../shipDef'
import { brawlerData, brawlerPart, type BrawlerPart } from './data'
import { FLIP } from './splay'
import type { GlowLight } from '../shipGlow'

/** The pilot's eye, in ship units (the model's own mark). */
export const BRAWLER_EYE: readonly [number, number, number] = [0, 1.25, 0.1]
/** How big a ship unit is drawn outside, in gibsons. */
export const BRAWLER_SCALE = 0.68
/** The right launcher's mount and aim (the model's LAUNCH): its toe in and its nose down, degrees; its tubes' mouths are raked from `zf`. */
export const BRAWLER_LAUNCH = { x: 1.72, y: 2.08, z: -1.15, toe: 10, tilt: -5, zf: -0.55 } as const
/** Where each engine's mouth is (the right one; the left is its mirror), the core vent's, and their radii. */
export const BRAWLER_ENGINE: readonly [number, number, number] = [2.38, 0.38, 2.51]
export const BRAWLER_ENGINE_R = 0.28
export const BRAWLER_VENT: readonly [number, number, number] = [0, -0.08, 3.22]
export const BRAWLER_VENT_R = 0.3
/** How far it reaches from the eye (the tail), wing tip to wing tip, and how far behind the eye the tips are (lib/ships/outside.ts). */
export const BRAWLER_REACH = 4.3
export const BRAWLER_SPAN = 7.1
export const BRAWLER_TIPS = 0.1
/** The Singularity core's light, the other ships' core violet (linear), and where its glow comes from (the vent). */
export const BRAWLER_CORE_LIGHT: readonly [number, number, number] = [0.62, 0.3, 1.0]

/** A place on the hull in ship units, as one from the pilot's eye (what lib/ships/shipGlow.ts GlowLight `at` is). */
const fromEye = (x: number, y: number, z: number): readonly [number, number, number] => [x - BRAWLER_EYE[0], y - BRAWLER_EYE[1], z - BRAWLER_EYE[2]]
/**
 * Its lights glowing onto the blocks round it (owner, 2026-12-29, round 10; lib/ships/shipGlow.ts): "left and right:
 * the red lights ... cast a red glow on these sides. front: the purple from the swarm pod should cast a purple glow
 * ahead. above: yellow lights. below: green lights under hull should cast a green glow ... behind: purple glow from the
 * boosters". Each just off the hull by the lights it stands for: the shoulder stones' red (x 3.56), the gather mouth's
 * green under the chest, the deck's yellow over it, the exhausts' violet behind. Reaches in gibsons; the ship is about
 * five across, so a wall a few blocks off takes its colour.
 */
export const BRAWLER_GLOWS: ReadonlyArray<GlowLight> = [
  { at: fromEye(-4.0, 0.42, 0.2), color: [1.0, 0.1, 0.05], strength: 0.75, radius: 8 },
  { at: fromEye(4.0, 0.42, 0.2), color: [1.0, 0.1, 0.05], strength: 0.75, radius: 8 },
  { at: fromEye(0, 0.1, -4.6), color: [0.62, 0.3, 1.0], strength: 0.7, radius: 9 },
  { at: fromEye(0, 2.7, 0.9), color: [1.0, 0.76, 0.25], strength: 0.5, radius: 7 },
  { at: fromEye(0, -1.9, -0.9), color: [0.2, 1.0, 0.5], strength: 0.65, radius: 7 },
  { at: fromEye(0, 0.4, 4.0), color: [0.62, 0.3, 1.0], strength: 0.55, radius: 7 },
]

/** What each light answers (lights.ts). The same numbers the packed model carries. */
export const LIGHT = { SOLID: 0, BURN: 2, SIDE: 3, BRAKE: 4, ENGINE: 5, CORE: 6, FLASH: 7, GATHER: 8, LAMP: 9, STEADY: 10, GILL1: 11, GILL2: 12, GILL3: 13, RING: 14, WALL: 15, HUB: 16, DASH: 17 } as const
/**
 * The packed model marks the sill's two strafe lights (the cockpit's dashboard, x +-0.36 ahead of the pilot) SIDE, as
 * it marks the shoulder stones' red outside the hull (x +-3.56). From the seat the sill's are drawn as DASH (brawlerParts):
 * they light only while you slide their way (owner, 2026-12-29, round 11), where the shoulder stones never go dark.
 */
const asDash = (k: number): number => (k === LIGHT.SIDE ? LIGHT.DASH : k)
/** A triangle of the helm, left out from the seat. */
const HELM = 1

/**
 * Where the launchers stand from the seat, as offsets from their mount: pulled in, lifted, brought forward, toed in and
 * tipped, the same words as the design study's (its seat view's PHONE), and how far the seat's look is lowered there
 * (radians, brawlerCockpit.ts), so the launchers can be drawn true to their shape (seatTrue). `null` is their true place.
 */
export interface LauncherPlace { pull: number; lift: number; fwd: number; toe: number; tilt: number; dip?: number }
/** On an upright phone (the design study's own, drawn at 390x844). */
export const SEAT_UPRIGHT: LauncherPlace = { pull: 0.1, lift: 1.35, fwd: 0.6, toe: 14, tilt: -24, dip: -0.17 }
/** On a wide screen: brought in and forward a little, so they stand in the upper corners (at their true place they are just outside the frame). */
export const SEAT_WIDE: LauncherPlace = { pull: 0.3, lift: 0.22, fwd: 0.8, toe: 8, tilt: -12, dip: -0.04 }

const deg = (d: number): number => (d * Math.PI) / 180

/** Where the right launcher's mount stands, in ship units, at its true place or placed for the seat. */
export function launcherMount(place: LauncherPlace | null = null): [number, number, number] {
  const o = place ?? { pull: 0, lift: 0, fwd: 0, toe: 0, tilt: 0 }
  const L = BRAWLER_LAUNCH
  return [L.x - o.pull, L.y + o.lift, L.z - o.fwd]
}

/** The right launcher's toe and tilt at rest, degrees: the model's own with the placement's. */
export function launcherAngles(place: LauncherPlace | null = null): [number, number] {
  const o = place ?? { pull: 0, lift: 0, fwd: 0, toe: 0, tilt: 0 }
  const L = BRAWLER_LAUNCH
  return [L.toe + o.toe, L.tilt + o.tilt]
}

const ry = new Matrix4(), rx = new Matrix4(), mirror = new Matrix4().makeScale(-1, 1, 1)
const qRest = new Quaternion(), qFlip = new Quaternion(), qa = new Quaternion(), qb = new Quaternion()
const hinge = new Vector3(), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1), fix = new Matrix4()
/**
 * The right launcher's frame (its own axes into the ship's), at its mount or placed, flipped by `splay` (splay.ts: 0 at
 * rest, 1 flipped up and back round its hinge); `side` -1 is the left, its mirror. Placed for the seat, drawn true to
 * its shape (seatTrue).
 */
export function launcherMatrix(place: LauncherPlace | null = null, side: 1 | -1 = 1, out: Matrix4 = new Matrix4(), splay = 0): Matrix4 {
  const [x, y, z] = launcherMount(place)
  const [toe, tilt] = launcherAngles(place)
  const k = Number.isFinite(splay) ? Math.min(1, Math.max(0, splay)) : 0
  qRest.setFromRotationMatrix(ry.makeRotationY(deg(toe)).multiply(rx.makeRotationX(deg(tilt))))
  if (k <= 0) out.makeRotationFromQuaternion(qRest).setPosition(x, y, z)
  else {
    // Flipped: nose up FLIP.pitch from the ship's nose (-Z) and leaned out (toward +X) by FLIP.out; between, the
    // shortest turn from rest. The hinge stays where it is at rest.
    qFlip.copy(qa.setFromAxisAngle(Z, -deg(FLIP.out))).multiply(qb.setFromAxisAngle(X, deg(FLIP.pitch)))
    const q = qa.copy(qRest).slerp(qFlip, k)
    hinge.set(FLIP.hinge[0], FLIP.hinge[1], FLIP.hinge[2]).applyQuaternion(qRest).add(new Vector3(x, y, z))
    const h = new Vector3(FLIP.hinge[0], FLIP.hinge[1], FLIP.hinge[2]).applyQuaternion(q)
    out.makeRotationFromQuaternion(q).setPosition(hinge.x - h.x, hinge.y - h.y, hinge.z - h.z)
  }
  if (place) out.premultiply(seatTrue(place, fix))
  if (side < 0) out.premultiply(mirror)
  return out
}

/**
 * The seat's launchers drawn true to their shape (owner, 2026-12-29, round 9: at rest the pods looked "really
 * bizarrely elongated" from the seat): high in the screen's corners, far off the middle of a wide view (about 100
 * degrees across on a tablet), a flat picture stretches whatever stands there outward from the middle, by 1 over the
 * cosine of its angle off the look (half again as long at 50 degrees). So the right launcher's shape, round its mount,
 * is pressed back in along that outward way by the same cosine, in the eye's space as the seat draws it (looking down
 * by `place.dip` from BRAWLER_EYE): seen there it is the hex hive it is from outside. Ship units in, ship units out.
 */
export function seatTrue(place: LauncherPlace, out: Matrix4 = new Matrix4()): Matrix4 {
  const dip = place.dip ?? 0
  // The mount in the eye's space: from the eye, turned by the dip (as launch.ts brawlerMuzzle).
  const [mx, my, mz] = launcherMount(place)
  const toEye = new Matrix4().makeRotationX(dip).multiply(new Matrix4().makeTranslation(-BRAWLER_EYE[0], -BRAWLER_EYE[1], -BRAWLER_EYE[2]))
  const a = new Vector3(mx, my, mz).applyMatrix4(toEye)
  const ad = a.clone().normalize()
  const c = Math.max(0.3, -ad.z)
  // Outward on the screen: the look (-Z) taken out of the mount's way, square to it.
  const u = new Vector3(0, 0, -1).addScaledVector(ad, ad.z).multiplyScalar(-1)
  if (u.lengthSq() < 1e-9 || c >= 0.999) return out.identity()
  u.normalize()
  const s = new Matrix4().set(
    1 + (c - 1) * u.x * u.x, (c - 1) * u.x * u.y, (c - 1) * u.x * u.z, 0,
    (c - 1) * u.y * u.x, 1 + (c - 1) * u.y * u.y, (c - 1) * u.y * u.z, 0,
    (c - 1) * u.z * u.x, (c - 1) * u.z * u.y, 1 + (c - 1) * u.z * u.z, 0,
    0, 0, 0, 1,
  )
  const press = new Matrix4().makeTranslation(a.x, a.y, a.z).multiply(s).multiply(new Matrix4().makeTranslation(-a.x, -a.y, -a.z))
  return out.copy(toEye).invert().multiply(press).multiply(toEye)
}

const restInv = new Matrix4()
/** The turn that takes a launcher drawn at rest to where it is flipped by `splay` (ship units in, ship units out). */
export function splayTurn(place: LauncherPlace | null, side: 1 | -1, splay: number, out: Matrix4 = new Matrix4()): Matrix4 {
  launcherMatrix(place, side, restInv).invert()
  return launcherMatrix(place, side, out, splay).multiply(restInv)
}

/** The middle tube's mouth and the way it fires, in the launcher's own axes. */
export const MUZZLE_LOCAL: readonly [number, number, number] = [0, 0, BRAWLER_LAUNCH.zf]

/** A launcher's middle tube mouth in ship units, and the way it fires (unit), for a placement and a side. */
export function muzzleOf(place: LauncherPlace | null, side: 1 | -1): { at: Vector3; dir: Vector3 } {
  const m = launcherMatrix(place, side)
  const at = new Vector3(...MUZZLE_LOCAL).applyMatrix4(m)
  const dir = new Vector3(0, 0, -1).transformDirection(m)
  return { at, dir }
}

/** One mesh, gathered from parts of the model. */
class Gather implements Piece {
  pos: number[] = []; nor: number[] = []; col: number[] = []; fx: number[] = []; uv: number[] = []
  /** Materials drawn matte black here (the seat's interior: SEAT_MATTE), by their palette index. */
  matte: ((mat: number) => boolean) | null = null
  get triangles(): number { return this.pos.length / 9 }
  /** Every triangle of `part` that `keep` keeps, turned by `m`, mirrored across X when `mirror`. */
  add(part: BrawlerPart, keep: (mat: number, kind: number, flags: number, tri: number) => boolean, light: boolean, m?: Matrix4, mirror = false, kindAs?: (k: number) => number): this {
    const pal = brawlerData()?.PALETTE
    if (!pal) return this
    const v = [new Vector3(), new Vector3(), new Vector3()], e1 = new Vector3(), e2 = new Vector3(), n = new Vector3()
    for (let t = 0; t < part.tris; t++) {
      const mat = part.meta[t * 3], kind = part.meta[t * 3 + 1], flags = part.meta[t * 3 + 2]
      if (!keep(mat, kind, flags, t)) continue
      for (let j = 0; j < 3; j++) {
        v[j].set(part.pos[t * 9 + j * 3], part.pos[t * 9 + j * 3 + 1], part.pos[t * 9 + j * 3 + 2])
        if (m) v[j].applyMatrix4(m)
        if (mirror) v[j].x = -v[j].x
      }
      // Mirrored, the winding turns, so the face still looks out.
      const order = mirror ? [0, 2, 1] : [0, 1, 2]
      e1.subVectors(v[order[1]], v[order[0]]); e2.subVectors(v[order[2]], v[order[0]]); n.crossVectors(e1, e2)
      const l = n.length()
      if (!(l > 1e-12)) continue
      n.multiplyScalar(1 / l)
      const p = pal[mat]
      const dull = !light && !!this.matte?.(mat)
      const c = dull ? SEAT_MATTE.c : p.c, rough = dull ? SEAT_MATTE.rough : p.rough
      for (const j of order) {
        this.pos.push(v[j].x, v[j].y, v[j].z); this.nor.push(n.x, n.y, n.z)
        this.col.push(c[0], c[1], c[2])
        // A light: how much it glows and what it answers. Metal: how rough, no panels, its material as the seed.
        if (light) this.fx.push(p.emit, p.rough, 0, kindAs ? kindAs(kind) : kind); else this.fx.push(0, rough, 0, mat)
        this.uv.push(v[j].x * 0.25, v[j].z, 4)
      }
    }
    return this
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('aCol', new Float32BufferAttribute(this.col, 3)); g.setAttribute('aFx', new Float32BufferAttribute(this.fx, 4)); g.setAttribute('aUv', new Float32BufferAttribute(this.uv, 3))
    return g
  }
}

/**
 * The seat's interior, matte black (owner, 2026-12-28: "create a matte black interior so the whole thing isn't
 * reflective ... the reflective parts can be around the edge"): from the seat the broad plates (the polished hull and
 * the pale armour) are a dull black; the frame and the bright edges keep their mirror, so the metal rims the view.
 */
export const SEAT_MATTE = { names: ['Hull: polished gunmetal', 'Armour: pale steel'], c: [0.028, 0.03, 0.034], rough: 0.95 } as const
const seatMatte = (mat: number): boolean => (SEAT_MATTE.names as readonly string[]).includes(brawlerData()?.PALETTE[mat]?.name ?? '')

const isGlass = (mat: number): boolean => brawlerData()?.PALETTE[mat]?.name === 'Canopy: smoked glass'

export type BrawlerView = 'outside' | 'seat' | 'lite'
export interface BrawlerParts {
  /** The hull's metal (and in the light build, its glass and lights too). */
  solid: Piece
  /** The canopy's smoked glass (outside only). */
  glass: Piece
  /** The hull's lights that answer the flight. */
  lights: Piece
  /** Both launchers' metal and their lights, with a pod docked or without. */
  launchers: Piece
  launcherLights: Piece
  /** The gatling's barrel cluster. */
  barrels: Piece
}

const empty = (): Piece => new Gather()

/**
 * The ship's parts for a view; every piece empty until the model has come. `pod`: a pod docked (missiles in the tubes,
 * the rings painted bright) or not; `place`: the launchers from the seat (SEAT_UPRIGHT, or their true place).
 */
export function brawlerParts(view: BrawlerView, opts: { pod?: boolean; place?: LauncherPlace | null; launchers?: boolean } = {}): BrawlerParts {
  const hull = brawlerPart('hull'), launcher = brawlerPart(opts.pod === false ? 'empty' : 'launcher'), barrels = brawlerPart('barrels'), sill = brawlerPart('sill')
  if (!hull || !launcher || !barrels || !sill) return { solid: empty(), glass: empty(), lights: empty(), launchers: empty(), launcherLights: empty(), barrels: empty() }
  const lite = view === 'lite', seat = view === 'seat'
  const solid = new Gather(), glass = new Gather(), lights = new Gather(), launchers = new Gather(), launcherLights = new Gather(), bar = new Gather()
  if (seat) solid.matte = seatMatte
  const lit = (k: number): boolean => k !== LIGHT.SOLID
  // The hull: from the seat without the helm (you sit in its open canopy), with the sill in its place.
  const inHull = (_mat: number, _k: number, f: number): boolean => !(seat && f & HELM)
  if (lite) solid.add(hull, (mat, k, f) => inHull(mat, k, f), false)
  else {
    solid.add(hull, (mat, k, f) => inHull(mat, k, f) && !lit(k) && !isGlass(mat), false)
    lights.add(hull, (mat, k, f) => inHull(mat, k, f) && lit(k), true)
    if (!seat) glass.add(hull, (mat, k) => !lit(k) && isGlass(mat), false)
  }
  if (seat) { solid.add(sill, (_m, k) => !lit(k), false); lights.add(sill, (_m, k) => lit(k), true, undefined, false, asDash) }
  // The launchers, each from its own frame; the left the right's mirror.
  if (lite) addLaunchers(solid, null, launcher, true)
  else if (opts.launchers !== false) { addLaunchers(launchers, seat ? opts.place ?? null : null, launcher, false); addLaunchers(launcherLights, seat ? opts.place ?? null : null, launcher, true, true) }
  if (!seat) bar.add(barrels, () => true, false)
  return { solid, glass, lights, launchers, launcherLights, barrels: bar }
}

/** Both launchers into `into`: their metal, or (`lights`) only their lights; `all` every triangle as metal (the light ship); `skip` triangles left out. */
function addLaunchers(into: Gather, place: LauncherPlace | null, part: BrawlerPart, all: boolean, lights = false, skip: ReadonlySet<number> | null = null, sides: ReadonlyArray<1 | -1> = [1, -1]): void {
  const m = launcherMatrix(place, 1)
  const out = (t: number): boolean => !skip || !skip.has(t)
  for (const side of sides) {
    if (all && !lights) into.add(part, (_m, _k, _f, t) => out(t), false, m, side < 0)
    else if (lights) into.add(part, (_m, k, _f, t) => k !== LIGHT.SOLID && out(t), true, m, side < 0)
    else into.add(part, (_m, k, _f, t) => k === LIGHT.SOLID && out(t), false, m, side < 0)
  }
}

let missileTris: Set<number> | null = null, missilesOf: BrawlerPart | null = null
/**
 * The missiles in the tubes: the triangles of the launcher with a pod docked (part `launcher`) that the empty one
 * (part `empty`) has not, by their index in `launcher`. Drawn apart (tubeMissiles.ts), so each can leave and come back.
 */
export function tubeMissileTris(): ReadonlySet<number> {
  const full = brawlerPart('launcher'), bare = brawlerPart('empty')
  if (!full || !bare) return new Set()
  if (missileTris && missilesOf === full) return missileTris
  const key = (p: Float32Array, t: number): string => Array.from(p.subarray(t * 9, t * 9 + 9), (x) => x.toFixed(4)).join(',')
  const there = new Set<string>()
  for (let t = 0; t < bare.tris; t++) there.add(key(bare.pos, t))
  const out = new Set<number>()
  for (let t = 0; t < full.tris; t++) if (!there.has(key(full.pos, t))) out.add(t)
  missileTris = out; missilesOf = full
  return out
}

/**
 * Both launchers alone, placed for the seat (or at their true place): their metal and their lights, with a pod docked
 * or not. `apart`: the missiles in the tubes are left out, drawn on their own (tubeMissiles.ts) so each can leave and
 * come back. `side`: one launcher alone (each is drawn on its own, so it can swing out: splay.ts), else both.
 */
export function brawlerLaunchers(place: LauncherPlace | null, pod: boolean, apart = true, side?: 1 | -1): { launchers: Piece; launcherLights: Piece } {
  const part = brawlerPart(pod ? 'launcher' : 'empty')
  const skip = pod && apart ? tubeMissileTris() : null
  const launchers = new Gather(), launcherLights = new Gather()
  const sides: ReadonlyArray<1 | -1> = side ? [side] : [1, -1]
  if (part) { addLaunchers(launchers, place, part, false, false, skip, sides); addLaunchers(launcherLights, place, part, true, true, skip, sides) }
  return { launchers, launcherLights }
}

/** The ship as a toy for its prize and its cards (render axes, nose toward -Z), about its middle, a unit or so across. */
export function brawlerToyGeometry(): { positions: Float32Array; colors: Float32Array; index: number[] } {
  const p = brawlerParts('lite')
  const g = (p.solid as Gather)
  const pal = brawlerData()?.PALETTE
  if (!pal || g.triangles === 0) return { positions: new Float32Array(0), colors: new Float32Array(0), index: [] }
  const k = 1 / 3.6
  const positions = new Float32Array(g.pos.length)
  for (let i = 0; i < g.pos.length; i += 3) { positions[i] = g.pos[i] * k; positions[i + 1] = (g.pos[i + 1] - 0.3) * k; positions[i + 2] = g.pos[i + 2] * k }
  return { positions, colors: new Float32Array(g.col), index: Array.from({ length: positions.length / 3 }, (_, i) => i) }
}

/** A view's pieces, cut once and kept (cut.ts shipPieces), but never kept empty: before the model has come they are made each time, and are empty. */
export function brawlerPieces<T extends object>(view: ShipView, model: () => T): { [K in keyof T]: Piece } {
  if (!brawlerData()) return model() as unknown as { [K in keyof T]: Piece }
  return shipPieces(BRAWLER.id, view, model)
}
