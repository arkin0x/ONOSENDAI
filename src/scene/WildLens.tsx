/**
 * WildLens.tsx - the lens round a wild gravity well (WILD-WELLS-PLAN.md §3), behind `?wildwells=1`: the sky behind
 * the core bent round it, with a soft dark hugging the core where what would be seen lies behind the core itself.
 *
 * Only the sky bends (coordinator's ruling, 2026-12-26): the nebula's light, which is the sky's picture. Nothing drawn
 * in front of the sky ever moves: not your cursor box, not the lattice, not a block, a shard, a dot or the core.
 *
 * How. The nebula is added to the picture by one composite (scene/nebulaDraw.ts compositeMaterial: colour added, One
 * plus One, drawn first). While a lens is on screen, that composite alone is drawn again, at half size, into a buffer
 * of this lens's own (the same camera, the same frame): the sky's light with nothing else in it. Then, over each well
 * and only where nothing solid stands (the quads lie at the far plane, so a block, a shard or the core in front hides
 * them), the straight sky is taken out and the bent sky put back: two quads, one subtracting, one adding. Both are
 * drawn right after the composite and before everything see-through (renderOrder), so the cursor box, the lattice and
 * every helper are drawn after, over the bent sky, as they are. The alpha under them is kept (the bloom's tags).
 *
 * Each pixel near a well (out to about four and a half core radii) shows the sky a point lens would bring it from,
 * offset * (1 - (1.5 r_c)^2 / r^2) from the centre: mirrored inside the ring, never from behind the core itself but from
 * just past its edge, stretched and dimmed there, smooth everywhere, so no seam shows at the ring; and at its edge it
 * fades to the plain sky, so there is no border. Up to four wells at once, the largest on screen; with none on screen,
 * or no nebula in the sky to bend, nothing is drawn and nothing costs.
 *
 * Every number is guarded (BUILDER-RULES "black squares"): no pow, every division and sqrt kept off zero, the colour
 * clamped.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  AddEquation, Color, CustomBlending, HalfFloatType, LessEqualDepth, LinearFilter, OneFactor, PlaneGeometry, ReverseSubtractEquation,
  ShaderMaterial, Vector2, Vector4, WebGLRenderTarget, ZeroFactor, type Camera, type Group, type Mesh, type WebGLRenderer,
} from 'three'
import { strongestLenses, type LensSlot } from './wildLensRegistry'
import { NEBULA_ORDER } from './nebulaDraw'
import { composerBufferType } from './composerBudget'
import { keepOutOfViews } from './portalRegistry'

/** Off for the frame-time probe's comparison (scene/WellProbe.tsx): no lens drawn, nothing it costs. */
export const wildLensSwitch = { on: true }
/** Frames a lens was drawn in, since the page loaded (the probe reads them). */
export const wildLensStats = { frames: 0 }

/** The most wells bent at once. */
export const LENSES = 4
/** The Einstein ring's radius, in core radii, and where the bending has faded to nothing, in Einstein radii. */
export const EINSTEIN = 1.5
export const FADE_FROM = 2.0
export const FADE_TO = 3
/** Light never comes from inside this many core radii of the centre, and how dark it is where it would. */
export const EDGE = 1.15
export const DIM = 0.6
/** The sky's own buffer, the view's size divided by this on each side (the nebula is itself drawn at a quarter). */
export const SKY_DIV = 2
/** Drawn right after the nebula's composite, the taking out first: before everything see-through. */
export const LENS_ORDER = NEBULA_ORDER + 0.5
/** The nebula's composite, as scene/TerrainNebula.tsx names it. */
export const COMPOSITE_NAME = 'terrain-nebula'

const VERTEX = `
uniform vec4 uLens;
uniform float uAspect;
void main() {
  // A square round the well on screen, as far out as the bending reaches, at the far plane: only where nothing
  // solid was drawn does it pass the depth test.
  vec2 c = uLens.xy * 2.0 - 1.0;
  float h = ${FADE_TO.toFixed(1)} * ${EINSTEIN.toFixed(2)} * uLens.z * 2.0 * 1.02;
  vec2 ext = vec2(h / max(uAspect, 1e-6), h);
  gl_Position = vec4(c + position.xy * ext, 1.0, 1.0);
}`

/** `add`: the bent sky put back; else the straight sky taken out. */
const fragment = (add: boolean): string => `
uniform sampler2D uSky;
uniform vec4 uLens;
uniform vec2 uRes;
uniform float uAspect;
void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  vec3 straight = texture2D(uSky, uv).rgb;
  vec2 off = (uv - uLens.xy) * vec2(uAspect, 1.0);
  float r = length(off);
  float rc = max(uLens.z, 1e-6);
  float thE = ${EINSTEIN.toFixed(2)} * rc;
  if (r > ${FADE_TO.toFixed(1)} * thE) discard;
${add ? `  float w = (1.0 - smoothstep(${FADE_FROM.toFixed(1)} * thE, ${FADE_TO.toFixed(1)} * thE, r)) * clamp(uLens.w, 0.0, 1.0);
  float f = 1.0 - (thE * thE) / max(r * r, 1e-10);
  vec2 dir = off / max(r, 1e-6);
  float fr = abs(f) * r;
  float edgeR = rc * ${EDGE.toFixed(2)};
  float dark = (1.0 - smoothstep(0.0, 1.6 * edgeR, fr)) * ${DIM.toFixed(2)} * w;
  float sr = sqrt(fr * fr + edgeR * edgeR);
  vec2 s = uLens.xy + (dir * sr) / vec2(max(uAspect, 1e-6), 1.0);
  // A source off the screen gives nothing: the plain sky there.
  vec2 sc = clamp(s, vec2(0.0), vec2(1.0));
  float k = w * step(abs(s.x - sc.x) + abs(s.y - sc.y), 0.0);
  vec3 bent = texture2D(uSky, sc).rgb;
  vec3 c = mix(straight, bent, k) * (1.0 - clamp(dark, 0.0, 1.0));
  gl_FragColor = vec4(clamp(c, 0.0, 64.0), 0.0);` : `  gl_FragColor = vec4(clamp(straight, 0.0, 64.0), 0.0);`}
}`

function lensMaterial(add: boolean, sky: WebGLRenderTarget): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: fragment(add),
    uniforms: { uSky: { value: sky.texture }, uLens: { value: new Vector4() }, uRes: { value: new Vector2(1, 1) }, uAspect: { value: 1 } },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    depthFunc: LessEqualDepth,
    blending: CustomBlending,
    blendEquation: add ? AddEquation : ReverseSubtractEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    // The alpha under it kept: the bloom reads its tags there.
    blendEquationAlpha: AddEquation,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
  })
}

const QUAD = new PlaneGeometry(2, 2)
const scratchColour = new Color()

/** The nebula composite drawn alone into `into`, as this frame's camera sees it, at `into`'s size. */
function drawSky(gl: WebGLRenderer, composite: Mesh, camera: Camera, into: WebGLRenderTarget): void {
  const m = composite.material as ShaderMaterial
  const res = m.uniforms?.uResolution?.value as Vector2 | undefined
  const was = res ? res.clone() : null
  if (res) res.set(into.width, into.height)
  const target = gl.getRenderTarget()
  const autoClear = gl.autoClear
  const clear = gl.getClearAlpha()
  gl.getClearColor(scratchColour)
  gl.setRenderTarget(into)
  gl.setClearColor(0x000000, 0)
  gl.clear(true, false, false)
  gl.autoClear = false
  gl.render(composite, camera)
  gl.autoClear = autoClear
  gl.setClearColor(scratchColour, clear)
  gl.setRenderTarget(target)
  if (res && was) res.copy(was)
}

/** The lens: mounted only with the switch on (scene/Scene.tsx), drawing only while a wild well is on screen. */
export function WildLens(): JSX.Element {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const sky = useMemo(() => new WebGLRenderTarget(1, 1, { type: composerBufferType(gl.getContext()) === HalfFloatType ? HalfFloatType : undefined, depthBuffer: false, stencilBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, generateMipmaps: false }), [gl])
  const mats = useMemo(() => Array.from({ length: LENSES }, () => [lensMaterial(false, sky), lensMaterial(true, sky)] as const), [sky])
  const meshes = useRef<(Mesh | null)[]>([])
  // Drawn for your own eye alone: never in a window's view or a well's reflection, whose cameras it does not follow.
  const root = useRef<Group>(null)
  useEffect(() => (root.current ? keepOutOfViews(root.current) : undefined), [])
  const picked = useMemo<LensSlot[]>(() => [], [])
  const size = useMemo(() => new Vector2(), [])
  const found = useRef<{ mesh: Mesh | null; at: number }>({ mesh: null, at: -Infinity })
  useEffect(() => () => { sky.dispose(); for (const [a, b] of mats) { a.dispose(); b.dispose() } }, [sky, mats])

  useFrame((state) => {
    const n = strongestLenses(picked, LENSES)
    // The composite, looked for again now and then (it comes with the first nebula, and goes with a rebuilt scene).
    const now = state.clock.elapsedTime
    if (now - found.current.at > 1 || (found.current.mesh && !found.current.mesh.parent)) {
      found.current = { mesh: (scene.getObjectByName(COMPOSITE_NAME) as Mesh | undefined) ?? null, at: now }
    }
    const composite = found.current.mesh
    let on = wildLensSwitch.on && n > 0 && !!composite && composite.visible
    if (on && composite) {
      for (let p = composite.parent; p; p = p.parent) if (!p.visible) on = false
    }
    if (on && composite) {
      gl.getDrawingBufferSize(size)
      const w = Math.max(1, Math.ceil(size.x / SKY_DIV)), h = Math.max(1, Math.ceil(size.y / SKY_DIV))
      if (sky.width !== w || sky.height !== h) sky.setSize(w, h)
      drawSky(gl, composite, state.camera, sky)
      wildLensStats.frames++
    }
    const aspect = size.x / Math.max(1, size.y)
    for (let i = 0; i < LENSES; i++) {
      const s = on && i < n ? picked[i] : null
      for (let j = 0; j < 2; j++) {
        const mesh = meshes.current[2 * i + j]
        if (!mesh) continue
        if (mesh.visible !== !!s) mesh.visible = !!s
        if (!s) continue
        const u = (mesh.material as ShaderMaterial).uniforms
        ;(u.uLens.value as Vector4).set(s.x, s.y, s.r, Math.min(1, s.strength))
        ;(u.uRes.value as Vector2).copy(size)
        u.uAspect.value = aspect
      }
    }
  }, 0.98)

  return (
    <group ref={root} name="wild-lens">
      {mats.map(([out, back], i) => [
        <mesh key={`o${i}`} ref={(m) => { meshes.current[2 * i] = m }} geometry={QUAD} material={out} renderOrder={LENS_ORDER + i * 0.01} frustumCulled={false} visible={false} raycast={() => {}} />,
        <mesh key={`b${i}`} ref={(m) => { meshes.current[2 * i + 1] = m }} geometry={QUAD} material={back} renderOrder={LENS_ORDER + 0.005 + i * 0.01} frustumCulled={false} visible={false} raycast={() => {}} />,
      ])}
    </group>
  )
}
