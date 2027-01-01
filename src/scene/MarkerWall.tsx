/**
 * MarkerWall.tsx - the Region Marker's walk-through sign (DECK-0010 §8.19.9; the owner's rulings of 2026-12-28: "Now
 * Entering" in the look of the h13+ boundary walls, never blocking). lib/marker/markerWalls.ts has the numbers and
 * the words; store/useMarkers.ts knows the names.
 *
 * On each face of the h12 room you stand in that you are near (the nearer of its two on each axis, so up to three),
 * within the h13+ walls' own distance: a soft round patch on the face, centred on the point of it nearest you, fading
 * in as you near it, the gibson grid on it and a slow shimmer (still with reduced motion), additive and kept out of the
 * bloom, as scene/HxWall.tsx draws. On it, in a staggered grid pinned to the face's own gibsons, NOW LEAVING over the
 * name of the room you are in, and NOW ENTERING over the name of the one on the other side, row by row when both are
 * named. A face with neither shows nothing. Crossing it puts you in the other room, and the same face reads the other
 * way round. Its colour is the h12 box's (lib/hxWall.ts hxColour), the words in white over it.
 *
 * Where the face lies on an h13+ line, whose own wall is drawn there (Settings > hX boundaries), only the words are
 * drawn, between that wall's rows, so the two never sit on each other.
 *
 * A name is any text of up to 32 characters (§8.19.4), so the labels are drawn into one canvas when they change, two
 * bands per face, in the in-world typeface (lib/font.ts), the strokes in red and their glow in green as the glyph
 * atlas is (scene/wallText.ts). A frame writes uniforms only.
 *
 * In WALK and in your own VIEW, exactly where HxWall is (hxWallStand); never on Cyberspace TV (Scene.tsx does not mount
 * it there) and never while the Marker is off. It never collides.
 *
 * Shader rules (reference_black_squares_nan_shader): no pow, normalize or sqrt; every division guarded; smoothstep
 * edges in order; the colour out clamped to 0 to 64.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, Color, DoubleSide, LinearFilter, LinearMipmapLinearFilter, ShaderMaterial, Vector2, Vector3, type Mesh, type Texture } from 'three'
import { useCyberspace } from '../store/useCyberspace'
import { useLayers } from '../store/useLayers'
import { useMarkers } from '../store/useMarkers'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { ADD_NO_BLOOM, FACE_AXES, wallGeometry } from './ChunkWall'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { hxWallStand, HX_FILL, HX_GRID, LABEL_TILE as HX_TILE } from './HxWall'
import { HX_MIN, HX_PATCH_RADIUS, HX_PATCH_SOFT_FROM, hxColour, lineHeight } from '../lib/hxWall'
import { WALL_TEXT_GLSL, WORLD_FAMILY, wallFlips, wallTextAnchor } from './wallText'
import { faceWords, insideTitle, nextKey, roomKey, tierFaces, wallLabels, type MarkerFace, type TierFace, type WallLabel } from '../lib/marker/markerWalls'
import { inRoomAt } from '../lib/marker/markerEntry'
import type { TierHere } from '../store/useMarkers'
import { markerOn } from '../lib/marker/markerFlag'
import type { Position, ViewAxes } from '../lib/space'

/** The wall's colour: the h12 box's, as an h13+ wall wears its height's (owner's rule 10). */
const MARKER_WALL_COLOUR = (): string => hxColour(12)
/** One label's box on the wall, gibsons (along, up): two lines, the head small over the name. */
export const MARKER_LABEL_BOX: readonly [number, number] = [6.4, 1.6]
/** The label grid's cell, gibsons (along, up): each other row shifted half a cell along. Whole along and half up, as HxWall's. */
export const MARKER_LABEL_TILE: readonly [number, number] = [9, 2.5]
const PERIOD: readonly [number, number] = [MARKER_LABEL_TILE[0], 2 * MARKER_LABEL_TILE[1]]
/** A band of the canvas, pixels: one label. Two bands a face, three faces. */
const BAND_W = 1024
const BAND_H = 256
const BANDS = 6
const GLOW_PX = 10
const FALLBACK_FAMILY = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
const FOLLOW_TAU_S = 0.09
const FOLLOW_CUT = 6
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
  uniform float uCount[3];
  uniform float uBare[3];
  uniform vec2 uAnchor[3];
  uniform vec2 uFlip[3];
  uniform float uRadius;
  varying vec2 vFlip;
  varying vec2 vGrid;
  varying vec2 vText;
  varying vec2 vLocal;
  varying float vFace;
  varying float vCount;
  varying float vBare;
  varying float vStrength;
  void main() {
    int f = int(aFace + 0.5);
    vec2 local = aCorner * uRadius;
    vLocal = local;
    vGrid = uAt[f] + local;
    vText = vGrid + uAnchor[f];
    vFace = aFace;
    vCount = uCount[f];
    vBare = uBare[f];
    vStrength = uStrength[f];
    vFlip = uFlip[f];
    vec3 p = uCentre[f] + uU[f] * local.x + uV[f] * local.y;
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
  uniform vec3 uColour;
  uniform sampler2D uText;
  varying vec2 vFlip;
  varying vec2 vGrid;
  varying vec2 vText;
  varying vec2 vLocal;
  varying float vFace;
  varying float vCount;
  varying float vBare;
  varying float vStrength;
  ${WALL_TEXT_GLSL}
  void main() {
    vec2 w = max(fwidth(vGrid), vec2(1e-4));
    float r = length(vLocal);
    float fall = 1.0 - smoothstep(uSoftFrom, uRadius, r);
    if (fall <= 0.0) discard;
    vec2 centre = wallTextCentre(vText, uTile);
    vec2 t = wallTextUv(vText, centre, uBox, vFlip);
    float inside = wallTextInside(t) * uLabel;
    // Which of this face's labels this row shows: they take turns by rows.
    float row = floor(centre.y / max(uTile.y, 1e-3));
    float pick = mod(row, max(vCount, 1.0));
    float band = vFace * 2.0 + pick;
    // The canvas is read upside down (flipY): band 0 is its top, so the highest in v.
    vec2 uv = vec2(clamp(t.x, 0.0, 1.0), (${BANDS}.0 - 1.0 - band + clamp(t.y, 0.0, 1.0)) / ${BANDS}.0);
    vec2 tc = vec2(t.x, t.y / ${BANDS}.0);
    vec2 ink = textureGrad(uText, uv, dFdx(tc), dFdy(tc)).rg * inside;
    float core = ink.r, halo = ink.g;
    vec3 coreColour = vec3(1.0);
    vec2 toLine = abs(fract(vGrid + 0.5) - 0.5);
    vec2 line = 1.0 - smoothstep(w * 0.5, w * 1.6, toLine);
    float grid = max(line.x, line.y) * (1.0 - smoothstep(0.0, 0.1, halo));
    float shimmer = 1.0 + uShimmer * 0.28 * sin(uTime * 1.9 + (vGrid.x + vGrid.y) * 0.55);
    // Over an h13+ wall's own patch only the words: that wall is the patch.
    float wallA = (1.0 - vBare) * (uFill + grid * uGrid) * shimmer;
    float glowA = halo * 0.6;
    float a = max(wallA + glowA, core) * fall;
    vec3 colour = mix(uColour, coreColour, clamp(core + glowA * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(clamp(colour, 0.0, 64.0), clamp(a * vStrength, 0.0, 1.0));
  }
`

/** The labels' canvas and texture, made once for the page; null where there is no canvas. */
interface Board { canvas: HTMLCanvasElement; texture: Texture; drawnKey: string; real: boolean }
let board: Board | null | undefined

function boardOf(): Board | null {
  if (board !== undefined) return board
  try {
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null
    const g = canvas?.getContext('2d')
    if (!canvas || !g) { board = null; return null }
    canvas.width = BAND_W
    canvas.height = BAND_H * BANDS
    const texture = new CanvasTexture(canvas)
    texture.generateMipmaps = true
    texture.minFilter = LinearMipmapLinearFilter
    texture.magFilter = LinearFilter
    board = { canvas, texture, drawnKey: '', real: false }
    // Drawn again once the in-world typeface is in, if it was not when first drawn.
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    void fonts?.load(`400 64px "${WORLD_FAMILY}"`).then(() => { if (board) { board.real = true; board.drawnKey = '' } }, () => {})
    return board
  } catch { board = null; return null }
}

/** A key for what the faces say. */
const labelsKey = (faces: readonly WallLabel[][]): string => faces.map((ls) => ls.map((l) => `${l.head}\u0001${l.title}`).join('\u0002')).join('\u0003')

/** Every face's labels into the canvas: face f's in bands 2f and 2f + 1. */
function drawBoard(b: Board, faces: readonly WallLabel[][]): void {
  const g = b.canvas.getContext('2d')
  if (!g) return
  const family = b.real ? `"${WORLD_FAMILY}"` : FALLBACK_FAMILY
  g.globalCompositeOperation = 'source-over'
  g.shadowBlur = 0
  g.fillStyle = '#000'
  g.fillRect(0, 0, b.canvas.width, b.canvas.height)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const put = (text: string, px: number, x: number, y: number, spacing: number, maxW: number): void => {
    let size = px
    g.font = `400 ${size}px ${family}`
    const wide = (): number => g.measureText(text).width + spacing * size * Math.max(0, [...text].length - 1)
    while (wide() > maxW && size > 18) { size -= 2; g.font = `400 ${size}px ${family}` }
    const sp = `${(spacing * size).toFixed(1)}px`
    ;(g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = sp
    g.globalCompositeOperation = 'lighter'
    g.fillStyle = '#00ff00'
    g.shadowColor = '#00ff00'
    g.shadowBlur = GLOW_PX
    g.fillText(text, x, y)
    g.shadowBlur = 0
    g.fillStyle = '#ff0000'
    g.fillText(text, x, y)
    ;(g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '0px'
  }
  faces.forEach((labels, f) => labels.slice(0, 2).forEach((l, i) => {
    const top = (f * 2 + i) * BAND_H
    put(l.head, 46, BAND_W / 2, top + BAND_H * 0.27, 0.32, BAND_W * 0.7)
    put(l.title, 104, BAND_W / 2, top + BAND_H * 0.66, 0.1, BAND_W * 0.94)
  }))
  b.texture.needsUpdate = true
}

function makeMaterial(): ShaderMaterial {
  const b = boardOf()
  return new ShaderMaterial({
    uniforms: {
      uCentre: { value: [new Vector3(), new Vector3(), new Vector3()] },
      uU: { value: [new Vector3(), new Vector3(), new Vector3()] },
      uV: { value: [new Vector3(), new Vector3(), new Vector3()] },
      uAt: { value: [new Vector2(), new Vector2(), new Vector2()] },
      uStrength: { value: [0, 0, 0] },
      uCount: { value: [0, 0, 0] },
      uBare: { value: [0, 0, 0] },
      uAnchor: { value: [new Vector2(), new Vector2(), new Vector2()] },
      uFlip: { value: [new Vector2(), new Vector2(), new Vector2()] },
      uRadius: { value: HX_PATCH_RADIUS },
      uSoftFrom: { value: HX_PATCH_SOFT_FROM },
      uTime: { value: 0 },
      uShimmer: { value: 1 },
      uFill: { value: HX_FILL * 0.6 },
      uGrid: { value: HX_GRID * 0.6 },
      uLabel: { value: b ? 1 : 0 },
      uTile: { value: new Vector2(MARKER_LABEL_TILE[0], MARKER_LABEL_TILE[1]) },
      uBox: { value: new Vector2(MARKER_LABEL_BOX[0], MARKER_LABEL_BOX[1]) },
      uColour: { value: new Color(MARKER_WALL_COLOUR()) },
      uText: { value: b?.texture ?? null },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    ...ADD_NO_BLOOM,
  })
}

/** The words each face says, from the names known: yours here, and the next room's across each face. */
export function faceLabels(faces: readonly MarkerFace[], inside: string | null, next: Readonly<Record<string, string | null>>): WallLabel[][] {
  return faces.map((f) => wallLabels(inside, f.next ? next[roomKey(f.next)] ?? null : null))
}

/**
 * The words each face says, every tier (DECK-0010 §8.19.12.10): of the tiers a face bounds, the largest with a name on
 * either side. `here` is what you see at each tier where you stand (store/useMarkers.ts), the Grid's checked against
 * its read being of the room at your feet, as insideTitle does; `next` the names across.
 */
export function tierFaceLabels(faces: readonly TierFace[], at: Position, here: Readonly<Record<number, TierHere>>, gridInside: string | null, next: Readonly<Record<string, string | null>>): WallLabel[][] {
  const inside = (t: number): string | null => {
    if (t === 12) return gridInside
    const h = here[t]
    return h && inRoomAt(at, h.base, t) ? h.title : null
  }
  return faces.map((f) => faceWords(f, inside, (t, base) => next[nextKey(t, base)] ?? null))
}

export function MarkerWall({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const reduced = useReducedMotion()
  const calm = useRef(reduced)
  calm.current = reduced
  const mesh = useRef<Mesh>(null)
  const on = markerOn()
  const geometry = useMemo(() => wallGeometry(), [])
  const material = useMemo(() => makeMaterial(), [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  const keep = useMemo(() => ({
    origin: null as Position | null, madeFor: [null, -1, null, null] as [unknown, number, unknown, unknown],
    cursor: null as Position | null, target: [0, 0, 0] as [number, number, number], at: [0, 0, 0] as [number, number, number],
    placed: false, faces: [] as TierFace[], time: 0, version: -1,
    anchoredFor: null as Position | null, anchors: [[0, 0], [0, 0], [0, 0]] as [number, number][],
  }), [])
  const facing = useMemo(() => ({ axisW: new Vector3(), axisV: new Vector3(), toPatch: new Vector3(), eye: new Vector3(), right: new Vector3(), up: new Vector3() }), [])
  useFrame((state, delta) => {
    const m = mesh.current
    if (!m) return
    const k = keep
    const cs = useCyberspace.getState()
    const at = hxWallStand(cs)
    if (!at) { m.visible = false; k.placed = false; return }
    const ms = useMarkers.getState()
    const u = material.uniforms
    if (at !== k.cursor || ms.version !== k.version) {
      const moved = at !== k.cursor
      k.cursor = at
      k.version = ms.version
      if (moved) {
        const o = k.origin
        if (!o || [at.x - o.x, at.y - o.y, at.z - o.z].some((d) => d > REBASE || d < -REBASE)) { k.origin = { x: at.x, y: at.y, z: at.z }; k.placed = false }
        const og = k.origin!
        k.target[0] = Number(at.x - og.x) + 0.5; k.target[1] = Number(at.y - og.y) + 0.5; k.target[2] = Number(at.z - og.z) + 0.5
        k.faces = tierFaces(at)
      }
      // The name you see in the room you stand in, when its read is of that room; every tier's, the largest crossed.
      const gridHere = k.faces.length ? insideTitle(ms.room, ms.seen, at) : null
      const labels = tierFaceLabels(k.faces, at, ms.here, gridHere, ms.next)
      const counts = u.uCount.value as number[]
      labels.forEach((ls, f) => { counts[f] = ls.length })
      const b = boardOf()
      const key = labelsKey(labels)
      if (b && b.drawnKey !== key) { b.drawnKey = key; drawBoard(b, labels) }
    }
    const counts = u.uCount.value as number[]
    if (k.faces.every((f, i) => f.strength <= 0 || counts[i] === 0)) { m.visible = false; k.placed = false; return }
    const o = k.origin!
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
      for (let a = 0; a < 3; a++) { k.anchors[a][0] = wallTextAnchor(o[KEYS[a]], PERIOD[0]); k.anchors[a][1] = wallTextAnchor(o[KEYS[a]], PERIOD[1]) }
    }
    const strength = u.uStrength.value as number[]
    const bare = u.uBare.value as number[]
    m.updateWorldMatrix(true, false)
    const fc = facing
    const cam = state.camera
    cam.updateWorldMatrix(true, false)
    fc.right.setFromMatrixColumn(cam.matrixWorld, 0).normalize()
    fc.up.setFromMatrixColumn(cam.matrixWorld, 1).normalize()
    fc.eye.setFromMatrixPosition(cam.matrixWorld)
    const hxOn = useLayers.getState().hxWalls
    for (let f = 0; f < 3; f++) {
      const face = k.faces[f]
      strength[f] = face && counts[f] > 0 ? face.strength : 0
      if (strength[f] <= 0) continue
      const [ua, va] = FACE_AXES[face.axis]
      // On an h13+ line its own wall is the patch: only the words, a half row up from that wall's (HxWall LABEL_TILE).
      const onHx = hxOn && lineHeight(face.line) >= HX_MIN
      bare[f] = onHx ? 1 : 0
      const plane = Number(face.line - o[KEYS[face.axis]])
      ;(u.uCentre.value as Vector3[])[f].set(k.at[0], k.at[1], k.at[2]).setComponent(face.axis, plane)
      ;(u.uU.value as Vector3[])[f].set(0, 0, 0).setComponent(ua, 1)
      ;(u.uV.value as Vector3[])[f].set(0, 0, 0).setComponent(va, 1)
      ;(u.uAt.value as Vector2[])[f].set(k.at[ua], k.at[va])
      ;(u.uAnchor.value as Vector2[])[f].set(k.anchors[ua][0], k.anchors[va][1] + (onHx ? HX_TILE[1] * 0.5 : 0))
      // Which way the words read, from where the patch is as you see it (wallText.ts wallFlips: never mirrored).
      fc.axisW.setFromMatrixColumn(m.matrixWorld, ua).normalize()
      fc.axisV.setFromMatrixColumn(m.matrixWorld, va).normalize()
      fc.toPatch.copy((u.uCentre.value as Vector3[])[f]).applyMatrix4(m.matrixWorld).sub(fc.eye)
      wallFlips((u.uFlip.value as Vector2[])[f], fc.axisW, fc.axisV, fc.toPatch, fc.right, fc.up)
    }
    k.time += dt
    u.uTime.value = k.time
    u.uShimmer.value = calm.current ? 0 : 1
    m.visible = true
  })
  if (!on) return null
  return <mesh ref={mesh} name="region-marker-wall" geometry={geometry} material={material} renderOrder={6} frustumCulled={false} visible={false} matrixAutoUpdate={false} raycast={() => {}} />
}
