/**
 * WildLens.tsx - the lens round a wild gravity well (WILD-WELLS-PLAN.md §3), behind `?wildwells=1`: the picture behind
 * the core bent round it, stars and nebulas alike, with a dark ring of nothing hugging the core where what would be
 * seen lies behind the core itself.
 *
 * A pass of its own before the bloom, over the finished picture: each pixel near a well (out to about seven core
 * radii) shows the pixel a point lens would bring it from, offset * (1 - (1.7 r_c)^2 / r^2) from the centre. Only what
 * lies behind the well is moved, and only from what lies behind it (the depth says), so blocks, shards and you in
 * front of it never bend. It moves pixels and adds no light, their bloom tags with them, and it fades to the plain
 * picture at its edge, so there is no border. Up to four wells at once, the largest on screen; with none on screen
 * the pass is switched off and costs nothing.
 *
 * Every number is guarded (BUILDER-RULES "black squares"): no pow, every division and sqrt kept off zero, the colour
 * clamped.
 */

import { useContext, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BlendFunction, Effect, EffectAttribute, type Pass } from 'postprocessing'
import { EffectComposerContext } from '@react-three/postprocessing'
import { Uniform, Vector2, Vector4 } from 'three'
import { strongestLenses, type LensSlot } from './wildLensRegistry'

/** The most wells bent at once. */
export const LENSES = 4
/** The Einstein ring's radius, in core radii, and where the bending has faded to nothing, in Einstein radii. */
export const EINSTEIN = 1.7
export const FADE_FROM = 2.6
export const FADE_TO = 4

const FRAGMENT = `
uniform vec4 uLens[${LENSES}];
uniform vec2 uDepth[${LENSES}];
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec2 src = uv;
  float dark = 0.0;
  float moved = 0.0;
  float here = -getViewZ(depth);
  for (int i = 0; i < ${LENSES}; i++) {
    vec4 L = uLens[i];
    if (L.w <= 0.0) continue;
    // Only what lies behind the well's front moves.
    if (here < uDepth[i].x - uDepth[i].y) continue;
    vec2 off = (uv - L.xy) * vec2(aspect, 1.0);
    float r = length(off);
    float rc = max(L.z, 1e-6);
    float thE = ${EINSTEIN.toFixed(2)} * rc;
    if (r < rc || r > ${FADE_TO.toFixed(1)} * thE) continue;
    float w = (1.0 - smoothstep(${FADE_FROM.toFixed(1)} * thE, ${FADE_TO.toFixed(1)} * thE, r)) * L.w;
    float f = 1.0 - (thE * thE) / max(r * r, 1e-10);
    vec2 s = L.xy + (off * f) / vec2(max(aspect, 1e-6), 1.0);
    // Behind the core itself: nothing comes from there.
    float sr = abs(f) * r;
    float occl = 1.0 - smoothstep(rc, rc * 1.12, sr);
    // A source in front of the well, or off the screen, gives nothing: the plain picture there.
    vec2 sc = clamp(s, vec2(0.0), vec2(1.0));
    float edge = step(abs(s.x - sc.x) + abs(s.y - sc.y), 0.0);
    float there = -getViewZ(readDepth(sc));
    float behind = step(uDepth[i].x - uDepth[i].y, there);
    float k = w * edge * behind;
    src = mix(src, sc, k);
    moved = max(moved, k);
    dark = max(dark, occl * w);
  }
  if (moved <= 0.0 && dark <= 0.0) { outputColor = inputColor; return; }
  vec4 c = moved > 0.0 ? texture2D(inputBuffer, src) : inputColor;
  c.rgb = clamp(c.rgb * (1.0 - clamp(dark, 0.0, 1.0)), 0.0, 64.0);
  outputColor = c;
}`

class LensEffect extends Effect {
  constructor() {
    super('WildWellLens', FRAGMENT, {
      // Reads the picture at other points and its depth: a pass of its own.
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      blendFunction: BlendFunction.SET,
      uniforms: new Map<string, Uniform>([
        ['uLens', new Uniform(Array.from({ length: LENSES }, () => new Vector4()))],
        ['uDepth', new Uniform(Array.from({ length: LENSES }, () => new Vector2()))],
      ]),
    })
  }
}

/** The lens's pass: on only while a wild well is on screen. Mounted only with the switch on (scene/Scene.tsx). */
export function WildLens(): JSX.Element {
  const effect = useMemo(() => new LensEffect(), [])
  const composer = useContext(EffectComposerContext)?.composer
  const picked = useMemo<LensSlot[]>(() => [], [])
  useFrame(() => {
    const n = strongestLenses(picked, LENSES)
    const lens = effect.uniforms.get('uLens')!.value as Vector4[]
    const depth = effect.uniforms.get('uDepth')!.value as Vector2[]
    for (let i = 0; i < LENSES; i++) {
      const s = i < n ? picked[i] : null
      if (s) { lens[i].set(s.x, s.y, s.r, Math.min(1, s.strength)); depth[i].x = s.dist; depth[i].y = s.reach }
      else lens[i].w = 0
    }
    // Its pass only while something bends: found again each frame, so a rebuilt composer is set right too.
    const passes = composer?.passes as Pass[] | undefined
    const pass = passes?.find((p) => (p as unknown as { effects?: Effect[] }).effects?.includes(effect))
    if (pass && pass.enabled !== n > 0) pass.enabled = n > 0
  })
  return <primitive object={effect} />
}
