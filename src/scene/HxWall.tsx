/**
 * HxWall.tsx - the hX boundaries near you in first person (lib/hxWall.ts has
 * the numbers; owner, 2026-12-06: "show an hX wall whenever it's above h12 in
 * first person. I really like the walls you created for chunks, so use that
 * but the wall should show 2 things: the color should reflect what it's hX
 * box color would be, and the wall should be clearly labeled with its height
 * value"). Settings > hX boundaries, on by default (store/useLayers.ts hxWalls).
 *
 * The chunk wall's look (scene/ChunkWall.tsx): within HX_FAR steps of a 2^X
 * line with X 13 or more, a soft round patch of wall on the line, centred on
 * the point of it nearest you, fading in as you near it, with the gibson grid
 * drawn on it and a slow shimmer (still with reduced motion), additive and
 * kept out of the bloom. One face per axis, so up to three where lines meet.
 * Its colour is that height's hX box colour (lib/hxWall.ts hxColour), and its
 * height is written on it in white ("h17"), repeated in a grid on the wall so
 * one reads near or far, and never on the patch's middle, the point straight
 * ahead when you face it, where the reticle is. The words turn to read left to
 * right and upright from whichever side you look.
 *
 * Only in WALK (first person), never on Cyberspace TV (Scene.tsx does not
 * mount it there). It never collides: WALK's walls never read it.
 *
 * Drawn in its own frame: gibsons from an origin near you (a gibson q spans q
 * to q + 1, as TERRAIN's Marks frame has it; TerrainLayer.tsx originMatrix),
 * depth tested so blocks and shards in front hide it. One mesh, made once for
 * the page: three quads in one geometry (ChunkWall's), placed by the vertex
 * shader from uniforms; the labels come from one glyph texture made once. One
 * draw call. A frame writes uniforms only; nothing is made.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, Color, DoubleSide, LinearFilter, LinearMipmapLinearFilter, ShaderMaterial, Vector2, Vector3, type Mesh, type Texture } from 'three'
import { useCyberspace } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { ADD_NO_BLOOM, FACE_AXES, wallGeometry } from './ChunkWall'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { HX_PATCH_RADIUS, HX_PATCH_SOFT_FROM, hxColour, makeHxFaces, nearHxFaces } from '../lib/hxWall'
import type { Position, ViewAxes } from '../lib/space'

/** The patch's fill and grid at full strength: stronger than the chunk wall's (0.05, 0.5), so a deep blue or violet reads over the scene's blue. */
export const HX_FILL = 0.18
export const HX_GRID = 0.85
/** The labels: one in each cell of this grid on the wall (gibsons, along and up), each this big (gibsons), none within LABEL_CLEAR of the patch's middle. */
export const LABEL_TILE: readonly [number, number] = [4, 3]
export const LABEL_BOX: readonly [number, number] = [1.5, 0.7]
export const LABEL_CLEAR = 1.8
/** How quickly the patch follows a step, seconds, and the jump that is a cut, not a step (ChunkWall's). */
const FOLLOW_TAU_S = 0.09
const FOLLOW_CUT = 6
/** Past this far from the frame's origin (gibsons, on any axis) the origin moves to you, so a float stays exact. */
const REBASE = 1n << 20n
/** The glyphs in the label texture, in order: the ten digits, then h. */
const GLYPHS = '0123456789h'

const VERTEX = /* glsl */ `
  attribute vec2 aCorner;
  attribute float aFace;
  uniform vec3 uCentre[3];
  uniform vec3 uU[3];
  uniform vec3 uV[3];
  uniform vec2 uAt[3];
  uniform float uStrength[3];
  uniform vec3 uColours[3];
  uniform float uHeights[3];
  uniform float uRadius;
  varying vec2 vGrid;
  varying vec2 vLocal;
  varying vec3 vColour;
  varying float vHeight;
  varying float vStrength;
  void main() {
    int f = int(aFace + 0.5);
    vec2 local = aCorner * uRadius;
    vLocal = local;
    vGrid = uAt[f] + local;
    vColour = uColours[f];
    vHeight = uHeights[f];
    vStrength = uStrength[f];
    vec3 p = uCentre[f] + uU[f] * local.x + uV[f] * local.y;
    // A face not showing draws nothing (all its corners at one point).
    gl_Position = vStrength > 0.001 ? projectionMatrix * modelViewMatrix * vec4(p, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
  }
`

const FRAGMENT = /* glsl */ `
  uniform float uRadius;
  uniform float uSoftFrom;
  uniform float uTime;
  uniform float uShimmer;
  uniform float uFill;
  uniform float uGrid;
  uniform float uLabel;
  uniform vec2 uTile;
  uniform vec2 uBox;
  uniform float uClear;
  uniform sampler2D uGlyphs;
  varying vec2 vGrid;
  varying vec2 vLocal;
  varying vec3 vColour;
  varying float vHeight;
  varying float vStrength;
  void main() {
    // Derivatives first, outside any branch.
    vec2 w = max(fwidth(vGrid), vec2(1e-4));
    float flipX = dFdx(vGrid.x) < 0.0 ? 1.0 : 0.0;
    float flipY = dFdy(vGrid.y) < 0.0 ? 1.0 : 0.0;
    float r = length(vLocal);
    float fall = 1.0 - smoothstep(uSoftFrom, uRadius, r);
    // The label in this cell of the label grid: its box, from 0 to 1 across, read left to right and upright on screen.
    vec2 centre = (floor(vGrid / uTile) + 0.5) * uTile;
    vec2 t = (vGrid - centre) / uBox + 0.5;
    t.x = mix(t.x, 1.0 - t.x, flipX);
    t.y = mix(t.y, 1.0 - t.y, flipY);
    float inside = step(0.0, t.x) * step(t.x, 1.0) * step(0.0, t.y) * step(t.y, 1.0);
    // None on the patch's middle (vGrid - vLocal), straight ahead as you face the wall.
    inside *= step(uClear, length(centre - (vGrid - vLocal))) * uLabel;
    // Three glyphs: h, then the height's two digits.
    float slot = clamp(floor(t.x * 3.0), 0.0, 2.0);
    float tens = floor(vHeight / 10.0 + 0.001);
    float units = floor(vHeight - tens * 10.0 + 0.5);
    float glyph = slot < 0.5 ? 10.0 : (slot < 1.5 ? tens : units);
    vec2 uv = vec2((glyph + fract(clamp(t.x, 0.0, 0.999) * 3.0)) / 11.0, clamp(t.y, 0.0, 1.0));
    // Mip level from the label's own smooth coordinate, never from uv (it jumps between glyphs): no seam, no shimmer at a slant.
    vec2 tc = vec2(t.x * 3.0 / 11.0, t.y);
    float text = textureGrad(uGlyphs, uv, dFdx(tc), dFdy(tc)).a * inside;
    if (fall <= 0.0) discard;
    // The gibson grid, a pixel and a bit wide at any distance, kept off the words.
    vec2 toLine = abs(fract(vGrid + 0.5) - 0.5);
    vec2 line = 1.0 - smoothstep(w * 0.5, w * 1.6, toLine);
    float grid = max(line.x, line.y) * (1.0 - inside);
    float shimmer = 1.0 + uShimmer * 0.28 * sin(uTime * 1.9 + (vGrid.x + vGrid.y) * 0.55);
    float a = (uFill + grid * uGrid) * fall * shimmer + text * 0.95 * fall;
    gl_FragColor = vec4(mix(vColour, vec3(1.0), clamp(text, 0.0, 1.0)), clamp(a * vStrength, 0.0, 1.0));
  }
`

/** The label glyphs (GLYPHS) in white, drawn once into one texture in the house monospace; null where there is no canvas. */
let glyphMap: Texture | null | undefined
export function glyphTexture(): Texture | null {
  if (glyphMap !== undefined) return glyphMap
  glyphMap = null
  try {
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : null
    const g = c?.getContext('2d')
    if (!c || !g) return null
    const cw = 64, ch = 96
    c.width = cw * GLYPHS.length
    c.height = ch
    g.fillStyle = '#fff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 ${Math.round(ch * 0.82)}px ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace`
    for (let i = 0; i < GLYPHS.length; i++) g.fillText(GLYPHS[i], cw * i + cw / 2, ch / 2 + 2)
    const tex = new CanvasTexture(c)
    // Mipmapped, so a label seen at a slant or far off stays smooth; the shader picks the level from the label's own coordinate.
    tex.generateMipmaps = true
    tex.minFilter = LinearMipmapLinearFilter
    tex.magFilter = LinearFilter
    glyphMap = tex
  } catch { glyphMap = null }
  return glyphMap
}

/** The wall's material, made once for a wall: every number it draws by is a uniform. */
export function makeHxMaterial(): ShaderMaterial {
  const glyphs = glyphTexture()
  return new ShaderMaterial({
    uniforms: {
      uCentre: { value: [new Vector3(), new Vector3(), new Vector3()] },
      uU: { value: [new Vector3(), new Vector3(), new Vector3()] },
      uV: { value: [new Vector3(), new Vector3(), new Vector3()] },
      uAt: { value: [new Vector2(), new Vector2(), new Vector2()] },
      uStrength: { value: [0, 0, 0] },
      uColours: { value: [new Color(), new Color(), new Color()] },
      uHeights: { value: [0, 0, 0] },
      uRadius: { value: HX_PATCH_RADIUS },
      uSoftFrom: { value: HX_PATCH_SOFT_FROM },
      uTime: { value: 0 },
      uShimmer: { value: 1 },
      uFill: { value: HX_FILL },
      uGrid: { value: HX_GRID },
      uLabel: { value: glyphs ? 1 : 0 },
      uTile: { value: new Vector2(LABEL_TILE[0], LABEL_TILE[1]) },
      uBox: { value: new Vector2(LABEL_BOX[0], LABEL_BOX[1]) },
      uClear: { value: LABEL_CLEAR },
      uGlyphs: { value: glyphs },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: DoubleSide,
    // One pass: three's two-pass transparent DoubleSide would draw it twice (scene/__tests__/singlePass.test.ts).
    forceSinglePass: true,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    ...ADD_NO_BLOOM,
  })
}

/** The colour last written for each height, so a frame never parses a colour. */
const colourOf = new Map<number, string>()
function colourFor(height: number): string {
  let c = colourOf.get(height)
  if (!c) { c = hxColour(height); colourOf.set(height, c) }
  return c
}

export function HxWall({ axes }: { axes: ViewAxes }): JSX.Element {
  const reduced = useReducedMotion()
  const calm = useRef(reduced)
  calm.current = reduced
  const mesh = useRef<Mesh>(null)
  const geometry = useMemo(() => wallGeometry(), [])
  const material = useMemo(() => makeHxMaterial(), [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  // Kept between frames: the frame's origin (near you), what the frame's matrix was last made from, where your gibson
  // is (by its Position object, so bigints are worked only when you step), where the patch follows it to, the faces.
  const keep = useMemo(() => ({
    origin: null as Position | null, madeFor: [null, -1, null, null] as [unknown, number, unknown, unknown],
    cursor: null as Position | null, shown: 0, target: [0, 0, 0] as [number, number, number], at: [0, 0, 0] as [number, number, number],
    placed: false, faces: makeHxFaces(), time: 0,
  }), [])
  useFrame((_, delta) => {
    const m = mesh.current
    if (!m) return
    const k = keep
    const cs = useCyberspace.getState()
    if (!cs.walking || !useLayers.getState().hxWalls) { m.visible = false; k.placed = false; return }
    const at = cs.cursor
    if (at !== k.cursor) {
      k.cursor = at
      const o = k.origin
      if (!o || [at.x - o.x, at.y - o.y, at.z - o.z].some((d) => d > REBASE || d < -REBASE)) { k.origin = { x: at.x, y: at.y, z: at.z }; k.placed = false }
      const og = k.origin!
      k.target[0] = Number(at.x - og.x) + 0.5; k.target[1] = Number(at.y - og.y) + 0.5; k.target[2] = Number(at.z - og.z) + 0.5
      k.shown = nearHxFaces(at, k.faces)
    }
    if (k.shown === 0) { m.visible = false; k.placed = false; return }
    const o = k.origin!
    // The frame's matrix, made again only when the anchor, the zoom, the view's axes or the origin changed.
    const anchor = drawnAnchor(), scale = drawnScale(), mf = k.madeFor
    if (mf[0] !== anchor || mf[1] !== scale || mf[2] !== axes || mf[3] !== o) {
      mf[0] = anchor; mf[1] = scale; mf[2] = axes; mf[3] = o
      originMatrix(o, axes, scale, m.matrix)
      m.matrixWorldNeedsUpdate = true
    }
    const dt = Math.min(Math.max(delta, 0), 0.1)
    const follow = 1 - Math.exp(-dt / FOLLOW_TAU_S)
    const far = Math.abs(k.target[0] - k.at[0]) + Math.abs(k.target[1] - k.at[1]) + Math.abs(k.target[2] - k.at[2]) > FOLLOW_CUT
    for (let a = 0; a < 3; a++) k.at[a] = !k.placed || far ? k.target[a] : k.at[a] + (k.target[a] - k.at[a]) * follow
    k.placed = true
    const u = material.uniforms
    const strength = u.uStrength.value as number[]
    const heights = u.uHeights.value as number[]
    const keys = ['x', 'y', 'z'] as const
    for (let f = 0; f < 3; f++) {
      const face = k.faces[f]
      strength[f] = face.strength
      if (face.strength <= 0) continue
      const axes2 = FACE_AXES[face.axis]
      const ua = axes2[0], va = axes2[1]
      const plane = Number(face.line - o[keys[face.axis]])
      ;(u.uCentre.value as Vector3[])[f].set(k.at[0], k.at[1], k.at[2]).setComponent(face.axis, plane)
      ;(u.uU.value as Vector3[])[f].set(0, 0, 0).setComponent(ua, 1)
      ;(u.uV.value as Vector3[])[f].set(0, 0, 0).setComponent(va, 1)
      ;(u.uAt.value as Vector2[])[f].set(k.at[ua], k.at[va])
      if (heights[f] !== face.height) { heights[f] = face.height; (u.uColours.value as Color[])[f].set(colourFor(face.height)) }
    }
    k.time += dt
    u.uTime.value = k.time
    u.uShimmer.value = calm.current ? 0 : 1
    m.visible = true
  })
  return <mesh ref={mesh} name="hx-boundary-wall" geometry={geometry} material={material} renderOrder={6} frustumCulled={false} visible={false} matrixAutoUpdate={false} raycast={() => {}} />
}
