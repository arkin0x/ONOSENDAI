/**
 * mossVinePath.ts - the vines round the GRAVITY button while Mossweave has you (hud/MossVines.tsx; the owner, after
 * his phone test: "little green vines growing around the edge of the gravity button"). Pure geometry, in the
 * button's own pixels: two fine tendrils that start together at the bottom left and run opposite ways round the
 * inside of the button's edge, a round button's circle or the house chamfer's cut corners (top left and bottom
 * right, hud/ui/chamfer.css), to meet at the far side; each sways a little as it goes, and carries small pointed
 * leaves turned inward. The same button always grows the same vines.
 */

export interface VineLeaf {
  /** Where it springs from the tendril, and which way it points, in degrees. */
  x: number
  y: number
  turn: number
  /** How long it is, px. */
  size: number
  /** When it opens, 0 (as the tendril starts) to 1 (as it ends): the tendril reaches it then. */
  at: number
}

export interface Vines {
  /** Each tendril as an SVG path, drawn from its root to its tip. */
  stems: string[]
  leaves: VineLeaf[]
}

/** How far inside the button's edge a tendril runs, and how far it sways either side of that, px. */
const INSET = 3.2
const SWAY = 1.1
/** One sway every this many px, and a leaf about every this many. */
const WAVE = 17
const LEAF_EVERY = 12

type P = [number, number]

/** The button's edge moved in by `inset`, as a closed run of corners starting at the bottom left and going clockwise (up the left side first). */
function outline(w: number, h: number, round: boolean, cut: number, inset: number): P[] {
  if (round) {
    const r = Math.max(1, Math.min(w, h) / 2 - inset), n = 72, out: P[] = []
    // From the bottom left (225 degrees on a screen, y down), clockwise.
    for (let i = 0; i < n; i++) { const a = (Math.PI * 3) / 4 + (i / n) * Math.PI * 2; out.push([w / 2 + r * Math.cos(a), h / 2 + r * Math.sin(a)]) }
    return out
  }
  // A cut moved in square to itself keeps its 45 degrees: its ends move by inset * (sqrt 2 - 1) along each side.
  const c = Math.max(0, Math.min(cut, w / 2, h / 2)) + inset * (Math.SQRT2 - 1)
  const l = inset, t = inset, r = w - inset, b = h - inset
  return [[l, b], [l, t + c - inset], [l + c - inset, t], [r, t], [r, b - c + inset], [r - c + inset, b]]
}

/** Points every `step` px along the closed run `pts`, each with the unit way it is going. */
function walkRound(pts: P[], step: number): { at: P; way: P }[] {
  const out: { at: P; way: P }[] = []
  let over = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
    if (len === 0) continue
    const way: P = [dx / len, dy / len]
    let d = over
    for (; d < len; d += step) out.push({ at: [a[0] + way[0] * d, a[1] + way[1] * d], way })
    over = d - len
  }
  return out
}

const f = (n: number): string => (Math.round(n * 100) / 100).toString()

/**
 * The vines for a button `w` by `h` px: `round` for a round one, else the chamfer with corners cut `cut` px.
 * Two tendrils, each a little over half way round, so their tips pass each other at the top right.
 */
export function vineAround(w: number, h: number, round: boolean, cut = 6): Vines {
  const ring = walkRound(outline(w, h, round, cut, INSET), 1.5)
  const n = ring.length
  const stems: string[] = []
  const leaves: VineLeaf[] = []
  if (n < 8) return { stems, leaves }
  const size = Math.max(3.6, Math.min(7.5, Math.min(w, h) * 0.085 + 2))
  const reach = Math.floor(n * 0.53)
  for (const dir of [1, -1] as const) {
    let d = ''
    let next = LEAF_EVERY * (dir > 0 ? 0.55 : 0.95)
    let side: number = dir
    for (let k = 0; k <= reach; k++) {
      const p = ring[(((dir > 0 ? k : -k) % n) + n) % n]
      const along = k * 1.5
      // Inward is to the right of the way round (clockwise on a screen): the sway moves the tendril in and out a little, and it thins to its tip.
      const inx = -p.way[1], iny = p.way[0]
      const sway = SWAY * Math.sin((along / WAVE) * Math.PI * 2 + (dir > 0 ? 0 : 1.9)) * Math.min(1, k / 6)
      const x = p.at[0] + inx * sway, y = p.at[1] + iny * sway
      d += `${k === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`
      if (along >= next && k < reach - 3) {
        // A leaf: along the way the tendril grows, turned inward, each the other way a little from the last.
        const grow = Math.atan2(p.way[1] * dir, p.way[0] * dir)
        const inward = Math.atan2(iny, inx)
        let turn = inward - grow
        while (turn > Math.PI) turn -= Math.PI * 2
        while (turn < -Math.PI) turn += Math.PI * 2
        const lean = side > 0 ? 0.42 : 0.7
        leaves.push({ x, y, turn: ((grow + turn * lean) * 180) / Math.PI, size: size * (side > 0 ? 1 : 0.8) * (1 - 0.35 * (k / reach)), at: k / reach })
        side = -side
        next += LEAF_EVERY * (side > 0 ? 1.15 : 0.85)
      }
    }
    stems.push(d)
  }
  return { stems, leaves }
}

/** A leaf `size` px long from its stalk at the origin, pointing along +x: a fine point, widest a third of the way out. */
export function leafPath(size: number): string {
  const l = size, wd = size * 0.24
  return `M0 0C${f(l * 0.2)} ${f(-wd)} ${f(l * 0.55)} ${f(-wd)} ${f(l)} 0C${f(l * 0.55)} ${f(wd * 0.8)} ${f(l * 0.2)} ${f(wd * 0.8)} 0 0Z`
}
