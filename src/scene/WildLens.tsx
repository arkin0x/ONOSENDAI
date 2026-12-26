/**
 * WildLens.tsx - the lens round a wild gravity well (WILD-WELLS-PLAN.md §3), behind `?wildwells=1`: the picture behind
 * the core bent round it, stars and nebulas alike, with a soft dark hugging the core where what would be seen lies
 * behind the core itself.
 *
 * A pass of its own before the bloom, over the finished picture: each pixel near a well (out to about four and a half core
 * radii) shows the pixel a point lens would bring it from, offset * (1 - (1.5 r_c)^2 / r^2) from the centre. Only what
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
import { Source, Uniform, Vector2, Vector4, type Texture, type WebGLRenderTarget } from 'three'
import { strongestLenses, type LensSlot } from './wildLensRegistry'

/** The most wells bent at once. */
export const LENSES = 4
/** The Einstein ring's radius, in core radii, and where the bending has faded to nothing, in Einstein radii. */
export const EINSTEIN = 1.5
export const FADE_FROM = 2.0
export const FADE_TO = 3
/** Light never comes from inside this many core radii of the centre, and how dark it is where it would. */
export const EDGE = 1.15
export const DIM = 0.6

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
    // Where the light would come from, from the centre: mirrored inside the Einstein ring, and never from behind the
    // core itself but from just past its edge, stretched and dimmed there (the soft dark round the core). Smooth
    // everywhere, so no seam shows at the ring.
    vec2 dir = off / max(r, 1e-6);
    float fr = abs(f) * r;
    float edgeR = rc * ${EDGE.toFixed(2)};
    dark = max(dark, (1.0 - smoothstep(0.0, 1.6 * edgeR, fr)) * ${DIM.toFixed(2)} * w);
    float sr = sqrt(fr * fr + edgeR * edgeR);
    vec2 s = L.xy + (dir * sr) / vec2(max(aspect, 1e-6), 1.0);
    // A source in front of the well, or off the screen, gives nothing: the plain picture there.
    vec2 sc = clamp(s, vec2(0.0), vec2(1.0));
    float edge = step(abs(s.x - sc.x) + abs(s.y - sc.y), 0.0);
    float there = -getViewZ(readDepth(sc));
    float behind = step(uDepth[i].x - uDepth[i].y, there);
    float k = w * edge * behind;
    src = mix(src, sc, k);
    moved = max(moved, k);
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

/** A new source of the same size, for a depth picture that shared one. */
const fresh = (t: Texture): Source => { const i = t.image as { width?: number; height?: number } | null; return new Source({ width: i?.width ?? 1, height: i?.height ?? 1 }) }

type Depths = { inputBuffer: WebGLRenderTarget; outputBuffer: WebGLRenderTarget; depthRenderTarget?: WebGLRenderTarget | null }

/**
 * The composer's depth pictures, each its own. It makes them as copies of one, and a copy shares its picture's
 * source, so three.js gives all of them the same texture: the lens then reads the depth it is drawing into, and the
 * whole picture goes black. Given a source each (once; the check is three comparisons a frame), they are three
 * textures as meant.
 */
export function ownDepths(c: Depths): void {
  const a: Texture | null = c.inputBuffer.depthTexture
  if (!a) return
  for (const t of [c.outputBuffer, c.depthRenderTarget ?? null]) {
    const d: Texture | null | undefined = t?.depthTexture
    if (t && d && d !== a && d.source === a.source) { d.source = fresh(d); t.dispose() }
  }
  const b = c.outputBuffer.depthTexture
  const s = c.depthRenderTarget?.depthTexture
  if (b && s && b !== s && b.source === s.source && c.depthRenderTarget) { s.source = fresh(s); c.depthRenderTarget.dispose() }
}

/** The lens's pass: on only while a wild well is on screen. Mounted only with the switch on (scene/Scene.tsx). */
export function WildLens(): JSX.Element {
  const effect = useMemo(() => new LensEffect(), [])
  const composer = useContext(EffectComposerContext)?.composer
  const picked = useMemo<LensSlot[]>(() => [], [])
  useFrame(() => {
    const n = strongestLenses(picked, LENSES)
    if (composer) ownDepths(composer as unknown as Depths)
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
