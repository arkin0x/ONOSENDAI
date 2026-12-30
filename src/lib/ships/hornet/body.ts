/**
 * body.ts - the Cyber Hornet built for the game, in a chunk of its own (data.ts loadHornet fetches it once it is
 * wanted). The approved model (model.ts) in the bike's colour (palette.ts), lit by a studio of its own drawn into a
 * cube (the study's softboxes, no renderer needed: three turns it into the light it reflects), its fans built folded to
 * open in eight steps and swapped with the speed.
 *
 * | Built | What |
 * |---|---|
 * | `group` | the bike in its own space: nose -Z, up +Y, ground y = 0, a unit a gibson at scale 1 |
 * | `eye` | where the rider's eye is in it |
 * | `fans(open)` | open the heat sink fans, 0 folded to 1 full (a little past either end as they settle): moved, never built again |
 * | `glass` | its see-through parts (the tyres and the screen), hidden from the seat |
 */

import { CanvasTexture, CubeTexture, Group, Material, Mesh, SRGBColorSpace, type MeshBasicMaterial, type MeshStandardMaterial, type Object3D } from 'three'
import { buildIgnition, buildVisor } from './visor'
import { crucible, fanRig, materials4 } from './model'
import type { HornetColour } from './palette'

/**
 * The game's light against the study's: its sky is the scene's and its bloom is the game's, which lift a bright
 * reflection and a hot light far more than the study's lens did. Reflections and glows are taken down so the bike
 * reads as the study's polished black with its lights, not a white glare.
 */
export const GAME_ENV = 0.4
export const GAME_GLOW = 0.5


export interface HornetBody {
  group: Group
  eye: readonly [number, number, number]
  tailZ: number
  /** The rear tyre's half width, for the trail. */
  trackHalf: number
  fans(open: number): void
  /** The tyres turned `turns` (whole turns, forward), smeared round past `smear` 0..1 when too fast to see. */
  wheels(turns: number, smear: number): void
  glass: Mesh[]
  materials: Material[]
  /** From the saddle (`seat`): the ignition's moving parts (visor.ts), for the start on getting on. */
  ignition: SeatIgnition | null
  dispose(): void
}

/** The ignition's moving parts: the key (turns about its blade), the tag's swing, the button's cap, its light. */
export interface SeatIgnition { key: Object3D; swing: Object3D; cap: Object3D; capMat: MeshStandardMaterial; halo: Object3D; haloMat: MeshBasicMaterial }

export interface HornetLogo { canvas: HTMLCanvasElement; aspect: number }

let studio: CubeTexture | null = null
/**
 * The study's studio as a cube: dark all round, an overhead softbox nose to tail, a long strip down each side at the
 * bike's height and a rim light behind. Drawn once.
 */
export function studioCube(): CubeTexture {
  if (studio) return studio
  const S = 128
  const face = (draw: (x: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
    const c = document.createElement('canvas')
    c.width = c.height = S
    const x = c.getContext('2d')!
    x.fillStyle = '#060608'
    x.fillRect(0, 0, S, S)
    draw(x)
    return c
  }
  const glow = (x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, v: number): void => {
    const c = Math.round(255 * Math.min(1, v))
    x.fillStyle = `rgb(${c},${c},${Math.min(255, c + 8)})`
    x.fillRect(a * S, b * S, w * S, h * S)
  }
  // +X, -X, +Y, -Y, +Z, -Z, as three wants them.
  const side = (x: CanvasRenderingContext2D): void => { glow(x, 0, 0.42, 1, 0.07, 1); glow(x, 0, 0.3, 1, 0.025, 0.7); glow(x, 0.2, 0, 0.6, 0.1, 0.55) }
  const faces = [
    face(side),
    face(side),
    face((x) => { glow(x, 0.32, 0.05, 0.36, 0.9, 1); glow(x, 0.08, 0.05, 0.08, 0.9, 0.62); glow(x, 0.84, 0.05, 0.08, 0.9, 0.62) }),
    face((x) => { x.fillStyle = '#0c0d0f'; x.fillRect(0, 0, S, S) }),
    face((x) => { glow(x, 0.2, 0.35, 0.6, 0.12, 0.95); glow(x, 0, 0.4, 1, 0.04, 0.6) }),
    face((x) => { glow(x, 0.3, 0.3, 0.4, 0.2, 0.5); glow(x, 0, 0.4, 1, 0.04, 0.6) }),
  ]
  studio = new CubeTexture(faces)
  studio.colorSpace = SRGBColorSpace
  studio.needsUpdate = true
  return studio
}

const meshesOf = (o: Object3D): Mesh[] => {
  const out: Mesh[] = []
  o.traverse((c) => { if ((c as Mesh).isMesh) out.push(c as Mesh) })
  return out
}

/** Build the bike in `colour`. `lite`: no fans and no logo, for the light ship. */
export function buildHornetBody(colour: HornetColour, opts: { logo?: HornetLogo | null; lite?: boolean; seat?: boolean } = {}): HornetBody {
  const col = { main: colour.main, accent: colour.accent, chrome: colour.chrome, two: colour.accent ?? colour.main }
  const mats = materials4(studioCube(), col, true)
  const built = crucible(mats, col, { open: 0, logo: opts.logo ?? null, fans: false, seat: !!opts.seat })
  const group: Group = built.group
  const body: Group = group.children[0] as Group
  // From the saddle: the visor in the canopy's place (visor.ts; owner's pick, 2026-12-31).
  const visor = opts.seat ? buildVisor(mats, col) : null
  if (visor) body.add(visor.group)
  // Outside: the same key and button on the tank, under the canopy (owner, 2026-12-31: small but legible).
  else body.add(buildIgnition(mats).group)
  // The fans, built once and moved (model.ts fanRig): no step of their own, so they open and fold as smoothly as asked.
  const rig = opts.lite ? null : fanRig(mats)
  if (rig) for (const f of rig.fans as Object3D[]) body.add(f)
  let shown = NaN
  const fans = (open: number): void => {
    if (!rig) return
    const o = Number.isFinite(open) ? Math.min(1.06, Math.max(-0.02, open)) : 0
    if (o === shown) return
    rig.set(o)
    shown = o
  }
  const glass = meshesOf(group).filter((m) => m.name === 'tyre' || m.name === 'glass')
  // The tyres turn by their pictures going round them (model.ts glassTyreTex, wrapped along u): no mesh moves.
  const tyreTex = (mats as { tyreTex?: unknown }).tyreTex as { sharp: Record<string, CanvasTexture>; smear: Record<string, CanvasTexture> } | undefined
  const tyreMat = mats.tyre as MeshStandardMaterial & { metalnessMap?: CanvasTexture | null }
  const bumpAt = tyreMat?.bumpScale ?? 0
  let smeared = false
  const wheels = (turns: number, smear: number): void => {
    if (!tyreTex || !tyreMat) return
    const u = -(((turns % 1) + 1) % 1)
    for (const set of [tyreTex.sharp, tyreTex.smear]) for (const t of Object.values(set)) t.offset.x = u
    const on = smear >= 0.5
    if (on !== smeared) {
      smeared = on
      const set = on ? tyreTex.smear : tyreTex.sharp
      if (tyreMat.map) tyreMat.map = set.map
      if (tyreMat.bumpMap) tyreMat.bumpMap = set.bump
      if (tyreMat.emissiveMap) tyreMat.emissiveMap = set.glow
      if (tyreMat.metalnessMap) tyreMat.metalnessMap = set.metal
    }
    tyreMat.bumpScale = bumpAt * (1 - 0.8 * Math.max(0, Math.min(1, smear)))
  }
  const materials = new Set<Material>()
  const toned = new WeakSet<Material>()
  const tone = (root: Object3D): void => {
    for (const m of meshesOf(root)) for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
      materials.add(x)
      if (toned.has(x)) continue
      toned.add(x)
      const lit = x as MeshStandardMaterial
      if (lit.isMeshStandardMaterial) { lit.envMapIntensity *= GAME_ENV; lit.emissiveIntensity *= GAME_GLOW }
      else if ((x as MeshBasicMaterial).isMeshBasicMaterial) (x as MeshBasicMaterial).color.multiplyScalar(GAME_GLOW)
    }
  }
  tone(group)
  fans(0)
  return {
    group,
    eye: built.eye as [number, number, number],
    tailZ: built.tailZ,
    trackHalf: 0.29,
    fans,
    wheels,
    glass,
    ignition: (visor?.ignition ?? null) as SeatIgnition | null,
    get materials() { return [...materials] },
    dispose() {
      const textures = new Set<CanvasTexture>()
      group.traverse((c) => {
        const m = c as Mesh
        if (!m.isMesh) return
        m.geometry.dispose()
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
          for (const v of Object.values(x)) if (v && (v as CanvasTexture).isTexture && v !== studio) textures.add(v as CanvasTexture)
          for (const u of Object.values((x as { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {})) if (u?.value && (u.value as CanvasTexture).isTexture) textures.add(u.value as CanvasTexture)
          x.dispose()
        }
      })
      for (const t of textures) t.dispose()
    },
  }
}
