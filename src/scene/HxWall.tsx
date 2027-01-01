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
 * height is written on it, "h17 BOUNDARY" (owner, 2026-12-06: "send me a
 * screenshot with "boundary" added"), in the in-world typeface (Monaspace
 * Krypton, lib/font.ts) with the HUD's letter spacing, in the wall's own hue
 * at full brightness with a soft glow of the same hue. It repeats in a
 * staggered grid on the wall so one reads near or far, and the labels sit
 * still on the wall's own gibsons (scene/wallText.ts): look straight at one
 * and it stays whole under the reticle, wherever you turn (owner,
 * 2026-12-27: "the h13+ boundary walls don't let you look at the text on
 * them directly, or it rearranges the text so it's never in the center of
 * your field of view (reticle) and it's kinda annoying"; the labels used to
 * fade out near the line of sight and off the patch's middle).
 * The words turn to read left to right and upright from whichever side you
 * look, decided for each wall (with a little hysteresis), never per pixel,
 * each label turned over in its own box.
 *
 * In WALK (first person), and in your own VIEW, where it stays where you
 * stand, exactly as WALK drew it, wherever VIEW's cursor and centre go (owner,
 * 2026-12-24: "When I go into View mode and I drag the screen to get the
 * cursor, the H18 boundary in front of me disappears, I think it should stay
 * there"). Not in a VIEW of somebody else's or of the other plane, never on
 * Cyberspace TV (Scene.tsx does not mount it there). It never collides:
 * WALK's walls never read it.
 *
 * Drawn in its own frame: gibsons from an origin near you (a gibson q spans q
 * to q + 1, as TERRAIN's Marks frame has it; TerrainLayer.tsx originMatrix),
 * depth tested so blocks and shards in front hide it. One mesh, made once for
 * the page: three quads in one geometry (ChunkWall's), placed by the vertex
 * shader from uniforms; the labels come from one glyph atlas made once. One
 * draw call. A frame writes uniforms only; nothing is made.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, DoubleSide, ShaderMaterial, Vector2, Vector3, type Mesh, type Texture } from 'three'
import { ownStand, useCyberspace, type CyberspaceState } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { ADD_NO_BLOOM, FACE_AXES, wallGeometry } from './ChunkWall'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { ownDrivenView } from './avatarInView'
import { HX_PATCH_RADIUS, HX_PATCH_SOFT_FROM, hxColour, makeHxFaces, nearHxFaces } from '../lib/hxWall'
import { WALL_TEXT_GLSL, glyphAtlas, glyphAtlasDrawn, wallFlips, wallTextAnchor, wallTextBox } from './wallText'
import type { Position, ViewAxes } from '../lib/space'

export { FONT_WAIT_MS } from './wallText'

/** The patch's fill and grid at full strength: stronger than the chunk wall's (0.05, 0.5), so a deep blue or violet reads over the scene's blue. */
export const HX_FILL = 0.18
export const HX_GRID = 0.85
/** The glyphs in the label atlas, in order: the ten digits, h, then a space and BOUNDARY, laid out as the label reads after its digits. */
const GLYPHS = '0123456789h BOUNDARY'
/** The label's characters: h, two digits, a space, BOUNDARY. */
export const LABEL_CHARS = 12
/** The label's height on the wall, gibsons (its cell, the glyphs with room for their glow): the type is LABEL_HEIGHT / 1.3 tall, as large as the first labels. */
export const LABEL_HEIGHT = 0.72
/** The label's box on the wall, gibsons (along, up). */
export const LABEL_BOX: readonly [number, number] = wallTextBox(LABEL_CHARS, LABEL_HEIGHT)
/**
 * The labels: one in each cell of this grid on the wall (gibsons, along and up), each other row shifted half a cell
 * along. Whole gibsons along and half gibsons up, so the grid repeats every LABEL_PERIOD gibsons and is pinned to the
 * wall's own gibsons whatever the frame's origin (wallTextAnchor).
 */
export const LABEL_TILE: readonly [number, number] = [7, 2.5]
export const LABEL_PERIOD: readonly [number, number] = [LABEL_TILE[0], 2 * LABEL_TILE[1]]
/** How quickly the patch follows a step, seconds, and the jump that is a cut, not a step (ChunkWall's). */
const FOLLOW_TAU_S = 0.09
const FOLLOW_CUT = 6
/** Past this far from the frame's origin (gibsons, on any axis) the origin moves to you, so a float stays exact. */
const REBASE = 1n << 20n
const KEYS = ['x', 'y', 'z'] as const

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
  uniform vec2 uAnchor[3];
  uniform vec2 uFlip[3];
  uniform float uRadius;
  varying vec2 vFlip;
  varying vec2 vGrid;
  varying vec2 vText;
  varying vec2 vLocal;
  varying vec3 vColour;
  varying float vHeight;
  varying float vStrength;
  void main() {
    int f = int(aFace + 0.5);
    vec2 local = aCorner * uRadius;
    vLocal = local;
    vGrid = uAt[f] + local;
    // The label grid's frame: the wall's own gibsons, whatever the frame's origin (wallText.ts wallTextAnchor).
    vText = vGrid + uAnchor[f];
    vColour = uColours[f];
    vHeight = uHeights[f];
    vStrength = uStrength[f];
    vec3 p = uCentre[f] + uU[f] * local.x + uV[f] * local.y;
    vFlip = uFlip[f];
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
  uniform sampler2D uGlyphs;
  varying vec2 vFlip;
  varying vec2 vGrid;
  varying vec2 vText;
  varying vec2 vLocal;
  varying vec3 vColour;
  varying float vHeight;
  varying float vStrength;
  ${WALL_TEXT_GLSL}
  void main() {
    vec2 w = max(fwidth(vGrid), vec2(1e-4));
    float r = length(vLocal);
    float fall = 1.0 - smoothstep(uSoftFrom, uRadius, r);
    // The label in this cell of the label grid, still on the wall's gibsons: its box, 0 to 1 across, read left to right and upright.
    vec2 t = wallTextUv(vText, wallTextCentre(vText, uTile), uBox, vFlip);
    float inside = wallTextInside(t) * uLabel;
    // h, the height's two digits, a space, BOUNDARY.
    float slot = wallTextSlot(t, ${LABEL_CHARS}.0);
    float tens = floor(vHeight / 10.0 + 0.001);
    float units = floor(vHeight - tens * 10.0 + 0.5);
    float glyph = slot < 0.5 ? 10.0 : (slot < 1.5 ? tens : (slot < 2.5 ? units : slot + 8.0));
    // The glyph atlas: red the strokes, green their soft glow (wallText.ts glyphAtlas).
    vec2 ink = wallTextInk(uGlyphs, glyph, t, ${LABEL_CHARS}.0, ${GLYPHS.length}.0) * inside;
    if (fall <= 0.0) discard;
    float core = ink.r, halo = ink.g;
    // In the wall's own hue: the strokes at its full brightness, lifted a touch; the glow in the hue itself.
    vec3 bright = vColour / max(max(vColour.r, vColour.g), max(vColour.b, 1e-3));
    vec3 coreColour = mix(bright, vec3(1.0), 0.2);
    // The gibson grid, a pixel and a bit wide at any distance, kept off the words.
    vec2 toLine = abs(fract(vGrid + 0.5) - 0.5);
    vec2 line = 1.0 - smoothstep(w * 0.5, w * 1.6, toLine);
    float grid = max(line.x, line.y) * (1.0 - smoothstep(0.0, 0.1, halo));
    float shimmer = 1.0 + uShimmer * 0.28 * sin(uTime * 1.9 + (vGrid.x + vGrid.y) * 0.55);
    float wallA = (uFill + grid * uGrid) * shimmer;
    float glowA = halo * 0.6;
    float a = max(wallA + glowA, core) * fall;
    vec3 colour = mix(mix(vColour, bright, clamp(glowA / max(wallA + glowA, 1e-3), 0.0, 1.0)), coreColour, clamp(core, 0.0, 1.0));
    gl_FragColor = vec4(colour, clamp(a * vStrength, 0.0, 1.0));
  }
`

/** Whether the label atlas holds the glyphs yet: drawn once the in-world typeface has loaded, or in the stand-in when it failed or was slow. */
export function glyphsDrawn(): boolean { return glyphAtlasDrawn(GLYPHS) }

/** The label glyphs' atlas (wallText.ts glyphAtlas), one for every wall; null where there is no canvas. */
export function glyphTexture(): Texture | null { return glyphAtlas(GLYPHS) }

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
      uLabel: { value: glyphs && glyphsDrawn() ? 1 : 0 },
      uTile: { value: new Vector2(LABEL_TILE[0], LABEL_TILE[1]) },
      uBox: { value: new Vector2(LABEL_BOX[0], LABEL_BOX[1]) },
      uAnchor: { value: [new Vector2(), new Vector2(), new Vector2()] },
      uFlip: { value: [new Vector2(), new Vector2(), new Vector2()] },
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

/**
 * Where the wall is drawn round, or null where it is not: where you stand, in WALK and in your own VIEW in the plane
 * you stand in (scene/avatarInView.ts ownDrivenView, as your avatar is drawn there).
 */
export function hxWallStand(s: CyberspaceState): Position | null {
  if (s.walking) return s.cursor
  return ownDrivenView(s) && s.anchorPlane === s.headPlane ? ownStand(s) : null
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
    // The label grid's shift on each axis (along, up) for the origin it was worked for (wallTextAnchor): labels pinned to the wall's gibsons.
    anchoredFor: null as Position | null, anchors: [[0, 0], [0, 0], [0, 0]] as [number, number][],
  }), [])
  // Scratch for the walls' facing, made once.
  const facing = useMemo(() => ({ axisW: new Vector3(), axisV: new Vector3(), toPatch: new Vector3(), eye: new Vector3(), right: new Vector3(), up: new Vector3() }), [])
  useFrame((state, delta) => {
    const m = mesh.current
    if (!m) return
    const k = keep
    const cs = useCyberspace.getState()
    const at = useLayers.getState().hxWalls ? hxWallStand(cs) : null
    if (!at) { m.visible = false; k.placed = false; return }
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
    if (k.anchoredFor !== o) {
      k.anchoredFor = o
      for (let a = 0; a < 3; a++) { k.anchors[a][0] = wallTextAnchor(o[KEYS[a]], LABEL_PERIOD[0]); k.anchors[a][1] = wallTextAnchor(o[KEYS[a]], LABEL_PERIOD[1]) }
    }
    const u = material.uniforms
    const strength = u.uStrength.value as number[]
    const heights = u.uHeights.value as number[]
    // The screen's right and up in the world, for which way the words read; nothing else about a label follows the camera.
    m.updateWorldMatrix(true, false)
    const fc = facing
    const cam = state.camera
    cam.updateWorldMatrix(true, false)
    fc.right.setFromMatrixColumn(cam.matrixWorld, 0).normalize()
    fc.up.setFromMatrixColumn(cam.matrixWorld, 1).normalize()
    fc.eye.setFromMatrixPosition(cam.matrixWorld)
    for (let f = 0; f < 3; f++) {
      const face = k.faces[f]
      strength[f] = face.strength
      if (face.strength <= 0) continue
      const axes2 = FACE_AXES[face.axis]
      const ua = axes2[0], va = axes2[1]
      const plane = Number(face.line - o[KEYS[face.axis]])
      ;(u.uCentre.value as Vector3[])[f].set(k.at[0], k.at[1], k.at[2]).setComponent(face.axis, plane)
      ;(u.uU.value as Vector3[])[f].set(0, 0, 0).setComponent(ua, 1)
      ;(u.uV.value as Vector3[])[f].set(0, 0, 0).setComponent(va, 1)
      ;(u.uAt.value as Vector2[])[f].set(k.at[ua], k.at[va])
      ;(u.uAnchor.value as Vector2[])[f].set(k.anchors[ua][0], k.anchors[va][1])
      // Which way the words read, from where the patch is as you see it (wallText.ts wallFlips: never mirrored, a wall
      // you walk along included).
      fc.axisW.setFromMatrixColumn(m.matrixWorld, ua).normalize()
      fc.axisV.setFromMatrixColumn(m.matrixWorld, va).normalize()
      fc.toPatch.copy((u.uCentre.value as Vector3[])[f]).applyMatrix4(m.matrixWorld).sub(fc.eye)
      wallFlips((u.uFlip.value as Vector2[])[f], fc.axisW, fc.axisV, fc.toPatch, fc.right, fc.up)
      if (heights[f] !== face.height) { heights[f] = face.height; (u.uColours.value as Color[])[f].set(colourFor(face.height)) }
    }
    k.time += dt
    u.uTime.value = k.time
    u.uShimmer.value = calm.current ? 0 : 1
    u.uLabel.value = u.uGlyphs.value && glyphsDrawn() ? 1 : 0
    m.visible = true
  })
  return <mesh ref={mesh} name="hx-boundary-wall" geometry={geometry} material={material} renderOrder={6} frustumCulled={false} visible={false} matrixAutoUpdate={false} raycast={() => {}} />
}
