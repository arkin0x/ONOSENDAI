/**
 * MelodyLight.tsx: a note's own light on the chest or door it is played at,
 * rising at once and dying away with the glass. Drawn inside the look's frame
 * (scene/LookMark), so it is the chest's size at any zoom. One sprite, written
 * each frame from store/melodyLight.ts: a note never re-renders the scene.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, Color, type Sprite, type SpriteMaterial } from 'three'
import { glowTexture } from '../lib/glow'
import { noteHue } from '../lib/melody/keys'
import { useMelody } from '../store/useMelody'
import { noteLight } from '../store/melodyLight'

/** How long a note's light lasts, ms: about the glass tone's own length. */
export const LIGHT_MS = 900

/** How bright, 0 to 1, this long after a note. */
export function lightLevel(elapsed: number): number {
  if (elapsed < 0 || elapsed >= LIGHT_MS) return 0
  const left = 1 - elapsed / LIGHT_MS
  return left * left
}

export function MelodyLight({ id }: { id: string }): JSX.Element | null {
  const on = useMelody((s) => s.at?.id === id)
  return on ? <Light id={id} /> : null
}

function Light({ id }: { id: string }): JSX.Element {
  const sprite = useRef<Sprite>(null)
  const map = useMemo(() => glowTexture() ?? undefined, [])
  const colour = useMemo(() => new Color(), [])
  useFrame(() => {
    const s = sprite.current
    if (!s) return
    const l = noteLight()
    const level = l && l.id === id ? lightLevel(performance.now() - l.at) : 0
    s.visible = level > 0
    if (!l || level <= 0) return
    const m = s.material as SpriteMaterial
    m.color.copy(colour.setHSL(noteHue(l.midi) / 360, 0.95, 0.62))
    m.opacity = 0.34 * level
    const size = 2.1 + 0.5 * (1 - level)
    s.scale.set(size, size, 1)
  })
  return (
    <sprite ref={sprite} position={[0, 0.5, 0]} visible={false} raycast={() => null}>
      <spriteMaterial map={map} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} />
    </sprite>
  )
}
