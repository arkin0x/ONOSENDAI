/**
 * MelodyLight.tsx: a note's own light on the chest or door it is played at,
 * rising at once and dying away with the glass. Drawn inside the look's frame
 * (scene/LookMark), so it is the chest's size at any zoom. One sprite, written
 * each frame from store/melodyLight.ts: a note never re-renders the scene.
 *
 * It stays out of the bloom (scene/worldBloom.tsx), which starts at a hard line
 * of brightness: a wide light that fades slowly showed a disc's edge where it
 * crossed the line. So it writes an alpha too faint for the bloom to look at,
 * yet not none: none means a shard's face, made solid at the end, and that put
 * a black ring round the light.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AddEquation, CanvasTexture, Color, ConstantAlphaFactor, CustomBlending, OneFactor, SRGBColorSpace, SrcAlphaFactor, type Sprite, type SpriteMaterial, type Texture } from 'three'
import { noteHue } from '../lib/melody/keys'
import { useMelody } from '../store/useMelody'
import { noteLight } from '../store/melodyLight'
import { lockStands } from './lockFrame'

/** How long a note's light lasts, ms: about the glass tone's own length. */
export const LIGHT_MS = 900

/** Times the light's own opacity, always under the 0.0005 of alpha where the bloom begins to look. */
const FAINT = 0.0005

/** How bright, 0 to 1, this long after a note. */
export function lightLevel(elapsed: number): number {
  if (elapsed < 0 || elapsed >= LIGHT_MS) return 0
  const left = 1 - elapsed / LIGHT_MS
  return left * left
}

/** How much light at `r`, 0 at the middle to 1 at the rim: flat at both ends, so neither shows. */
export function falloff(r: number): number {
  const left = 1 - Math.min(1, Math.max(0, r)) ** 2
  return left * left * left
}

let soft: Texture | null | undefined

/** The light's own round picture. lib/glow.ts is for small points: at this size its bends show as rings. */
function softTexture(): Texture | null {
  if (soft !== undefined) return soft
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return (soft = null)
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  for (let i = 0; i <= 24; i++) g.addColorStop(i / 24, `rgba(255,255,255,${falloff(i / 24).toFixed(4)})`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  soft = new CanvasTexture(canvas)
  soft.colorSpace = SRGBColorSpace
  return soft
}

/** `foot` and `head`: how low and how high it reaches while it is shut. */
export function MelodyLight({ id, foot, head }: { id: string; foot: number; head: number }): JSX.Element | null {
  const on = useMelody((s) => s.at?.id === id)
  return on ? <Light id={id} foot={foot} head={head} /> : null
}

function Light({ id, foot, head }: { id: string; foot: number; head: number }): JSX.Element {
  const sprite = useRef<Sprite>(null)
  const map = useMemo(() => softTexture() ?? undefined, [])
  const colour = useMemo(() => new Color(), [])
  useFrame(() => {
    const s = sprite.current
    if (!s) return
    if (s.parent) lockStands(s.parent, foot, head)
    const l = noteLight()
    const level = l && l.id === id ? lightLevel(performance.now() - l.at) : 0
    s.visible = level > 0
    if (!l || level <= 0) return
    const m = s.material as SpriteMaterial
    m.color.copy(colour.setHSL(noteHue(l.midi) / 360, 0.95, 0.62))
    m.opacity = 0.6 * level
    const size = 2.1 + 0.5 * (1 - level)
    s.scale.set(size, size, 1)
  })
  return (
    <sprite ref={sprite} position={[0, 0.5, 0]} visible={false} raycast={() => null}>
      <spriteMaterial
        map={map} transparent depthWrite={false} toneMapped={false}
        blending={CustomBlending} blendEquation={AddEquation} blendSrc={SrcAlphaFactor} blendDst={OneFactor}
        blendSrcAlpha={ConstantAlphaFactor} blendDstAlpha={OneFactor} blendAlpha={FAINT}
      />
    </sprite>
  )
}
