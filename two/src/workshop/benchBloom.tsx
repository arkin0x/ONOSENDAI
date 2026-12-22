/**
 * benchBloom.tsx - the world's bloom on the bench, while LOOK is up
 * (benchLook.tsx).
 *
 * The world's own pass, not a copy of its numbers: WorldBloom
 * (scene/worldBloom.tsx: the bloom blind to the shard faces' tag, then the
 * tag made opaque for the canvas) in a composer set up as the world's is (a stencil for the tag,
 * colour-only resolves, the page's one sample count). The composer also draws as
 * the world does in ways a bare canvas does not: no tone curve, and the
 * frame encoded to the screen's colour space at the end, which is where the
 * vertex discs get their brightness out there.
 *
 * Cost: mounted only in LOOK, so the editing tools draw exactly as before
 * and keep no buffers for it. The bench draws on demand, so a still LOOK
 * costs nothing; an orbit or a moving shard pays the world's bloom for each
 * frame it draws. The composer and its passes are disposed when LOOK goes:
 * the wrapper (@react-three/postprocessing 2.16) disposes neither itself.
 *
 * In a held view (the Genesis shard in hand, scene/heldStage.tsx) the canvas is shared with every held thing, so the
 * composer does not draw on its own each frame: it hands its draw to the view (useHeldDraw), drawn only while that
 * view shows, exactly as the wrapper draws (autoClear on, no tone curve), its buffers sized again first if the shared
 * canvas was sized for another view meanwhile.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { EffectComposer } from '@react-three/postprocessing'
import type { EffectComposer as PostComposer } from 'postprocessing'
import { NoToneMapping, Vector2 } from 'three'
import { useThree } from '@react-three/fiber'
import { useHeldDraw, useHeldViewEntry } from '../scene/heldStage'
import { WorldBloom, resolveColourOnly } from '../scene/worldBloom'
import { COMPOSER_SAMPLES, useComposerBufferType } from '../scene/composerBudget'

export function BenchBloom(): JSX.Element {
  const composer = useRef<PostComposer | null>(null)
  const hold = useCallback((c: PostComposer | null) => {
    resolveColourOnly(c)
    if (c) composer.current = c
  }, [])
  // Made once: the wrapper rebuilds its passes whenever its children are a new element (Scene.tsx).
  const bloom = useMemo(() => <WorldBloom />, [])
  const bufferType = useComposerBufferType()
  const held = useHeldViewEntry() !== null
  const gl = useThree((s) => s.gl)
  const draw = useMemo(() => {
    if (!held) return null
    const at = new Vector2(), css = new Vector2()
    return (delta: number): void => {
      const c = composer.current
      if (!c) return
      // Its buffers are the drawing buffer's size (postprocessing sizes them so); sized again at the canvas's own size.
      gl.getDrawingBufferSize(at)
      if (c.inputBuffer.width !== at.x || c.inputBuffer.height !== at.y) { gl.getSize(css); c.setSize(css.x, css.y) }
      const tone = gl.toneMapping, clear = gl.autoClear
      gl.toneMapping = NoToneMapping
      gl.autoClear = true
      c.render(delta)
      gl.toneMapping = tone
      gl.autoClear = clear
    }
  }, [held, gl])
  useHeldDraw(draw)
  useEffect(() => {
    // The passes as built (the wrapper adds them in its layout effect, before this
    // runs); on unmount it takes its effect passes off again without disposing them.
    // The bench's camera and scene never change, so the wrapper never builds again.
    const c = composer.current
    const passes = c ? [...c.passes] : []
    return () => {
      // Those it took off; the composer disposes what it still holds (its scene pass)
      // and its buffers. The Bloom effect is disposed twice (its pass, then R3F as it
      // unmounts the element), harmless in three: the first removes the listeners.
      // It also disposes postprocessing's one fullscreen triangle, shared with the
      // world's composer on the other canvas, which uploads it again on its next frame.
      if (c) for (const p of passes) if (!c.passes.includes(p)) p.dispose()
      c?.dispose()
      composer.current = null
    }
  }, [])
  return (
    <EffectComposer ref={hold} enabled={!held} stencilBuffer multisampling={COMPOSER_SAMPLES} frameBufferType={bufferType}>
      {bloom}
    </EffectComposer>
  )
}
