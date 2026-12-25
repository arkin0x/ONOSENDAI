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
import { spriteCss } from './spriteLook'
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

export function SpriteArt({ sprite: s, watched = false }: { sprite: Sprite | GoneSprite; watched?: boolean }): JSX.Element {
  const colour = spriteCss(s.side, s.hardness, s.hue)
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
          {artLights(s).map((l, i) => (
            <g key={i}>
              <circle className="codex-sprite__halo" cx={l.x} cy={l.y} r={l.r * 3.4} />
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
