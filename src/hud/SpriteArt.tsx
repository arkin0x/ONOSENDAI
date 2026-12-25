/**
 * SpriteArt.tsx - a sprite's picture, inside the shared 80px chamfered frame (hud/ui/Chamfer.tsx), drawn by hand from
 * its genome with no file to fetch, as every CODEX picture is (hud/CodexArt.tsx).
 *
 * A sprite is its lights (DECK-0011 §3.5, §6): as many points as it has, 1 to 21, in its own colour (hud/spriteLook.ts
 * spriteCss, the scene's), a resident's spread wider the larger its class and a traveller's all alike (its class is its
 * speed, never its size), each where its genome puts it, so the same sprite is the
 * same picture everywhere. A sprite of a kind with a designed body is pictured as that body instead, a still of it drawn
 * by the scene's own shader (hud/bodySnapshot.ts), and as its lights until that is ready or where it cannot be drawn.
 * One that is gone (lib/sprites/gone.ts) is its lights gone dim, with the word across the foot of the frame. A watched one carries the binoculars in the frame's corner, where a pinned entry carries its pin.
 */

import { useEffect, useState, type CSSProperties } from 'react'
import { sha256 } from '@noble/hashes/sha2.js'
import { Binoculars } from 'lucide-react'
import type { GoneSprite } from '../lib/sprites/gone'
import type { Sprite } from '../lib/sprites/resident'
import { Chamfer } from './ui/Chamfer'
import { spriteCssOf } from './spriteLook'
import { StirCells, stirHead, type StirPlan } from '../lib/sprites/stirring'
import { bodySnapshot, snapshotDesign } from './bodySnapshot'

/** The picture's box, and its middle. */
const BOX = 52
const MID = BOX / 2
/** The golden angle: each light a turn of it on from the last, so any number of them fills the disc evenly. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

/** Every traveller's spread: one size, whatever its class. */
export const TRAVELLER_SPREAD = 15
/**
 * How far the lights spread from the middle: a homebody's are close. The first draft's classes ran to 15 and grew with
 * it, and a sprite that is gone keeps the picture it had.
 */
export const artSpread = (s: Pick<Sprite | GoneSprite, 'kind' | 'n'>): number =>
  s.kind === 'swarm' ? 20 : s.kind === 'wall' ? 18 : s.kind === 'trail' ? 12 : s.kind === 'traveller' ? TRAVELLER_SPREAD : 7 + (13 * (Math.min(15, Math.max(3, s.n)) - 3)) / 12

/** Where a sprite's lights sit in the picture: x, y and how large, from its genome alone. */
export function artLights(s: Pick<Sprite | GoneSprite, 'kind' | 'n' | 'lights' | 'digest' | 'boidSeed'>): Array<{ x: number; y: number; r: number }> {
  const spread = artSpread(s)
  const turn = ((s.boidSeed[0] << 8) | s.boidSeed[1]) / 65536 * Math.PI * 2
  const out: Array<{ x: number; y: number; r: number }> = []
  for (let i = 0; i < s.lights; i++) {
    const b = s.digest[(i + 8) % 32]
    const d = s.lights === 1 ? 0 : spread * Math.sqrt((i + 0.5) / s.lights)
    const a = turn + i * GOLDEN
    out.push({ x: MID + d * Math.cos(a), y: MID + d * Math.sin(a), r: 1 + (b & 3) * 0.22 })
  }
  return out
}

/**
 * A Stirring's picture (lib/sprites/stirring.ts): its lit gibsons at a moment of its crawl, seen from a little above
 * and to the side, the nearer ones larger, fitted to the box. Its own cells, so it is the same picture everywhere.
 */
export function stirArtLights(plan: StirPlan): Array<{ x: number; y: number; r: number }> {
  // Well into its way out, where the cluster is whole.
  const wall = Math.min(60, plan.ticks - 1) * plan.tickMs - plan.phaseMs + plan.tickMs * 0.5
  const cells = new StirCells(plan)
  const n = cells.at(wall)
  const head = stirHead(plan, wall)
  const pts: Array<{ x: number; y: number; d: number }> = []
  for (let i = 0; i < n; i++) {
    if (cells.light(i, wall) < 0.5) continue
    const dx = cells.xyz[i * 3] - head[0], dy = cells.xyz[i * 3 + 1] - head[1], dz = cells.xyz[i * 3 + 2] - head[2]
    // An oblique look: the way it crawls runs across the picture, depth leans up and to the left.
    pts.push({ x: dx - dz * 0.45, y: -dy + dz * 0.3, d: dz })
  }
  if (pts.length === 0) return [{ x: MID, y: MID, r: 1.2 }]
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y) }
  const k = Math.min(6, (BOX - 10) / Math.max(x1 - x0, y1 - y0, 1))
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2
  return pts.sort((a, b) => b.d - a.d).map((p) => ({ x: MID + (p.x - mx) * k, y: MID + (p.y - my) * k, r: Math.min(1.1, Math.max(0.5, 0.8 - p.d * 0.06)) }))
}

/** Where a sprite's lights sit in its picture: a Stirring's lit gibsons, any other's flock. */
const lightsOf = (s: Sprite | GoneSprite): Array<{ x: number; y: number; r: number }> =>
  s.kind === 'trail' ? stirArtLights(s.stir) : artLights(s)

export function SpriteArt({ sprite: s, watched = false }: { sprite: Sprite | GoneSprite; watched?: boolean }): JSX.Element {
  const colour = spriteCssOf(s)
  // Its body's still, drawn after the first paint so a CODEX full of tiles opens at once.
  const designed = s.kind !== 'gone' && snapshotDesign(s) !== undefined
  const [still, setStill] = useState<string | null>(null)
  useEffect(() => {
    if (!designed) { setStill(null); return }
    let live = true
    const t = setTimeout(() => { if (live) setStill(bodySnapshot(s)) }, 0)
    return () => { live = false; clearTimeout(t) }
    // s.id stands for the sprite: the same id is the same genome.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, designed])
  return (
    <Chamfer className={`codex-frame is-found${watched ? ' is-pinned' : ''}`}>
      <span className={`codex-art codex-art--sprite${s.kind === 'gone' ? ' is-gone' : ''}${still ? ' has-body' : ''}`} style={{ '--sprite': colour } as CSSProperties} data-colour={colour}>
        {still ? <img className="codex-sprite__body" src={still} width="58" height="58" alt="" aria-hidden /> : <svg viewBox={`0 0 ${BOX} ${BOX}`} width="58" height="58" aria-hidden>
          {lightsOf(s).map((l, i) => (
            <g key={i}>
              {/* A Stirring's lights are small dots, each on its own gibson: a tighter halo, so they stay apart. */}
              <circle className="codex-sprite__halo" cx={l.x} cy={l.y} r={l.r * (s.kind === 'trail' ? 2.2 : 3.4)} />
              <circle className="codex-sprite__light" cx={l.x} cy={l.y} r={l.r} />
            </g>
          ))}
        </svg>}
      </span>
      {s.kind === 'gone' && <span className="codex-frame__gone">GONE</span>}
      {watched && <span className="codex-frame__pin"><Binoculars size={11} strokeWidth={2.5} aria-hidden /></span>}
    </Chamfer>
  )
}

/** A silhouette's lights: always this many, so no unseen kind gives its look away. */
export const SILHOUETTE_LIGHTS = 8

/**
 * A kind not yet seen (lib/codexSprites.ts kindTiles): the CODEX's dark frame, and in it a dim shape of lights laid out
 * from the kind's id alone, the same every time, telling nothing of how the kind looks.
 */
export function KindSilhouette({ kindId }: { kindId: string }): JSX.Element {
  const digest = sha256(new TextEncoder().encode(kindId))
  const lights = artLights({ kind: 'traveller', n: 10, lights: SILHOUETTE_LIGHTS, digest, boidSeed: digest.subarray(20, 24) })
  return (
    <Chamfer className="codex-frame is-dark">
      <span className="codex-art codex-art--sprite is-dark">
        <svg viewBox={`0 0 ${BOX} ${BOX}`} width="58" height="58" aria-hidden>
          {lights.map((l, i) => <circle key={i} className="codex-sprite__shade" cx={l.x} cy={l.y} r={l.r * 1.6} />)}
        </svg>
      </span>
    </Chamfer>
  )
}
