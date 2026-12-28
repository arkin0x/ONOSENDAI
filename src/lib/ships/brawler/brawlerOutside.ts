/**
 * brawlerOutside.ts - the Brawler seen from outside (lib/ships/outside.ts; scene/ships/ShipOutside.tsx turns it), as
 * sailfin/sailfinOutside.ts is for the Sailfin: the ship in its gunmetal and pale armour with its danger lines, its
 * canopy's smoked glass, its two launchers on their mounts with their Salvage rings turning, its lights that answer the
 * flight (lights.ts) and its three violet exhausts (fire.ts). About the pilot's eye, the nose toward -Z.
 *
 * `lite` is the same ship for a gravity well's reflection and for weak phones: one mesh in the simple metal, and its fire.
 */

import { Group, Mesh, type BufferGeometry, type Material, type Object3D, type WebGLRenderer } from 'three'
import { shipFlight } from '../flight'
import { lessMotion, outsideNet, shipFade } from '../look/outsideKit'
import { skiffCheck, skiffState } from '../skiff/check'
import { skiffQuality, skiffStruggles, type SkiffQuality } from '../skiff/quality'
import { skiffGlass } from '../skiff/metal'
import type { SoundProbe } from '../skiff/sound'
import type { FireState } from '../skiff/fire'
import { brawlerMetal } from './brawlerCockpit'
import { buildBrawlerFire } from './fire'
import { buildBrawlerLights, type BrawlerLightState, type BrawlerLights } from './lights'
import { buildBrawlerRings } from './rings'
import { buildMuzzleFlash } from './muzzleFlash'
import { buildTubeMissiles } from './tubeMissiles'
import { stepRack } from './tubeRack'
import { gunFlash, seatGun, seatPod, turnGun } from '../seatWeapon'
import { BRAWLER_EYE, brawlerLaunchers, brawlerParts, brawlerPieces, launcherMatrix } from './model'

export type BrawlerFlight = FireState & BrawlerLightState

/** A point on the line the gatling's barrels turn about (the line runs along the nose, -Z), ship units. */
const GUN_AXIS: readonly [number, number, number] = [0, -0.86, -1.75]

export interface BrawlerOutsideOptions {
  quality?: SkiffQuality
  lite?: boolean
  /** What this ship is doing, asked every frame it is drawn. Left out: the ship you fly. */
  flight?: () => BrawlerFlight
  /** The fastest throttle step, for the ship you fly. */
  cruise?: number
  /** For a picture that goes straight to the screen (the hotbar's). */
  direct?: boolean
  probe?: SoundProbe
}

export interface BrawlerOutside { object: Object3D; fade: (opacity: number) => void; dispose: () => void; stats: { draws: number; triangles: number } }

/** Build one Brawler, seen from outside. The model must have come (data.ts loadBrawler): until then it is empty but for its fire. */
export function buildBrawlerOutside(opts: BrawlerOutsideOptions = {}): BrawlerOutside {
  const lite = !!opts.lite
  let simple = lite || (opts.quality ?? skiffQuality()) === 'simple'
  const view = lite ? 'lite' : 'outside'
  const parts = brawlerPieces(view, () => { const p = brawlerParts(view, { launchers: false }); return { solid: p.solid, glass: p.glass, lights: p.lights, barrels: p.barrels } })
  const object = new Group(), ship = new Group()
  ship.position.set(-BRAWLER_EYE[0], -BRAWLER_EYE[1], -BRAWLER_EYE[2])
  object.add(ship)
  const undo: Array<() => void> = []
  let draws = 0, triangles = 0

  let metal = brawlerMetal({ simple, direct: opts.direct })
  const solidGeo = parts.solid.geometry()
  const solid = new Mesh(solidGeo, metal.material)
  solid.renderOrder = 10; ship.add(solid); draws++; triangles += parts.solid.triangles
  undo.push(() => { solidGeo.dispose(); metal.dispose() })
  const metalMeshes: Mesh[] = [solid]
  // The gatling's barrels turn about their own line (brawler-final-pivots.json barrels) as FIRE spins them (seatWeapon.ts turnGun).
  const spin = new Group()
  spin.position.set(GUN_AXIS[0], GUN_AXIS[1], GUN_AXIS[2])
  ship.add(spin)
  if (parts.barrels.triangles > 0) {
    const g = parts.barrels.geometry(), m = new Mesh(g, metal.material)
    m.position.set(-GUN_AXIS[0], -GUN_AXIS[1], -GUN_AXIS[2])
    m.renderOrder = 10; spin.add(m); metalMeshes.push(m); draws++; triangles += parts.barrels.triangles
    undo.push(() => g.dispose())
  }
  let glassMesh: Mesh | null = null, glassMetal: ReturnType<typeof skiffGlass> | null = null
  if (parts.glass.triangles > 0) {
    glassMetal = skiffGlass({ simple, direct: opts.direct })
    const g = parts.glass.geometry()
    glassMesh = new Mesh(g, glassMetal.material)
    glassMesh.renderOrder = 12; ship.add(glassMesh); draws++; triangles += parts.glass.triangles
    undo.push(() => { g.dispose(); glassMetal?.dispose() })
  }
  const lights: BrawlerLights[] = []
  if (parts.lights.triangles > 0) {
    const l = buildBrawlerLights(parts.lights, { direct: opts.direct, probe: opts.probe })
    l.mesh.renderOrder = 10; ship.add(l.mesh); lights.push(l); draws++; triangles += l.triangles
    undo.push(() => l.dispose())
  }
  // The launchers at their mounts (the light ship has them in its one mesh), built again when a pod docks or leaves.
  const launchers = new Mesh(undefined, metal.material)
  launchers.renderOrder = 10
  let launcherGeo: BufferGeometry | null = null, launcherLights: BrawlerLights | null = null, docked: boolean | null = null
  const rings = lite ? null : buildBrawlerRings()
  // Only the ship you fly flashes its tubes: another's launches are not this seat's.
  const flash = lite || opts.flight ? null : buildMuzzleFlash()
  // The missiles in the tubes, each its own (tubeMissiles.ts): yours leave and load again; another's tubes are full.
  const missiles = lite || opts.direct ? null : buildTubeMissiles()
  if (missiles) { for (const m of missiles.meshes) { m.renderOrder = 10; ship.add(m) } missiles.place(launcherMatrix(null, 1), launcherMatrix(null, -1)); draws += 2; triangles += missiles.triangles }
  if (!lite) {
    ship.add(launchers); metalMeshes.push(launchers); draws += 2
    for (const m of rings!.meshes) { m.renderOrder = 10; ship.add(m) }
    rings!.place(launcherMatrix(null, 1), launcherMatrix(null, -1))
    if (flash) { for (const m of flash.meshes) { m.renderOrder = 12; ship.add(m) } flash.place(launcherMatrix(null, 1), launcherMatrix(null, -1)) }
  }
  const dock = (pod: boolean): void => {
    if (lite || pod === docked) return
    docked = pod
    const l = brawlerLaunchers(null, pod, !!missiles)
    launcherGeo?.dispose(); launcherGeo = l.launchers.geometry(); launchers.geometry = launcherGeo
    if (launcherLights) { ship.remove(launcherLights.mesh); launcherLights.dispose() }
    launcherLights = buildBrawlerLights(l.launcherLights, { direct: opts.direct, probe: opts.probe })
    launcherLights.mesh.renderOrder = 10; ship.add(launcherLights.mesh)
  }
  dock(seatPod.docked)
  undo.push(() => { launcherGeo?.dispose(); launcherLights?.dispose(); rings?.dispose(); flash?.dispose(); missiles?.dispose() })

  const fire = buildBrawlerFire(lite, opts.probe)
  fire.mesh.renderOrder = 13; ship.add(fire.mesh); draws++; triangles += fire.triangles
  undo.push(() => fire.dispose())

  const mine: BrawlerFlight = { on: false, power: 0, burn: 0 }
  const own = (): BrawlerFlight => {
    const cruise = opts.cruise && opts.cruise > 0 ? opts.cruise : shipFlight.top * 0.6
    mine.on = shipFlight.seated
    mine.power = cruise > 0 ? Math.min(1, Math.max(0, shipFlight.asked) / cruise) : 0
    mine.step = shipFlight.step
    mine.speed = shipFlight.top > 0 ? Math.min(1, Math.max(0, shipFlight.speed) / shipFlight.top) : 0
    mine.burn = shipFlight.burn
    mine.strafe = shipFlight.strafe
    mine.brake = shipFlight.top > 0 ? Math.min(1, Math.max(0, ((Math.abs(shipFlight.speed) - Math.abs(shipFlight.asked)) / shipFlight.top) * 4)) : 0
    mine.pod = seatPod.docked; mine.salvage = seatPod.salvage; mine.firedLeft = seatPod.left; mine.firedRight = seatPod.right; mine.gun = gunFlash(typeof performance !== 'undefined' ? performance.now() : 0)
    return mine
  }
  const flight = opts.flight ?? own
  let last = 0, still = lessMotion(), asked = 0, frames = 0
  const plain: Material[] = []
  undo.push(() => { for (const m of plain) m.dispose() })
  const wear = (m: Material): void => { for (const x of metalMeshes) x.material = m }
  const toSimple = (): void => {
    simple = true
    const old = metal
    metal = brawlerMetal({ simple: true, direct: opts.direct }); wear(metal.material); old.dispose()
    if (glassMesh && glassMetal) { const was = glassMetal; glassMetal = skiffGlass({ simple: true, direct: opts.direct }); glassMesh.material = glassMetal.material; was.dispose() }
  }
  const net = outsideNet({
    name: 'brawler', lite, solid, metal: () => metal.material, simple: () => simple, toSimple, wear, plain, fire: fire.mesh,
    glass: () => (glassMesh && glassMetal ? { mesh: glassMesh, material: glassMetal.material } : null),
    lights: () => [...lights, ...(launcherLights ? [launcherLights] : [])].map((l) => l.mesh),
  })
  fire.mesh.onBeforeRender = (renderer: WebGLRenderer) => {
    if (frames < 240) { frames++; net(renderer) }
    if (!lite && !opts.direct) skiffCheck(renderer)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
    if (last && dt <= 0) return
    last = now
    if (now - asked > 2000) { asked = now; still = lessMotion() }
    if (!simple && !opts.quality && !opts.direct && skiffStruggles(dt, 'full')) {
      if (solid.material === metal.material) toSimple(); else simple = true
      skiffState.outside = solid.material === metal.material ? 'simple' : 'plain'
    }
    const f = flight()
    dock(!!f.pod)
    fire.update(f, dt, still)
    for (const l of lights) l.update(f, dt, still)
    launcherLights?.update(f, dt, still)
    rings?.update(f.pod ? f.salvage ?? 0 : 0, (f.firedLeft ?? 0) + (f.firedRight ?? 0), dt, still)
    flash?.update(now)
    if (missiles) { if (!opts.flight) stepRack(now, seatPod.docked ? seatPod.missiles : 0); missiles.update(now, !!f.pod, !opts.flight) }
    metal.uniforms.uLit.value = f.on ? 1 : 0.6
    // Only the ship you fly has your gun's turn; another's stands still.
    if (!opts.flight) {
      turnGun(now)
      if (!still) spin.rotation.z = seatGun.angle
    }
  }
  // Coming and going (look/outsideKit.ts shipFade); the rings go with the glass.
  const fade = shipFade(
    () => ({ hullish: [solid.material as Material, ...lights.map((l) => l.mesh.material as Material), ...(launcherLights ? [launcherLights.mesh.material as Material] : [])], fire: fire.mesh.material as Material, glass: glassMesh }),
    (o) => { if (rings && o < 0.5) for (const m of rings.meshes) m.visible = false; if (flash && o < 0.5) for (const m of flash.meshes) m.visible = false; if (missiles && o < 0.5) for (const m of missiles.meshes) m.visible = false },
  )
  return { object, fade, dispose: () => { for (const u of undo) u() }, stats: { draws, triangles } }
}
