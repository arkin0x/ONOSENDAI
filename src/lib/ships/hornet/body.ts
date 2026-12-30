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
 * | `fans(open)` | open the heat sink fans, 0 folded to 1 full; shown at the nearest of FAN_STEPS |
 * | `glass` | its see-through parts (the tyres and the screen), hidden from the seat |
 */

import { CanvasTexture, CubeTexture, Group, Material, Mesh, SRGBColorSpace, type MeshBasicMaterial, type MeshStandardMaterial, type Object3D } from 'three'
import { crucible, fanPair, materials4 } from './model'
import type { HornetColour } from './palette'

/**
 * The game's light against the study's: its sky is the scene's and its bloom is the game's, which lift a bright
 * reflection and a hot light far more than the study's lens did. Reflections and glows are taken down so the bike
 * reads as the study's polished black with its lights, not a white glare.
 */
export const GAME_ENV = 0.4
export const GAME_GLOW = 0.5

/** How many steps the fans open in, folded and full included. */
export const FAN_STEPS = 8

export interface HornetBody {
  group: Group
  eye: readonly [number, number, number]
  tailZ: number
  /** The rear tyre's half width, for the trail. */
  trackHalf: number
  fans(open: number): void
  glass: Mesh[]
  materials: Material[]
  dispose(): void
}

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
export function buildHornetBody(colour: HornetColour, opts: { logo?: HornetLogo | null; lite?: boolean } = {}): HornetBody {
  const col = { main: colour.main, accent: colour.accent, chrome: colour.chrome, two: colour.accent ?? colour.main }
  const mats = materials4(studioCube(), col, true)
  const built = crucible(mats, col, { open: 0, logo: opts.logo ?? null, fans: false })
  const group: Group = built.group
  const body: Group = group.children[0] as Group
  // The fans, folded to full in FAN_STEPS, each pair made when first wanted and kept.
  const fanSets = new Map<number, Object3D[]>()
  let shown = -1
  const fans = (open: number): void => {
    if (opts.lite) return
    const i = Math.round(Math.min(1, Math.max(0, Number.isFinite(open) ? open : 0)) * (FAN_STEPS - 1))
    if (i === shown) return
    if (shown >= 0) for (const f of fanSets.get(shown) ?? []) f.visible = false
    let set = fanSets.get(i)
    if (!set) {
      set = fanPair(mats, i / (FAN_STEPS - 1)) as Object3D[]
      for (const f of set) { body.add(f); tone(f) }
      fanSets.set(i, set)
    }
    for (const f of set) f.visible = true
    shown = i
  }
  const glass = meshesOf(group).filter((m) => m.name === 'tyre' || m.name === 'glass')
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
    glass,
    get materials() { return [...materials] },
    dispose() {
      const textures = new Set<CanvasTexture>()
      group.traverse((c) => {
        const m = c as Mesh
        if (!m.isMesh) return
        m.geometry.dispose()
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
          for (const v of Object.values(x)) if (v && (v as CanvasTexture).isTexture && v !== studio) textures.add(v as CanvasTexture)
          x.dispose()
        }
      })
      for (const t of textures) t.dispose()
    },
  }
}
