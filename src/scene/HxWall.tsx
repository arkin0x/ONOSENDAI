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
 * staggered grid on the wall so one reads near or far, and never near the
 * reticle: each label fades as a whole, from nothing when any of it is within
 * LABEL_CLEAR_ANGLE of the line of sight to full past LABEL_FADE_TO
 * (lib/hxWall.ts labelAngle), straight on or at a slant, and none sits on
 * the patch's middle.
 * The words turn to read left to right and upright from whichever side you
 * look, decided for each wall (with a little hysteresis), never per pixel.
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
 *
 * Small numbers on the GPU, as ChunkWall.tsx. The frame's origin moves to
 * you only past REBASE (2^20 gibsons), and a float32 there keeps an eighth
 * of a gibson: the grid and the labels were drawn with saw teeth after a
 * hop. So the mesh stands at an anchor near you (scene/nearAnchor.ts, a
 * lattice point from the frame's origin: 0 near it, as before), added to
 * the frame's matrix in whole gibsons (originMatrix's shift), and every
 * place the shader reads is from it. The labels' grid and the shimmer read
 * the anchor's phase (uPhase: the anchor along the wall, modulo the label
 * tile and two rows, and its shimmer angle), so they fall where they did.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, Color, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, ShaderMaterial, Vector2, Vector3, type Mesh, type Texture } from 'three'
import { useCyberspace } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { WORLD_FONT } from '../lib/font'
import { ADD_NO_BLOOM, FACE_AXES, wallGeometry } from './ChunkWall'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { anchorOf } from './nearAnchor'
import { HX_PATCH_RADIUS, HX_PATCH_SOFT_FROM, LABEL_CLEAR_ANGLE, LABEL_FADE_TO, aimOnPlane, hxColour, makeHxFaces, nearHxFaces } from '../lib/hxWall'
import type { Position, ViewAxes } from '../lib/space'

/** The patch's fill and grid at full strength: stronger than the chunk wall's (0.05, 0.5), so a deep blue or violet reads over the scene's blue. */
export const HX_FILL = 0.18
export const HX_GRID = 0.85
/** The glyphs in the label texture, in order: the ten digits, h, then a space and BOUNDARY, laid out as the label reads after its digits. */
const GLYPHS = '0123456789h BOUNDARY'
/** The label's characters: h, two digits, a space, BOUNDARY. */
export const LABEL_CHARS = 12
/** The label's height on the wall, gibsons (its cell, the glyphs with room for their glow): the type is LABEL_HEIGHT / 1.3 tall, as large as the first labels. */
export const LABEL_HEIGHT = 0.72
/**
 * The label glyphs' cells in the texture, pixels: a glyph's advance (0.6em in
 * Monaspace) plus the HUD's uppercase letter spacing (0.18em, styles.css),
 * and 1.3em tall, room round each glyph for its glow.
 */
const GLYPH_PX = 84
const CELL_W = Math.round(GLYPH_PX * (0.6 + 0.18))
const CELL_H = Math.round(GLYPH_PX * 1.3)
/** The label's box on the wall, gibsons (along, up). */
export const LABEL_BOX: readonly [number, number] = [LABEL_CHARS * LABEL_HEIGHT * CELL_W / CELL_H, LABEL_HEIGHT]
/** The labels: one in each cell of this grid on the wall (gibsons, along and up), each other row shifted half a cell along; none within LABEL_CLEAR of the patch's middle. */
export const LABEL_TILE: readonly [number, number] = [LABEL_BOX[0] + 2, 2.6]
export const LABEL_CLEAR = 1.8
/** The glow round each glyph, pixels of the texture (canvas shadow blur). */
const GLOW_PX = 9
/** The in-world typeface's family, as styles.css names it for WORLD_FONT. */
const WORLD_FAMILY = 'Monaspace Krypton'
/** The stand-in when the typeface cannot be had (styles.css --mono), and how long to wait for the typeface before using it, ms. */
const FALLBACK_FAMILY = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
export const FONT_WAIT_MS = 3000
/** Which way a wall's words read turns over only past this much (the dot of its axis with the screen's): no flicker seen edge on. */
const FLIP_HYSTERESIS = 0.08
/** How quickly the patch follows a step, seconds, and the jump that is a cut, not a step (ChunkWall's). */
const FOLLOW_TAU_S = 0.09
const FOLLOW_CUT = 6
/** Past this far from the frame's origin (gibsons, on any axis) the origin moves to you, so a float stays exact. */
const REBASE = 1n << 20n
const KEYS = ['x', 'y', 'z'] as const
/** The shimmer's angle a gibson along the wall, radians (the fragment shader's). */
export const SHIMMER_K = 0.55
/** A number as a GLSL float literal: a whole number keeps its point (1 is an int in GLSL, 1.0 a float). */
export const glslFloat = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v))
/** `v` modulo `m`, from 0 up to m: a small number for the shader. */
const phase = (v: number, m: number): number => ((v % m) + m) % m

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
  uniform vec2 uAim[3];
  uniform vec2 uFlip[3];
  uniform vec3 uPhase[3];
  uniform float uRadius;
  varying vec3 vPhase;
  varying vec3 vPos;
  varying vec3 vU;
  varying vec3 vV;
  varying vec2 vAim;
  varying vec2 vFlip;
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
    vPos = p;
    vU = uU[f];
    vV = uV[f];
    vAim = uAim[f];
    vFlip = uFlip[f];
    vPhase = uPhase[f];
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
  uniform vec3 uEye;
  uniform vec3 uLook;
  uniform float uFadeFrom;
  uniform float uFadeTo;
  uniform sampler2D uGlyphs;
  varying vec3 vPhase;
  varying vec3 vPos;
  varying vec3 vU;
  varying vec3 vV;
  varying vec2 vAim;
  varying vec2 vFlip;
  varying vec2 vGrid;
  varying vec2 vLocal;
  varying vec3 vColour;
  varying float vHeight;
  varying float vStrength;
  void main() {
    vec2 w = max(fwidth(vGrid), vec2(1e-4));
    float r = length(vLocal);
    float fall = 1.0 - smoothstep(uSoftFrom, uRadius, r);
    // The label in this cell of the label grid (each other row shifted half a cell along): its box, 0 to 1 across, read left to right and upright.
    // The grid is laid from the frame's origin: vGrid is from the anchor, so the anchor's phase is added, and the label's centre brought back.
    vec2 g = vGrid + vPhase.xy;
    float row = floor(g.y / uTile.y);
    float shift = mod(row, 2.0) * 0.5 * uTile.x;
    vec2 centre = vec2((floor((g.x - shift) / uTile.x) + 0.5) * uTile.x + shift, (row + 0.5) * uTile.y) - vPhase.xy;
    vec2 t = (vGrid - centre) / uBox + 0.5;
    t.x = mix(t.x, 1.0 - t.x, vFlip.x);
    t.y = mix(t.y, 1.0 - t.y, vFlip.y);
    float inside = step(0.0, t.x) * step(t.x, 1.0) * step(0.0, t.y) * step(t.y, 1.0);
    // Not on the patch's middle (vGrid - vLocal), straight ahead as you face the wall.
    inside *= smoothstep(uClear - 0.3, uClear + 0.3, length(centre - (vGrid - vLocal))) * uLabel;
    // Never near the reticle: the label's point nearest the line of sight, by angle (lib/hxWall.ts labelAngle: the
    // box's point nearest where you look, its corners, edge middles and middle), fades the whole label from nothing
    // inside uFadeFrom to full past uFadeTo. The same for every pixel of a label, so it eases in and out whole.
    vec3 base = vPos - vU * vGrid.x - vV * vGrid.y - uEye;
    vec2 q = clamp(vAim, centre - 0.5 * uBox, centre + 0.5 * uBox);
    float best = dot(normalize(base + vU * q.x + vV * q.y), uLook);
    for (int i = 0; i < 3; i++) {
      for (int j = 0; j < 3; j++) {
        vec2 c = centre + (vec2(float(i), float(j)) - 1.0) * 0.5 * uBox;
        best = max(best, dot(normalize(base + vU * c.x + vV * c.y), uLook));
      }
    }
    inside *= smoothstep(uFadeFrom, uFadeTo, acos(clamp(best, -1.0, 1.0)));
    // h, the height's two digits, a space, BOUNDARY.
    float slot = clamp(floor(t.x * ${LABEL_CHARS}.0), 0.0, ${LABEL_CHARS - 1}.0);
    float tens = floor(vHeight / 10.0 + 0.001);
    float units = floor(vHeight - tens * 10.0 + 0.5);
    float glyph = slot < 0.5 ? 10.0 : (slot < 1.5 ? tens : (slot < 2.5 ? units : slot + 8.0));
    vec2 uv = vec2((glyph + fract(clamp(t.x, 0.0, 0.9999) * ${LABEL_CHARS}.0)) / ${GLYPHS.length}.0, clamp(t.y, 0.0, 1.0));
    // Mip level from the label's own smooth coordinate, never from uv (it jumps between glyphs): no seam, no shimmer at a slant.
    vec2 tc = vec2(t.x * ${LABEL_CHARS}.0 / ${GLYPHS.length}.0, t.y);
    // The glyph texture: red the strokes, green their soft glow (glyphTexture).
    vec2 ink = textureGrad(uGlyphs, uv, dFdx(tc), dFdy(tc)).rg * inside;
    if (fall <= 0.0) discard;
    float core = ink.r, halo = ink.g;
    // In the wall's own hue: the strokes at its full brightness, lifted a touch; the glow in the hue itself.
    vec3 bright = vColour / max(max(vColour.r, vColour.g), max(vColour.b, 1e-3));
    vec3 coreColour = mix(bright, vec3(1.0), 0.2);
    // The gibson grid, a pixel and a bit wide at any distance, kept off the words.
    vec2 toLine = abs(fract(vGrid + 0.5) - 0.5);
    vec2 line = 1.0 - smoothstep(w * 0.5, w * 1.6, toLine);
    float grid = max(line.x, line.y) * (1.0 - smoothstep(0.0, 0.1, halo));
    float shimmer = 1.0 + uShimmer * 0.28 * sin(uTime * 1.9 + (vGrid.x + vGrid.y) * ${glslFloat(SHIMMER_K)} + vPhase.z);
    float wallA = (uFill + grid * uGrid) * shimmer;
    float glowA = halo * 0.6;
    float a = max(wallA + glowA, core) * fall;
    vec3 colour = mix(mix(vColour, bright, clamp(glowA / max(wallA + glowA, 1e-3), 0.0, 1.0)), coreColour, clamp(core, 0.0, 1.0));
    gl_FragColor = vec4(colour, clamp(a * vStrength, 0.0, 1.0));
  }
`

/** Whether the glyph texture holds the glyphs yet: drawn once the in-world typeface has loaded, never in a stand-in font. */
let glyphsReady = false
export function glyphsDrawn(): boolean { return glyphsReady }

/**
 * The label glyphs (GLYPHS) in the in-world typeface (lib/font.ts WORLD_FONT,
 * Monaspace Krypton, the one every scene label is drawn in), one texture for
 * every wall: the strokes in red, a soft glow round them in green, on black,
 * so the shader tints both with the wall's colour. Made at once and drawn as
 * soon as the typeface has loaded (in a monospace stand-in if it fails or is
 * slow, redrawn once when it comes); null
 * where there is no canvas.
 */
let glyphMap: Texture | null | undefined
export function glyphTexture(): Texture | null {
  if (glyphMap !== undefined) return glyphMap
  glyphMap = null
  try {
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : null
    const g = c?.getContext('2d')
    if (!c || !g) return null
    c.width = CELL_W * GLYPHS.length
    c.height = CELL_H
    const tex = new CanvasTexture(c)
    // Mipmapped, so a label seen at a slant or far off stays smooth; the shader picks the level from the label's own coordinate.
    tex.generateMipmaps = true
    tex.minFilter = LinearMipmapLinearFilter
    tex.magFilter = LinearFilter
    glyphMap = tex
    // Drawn in the in-world typeface once it has loaded; in a monospace stand-in if it fails or is not in within
    // FONT_WAIT_MS (offline, blocked), so the labels never stay hidden, and again once if the typeface comes later.
    let drawnReal = false
    const draw = (real: boolean): void => {
      if (drawnReal) return
      drawnReal = real
      const font = real ? `400 ${GLYPH_PX}px "${WORLD_FAMILY}"` : `400 ${GLYPH_PX}px ${FALLBACK_FAMILY}`
      g.globalCompositeOperation = 'source-over'
      g.shadowBlur = 0
      g.fillStyle = '#000'
      g.fillRect(0, 0, c.width, c.height)
      g.font = font
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.globalCompositeOperation = 'lighter'
      // The glow: green, blurred round each stroke.
      g.fillStyle = '#00ff00'
      g.shadowColor = '#00ff00'
      g.shadowBlur = GLOW_PX
      for (let i = 0; i < GLYPHS.length; i++) g.fillText(GLYPHS[i], CELL_W * i + CELL_W / 2, CELL_H / 2)
      // The strokes: red, sharp.
      g.shadowBlur = 0
      g.fillStyle = '#ff0000'
      for (let i = 0; i < GLYPHS.length; i++) g.fillText(GLYPHS[i], CELL_W * i + CELL_W / 2, CELL_H / 2)
      tex.needsUpdate = true
      glyphsReady = true
    }
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    const face = `400 ${GLYPH_PX}px "${WORLD_FAMILY}"`
    if (!fonts) draw(false)
    else if (fonts.check(face) && [...fonts].some((f) => f.family.replace(/["']/g, '') === WORLD_FAMILY && f.status === 'loaded')) draw(true)
    else {
      const stand = (): void => { if (!glyphsReady) draw(false) }
      const timer = setTimeout(stand, FONT_WAIT_MS)
      // styles.css's @font-face for the family, or the file itself when the sheet has none (lib/font.ts).
      fonts.load(face).then((got) => {
        if (got.length) return draw(true)
        const ff = new FontFace(WORLD_FAMILY, `url(${WORLD_FONT})`)
        return ff.load().then((f) => { fonts.add(f); draw(true) })
      }).then(() => clearTimeout(timer), () => { clearTimeout(timer); stand() })
    }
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
      uLabel: { value: glyphs && glyphsReady ? 1 : 0 },
      uTile: { value: new Vector2(LABEL_TILE[0], LABEL_TILE[1]) },
      uBox: { value: new Vector2(LABEL_BOX[0], LABEL_BOX[1]) },
      uClear: { value: LABEL_CLEAR },
      uAim: { value: [new Vector2(1e9, 1e9), new Vector2(1e9, 1e9), new Vector2(1e9, 1e9)] },
      uFlip: { value: [new Vector2(), new Vector2(), new Vector2()] },
      uPhase: { value: [new Vector3(), new Vector3(), new Vector3()] },
      uEye: { value: new Vector3() },
      uLook: { value: new Vector3(0, 0, -1) },
      uFadeFrom: { value: LABEL_CLEAR_ANGLE },
      uFadeTo: { value: LABEL_FADE_TO },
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
    // The anchor near you, gibsons from the frame's origin (see "Small numbers on the GPU"), and the one the matrix was made with.
    shift: [0, 0, 0] as [number, number, number], madeShift: [NaN, NaN, NaN] as [number, number, number],
  }), [])
  // Scratch for the line of sight and the walls' facing, made once.
  const sight = useMemo(() => ({
    inv: new Matrix4(), eyeW: new Vector3(), lookW: new Vector3(), ahead: new Vector3(), axisW: new Vector3(), right: new Vector3(), up: new Vector3(),
    eye: [0, 0, 0] as [number, number, number], look: [0, 0, 0] as [number, number, number], aim: [0, 0] as [number, number],
  }), [])
  useFrame((state, delta) => {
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
      for (let a = 0; a < 3; a++) k.shift[a] = anchorOf(k.target[a])
      k.shown = nearHxFaces(at, k.faces)
    }
    if (k.shown === 0) { m.visible = false; k.placed = false; return }
    const o = k.origin!
    // The frame's matrix, made again only when the anchor, the zoom, the view's axes, the origin or the anchor near you changed.
    const anchor = drawnAnchor(), scale = drawnScale(), mf = k.madeFor, sh = k.shift, ms = k.madeShift
    if (mf[0] !== anchor || mf[1] !== scale || mf[2] !== axes || mf[3] !== o || ms[0] !== sh[0] || ms[1] !== sh[1] || ms[2] !== sh[2]) {
      mf[0] = anchor; mf[1] = scale; mf[2] = axes; mf[3] = o
      ms[0] = sh[0]; ms[1] = sh[1]; ms[2] = sh[2]
      // At the anchor near you: added in whole gibsons, as bigints, so exact.
      originMatrix(o, axes, scale, m.matrix, sh)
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
    // The line of sight in the wall's frame, and the screen's right and up in the world, for the labels.
    m.updateWorldMatrix(true, false)
    const sg = sight
    sg.inv.copy(m.matrixWorld).invert()
    const cam = state.camera
    cam.updateWorldMatrix(true, false)
    cam.getWorldPosition(sg.eyeW)
    cam.getWorldDirection(sg.lookW)
    sg.ahead.copy(sg.eyeW).add(sg.lookW).applyMatrix4(sg.inv)
    sg.eyeW.applyMatrix4(sg.inv)
    sg.ahead.sub(sg.eyeW).normalize()
    sg.eye[0] = sg.eyeW.x; sg.eye[1] = sg.eyeW.y; sg.eye[2] = sg.eyeW.z
    sg.look[0] = sg.ahead.x; sg.look[1] = sg.ahead.y; sg.look[2] = sg.ahead.z
    ;(u.uEye.value as Vector3).copy(sg.eyeW)
    ;(u.uLook.value as Vector3).copy(sg.ahead)
    sg.right.setFromMatrixColumn(cam.matrixWorld, 0).normalize()
    sg.up.setFromMatrixColumn(cam.matrixWorld, 1).normalize()
    for (let f = 0; f < 3; f++) {
      const face = k.faces[f]
      strength[f] = face.strength
      if (face.strength <= 0) continue
      const axes2 = FACE_AXES[face.axis]
      const ua = axes2[0], va = axes2[1]
      // Every place from the anchor near you: doubles subtracted, so exact, and small.
      const plane = Number(face.line - o[KEYS[face.axis]]) - sh[face.axis]
      ;(u.uCentre.value as Vector3[])[f].set(k.at[0] - sh[0], k.at[1] - sh[1], k.at[2] - sh[2]).setComponent(face.axis, plane)
      ;(u.uU.value as Vector3[])[f].set(0, 0, 0).setComponent(ua, 1)
      ;(u.uV.value as Vector3[])[f].set(0, 0, 0).setComponent(va, 1)
      ;(u.uAt.value as Vector2[])[f].set(k.at[ua] - sh[ua], k.at[va] - sh[va])
      // The anchor's phase along the wall, so the labels and the shimmer fall where they did (0 at the frame's origin).
      ;(u.uPhase.value as Vector3[])[f].set(phase(sh[ua], LABEL_TILE[0]), phase(sh[va], 2 * LABEL_TILE[1]), phase((sh[ua] + sh[va]) * SHIMMER_K, 2 * Math.PI))
      aimOnPlane(sg.eye, sg.look, face.axis, plane, ua, va, sg.aim)
      ;(u.uAim.value as Vector2[])[f].set(sg.aim[0], sg.aim[1])
      // Which way the words read on this wall: along its u as the screen's right shows it, up its v as the screen's up; turned over only past the hysteresis.
      const flip = (u.uFlip.value as Vector2[])[f]
      const dx = sg.axisW.setFromMatrixColumn(m.matrixWorld, ua).normalize().dot(sg.right)
      flip.x = flip.x > 0.5 ? (dx < FLIP_HYSTERESIS ? 1 : 0) : (dx < -FLIP_HYSTERESIS ? 1 : 0)
      const dy = sg.axisW.setFromMatrixColumn(m.matrixWorld, va).normalize().dot(sg.up)
      flip.y = flip.y > 0.5 ? (dy < FLIP_HYSTERESIS ? 1 : 0) : (dy < -FLIP_HYSTERESIS ? 1 : 0)
      if (heights[f] !== face.height) { heights[f] = face.height; (u.uColours.value as Color[])[f].set(colourFor(face.height)) }
    }
    k.time += dt
    u.uTime.value = k.time
    u.uShimmer.value = calm.current ? 0 : 1
    u.uLabel.value = u.uGlyphs.value && glyphsReady ? 1 : 0
    m.visible = true
  })
  return <mesh ref={mesh} name="hx-boundary-wall" geometry={geometry} material={material} renderOrder={6} frustumCulled={false} visible={false} matrixAutoUpdate={false} raycast={() => {}} />
}
