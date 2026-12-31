/**
 * OrbitTube.tsx - the parking tube round a gravity well (owner, RULED 2026-12-31; onosendai/orbits-2026-12-31/RULES.md
 * section 3), on unless orbitSwitch.ts says off: a ring of outlined equilateral triangles standing across the lane like gates, every one
 * pointing at the core, a small dot at each corner, three faint rails joining the corners into one tube. Thin glowing
 * lines in the wells' blue, never filled. Where it is, how big and whether you are held are store/shipOrbit.ts's.
 *
 * | Part | Look |
 * |---|---|
 * | the ring | at about a third of its brightness |
 * | ahead of you | the arc just ahead brightest, a soft wave running along it the way you circle, at about twice your speed; held still under reduced motion |
 * | held | the nearest triangles flash once, in sequence outward from you |
 * | near the eye | each line fades within a couple of gibsons of the camera, so the gates pass round you, never through your view |
 *
 * No text, no HUD. Two draws (the lines and the dots), made once per size of ring; a frame writes a matrix and a few
 * uniforms. For you alone: left out of the wells' and the windows' live views (portalRegistry keepOutOfViews).
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Group, LineSegments, Matrix4, Points, ShaderMaterial, type PerspectiveCamera } from 'three'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { keepOutOfViews } from './portalRegistry'
import { reducedMotionNow } from '../lib/reducedMotion'
import type { Position, ViewAxes } from '../lib/space'
import { orbitTube } from '../store/shipOrbit'

/** The wells' blue, and how bright the ring is away from you (a third). */
const BLUE = [0.32, 0.62, 1.0] as const
const BASE = 0.33
/** The rails, as a share of the triangles' brightness. */
const RAIL = 0.35

const LINE_VERTEX = `
attribute float aAngle;
attribute float aRail;
uniform float uShip;
uniform float uPhase;
uniform float uSpan;
uniform float uFlash;
uniform float uFade;
varying float vB;
const float PI = 3.141592653589793;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // How far ahead of you round the ring, the way you circle: 0 to 2 PI.
  float d = mod(aAngle - uShip + 4.0 * PI, 2.0 * PI);
  float span = max(uSpan, 1e-4);
  float ahead = exp(-d / span) + exp(-(2.0 * PI - d) / (span * 0.35)) * 0.6;
  // The wave: bands running forward from you at twice your pace (uPhase), only over the arc ahead.
  float wave = 0.5 + 0.5 * cos((d - uPhase) / span * 1.6);
  float lit = clamp(${BASE.toFixed(2)} + (1.0 - ${BASE.toFixed(2)}) * ahead * (0.55 + 0.45 * wave), 0.0, 1.0);
  // Caught: the nearest triangles flash once, in sequence outward from you (uFlash: how far out the flash is, in spans).
  float near = min(d, 2.0 * PI - d) / span;
  float flash = uFlash > 0.0 ? max(0.0, 1.0 - abs(near - uFlash) * 0.8) * clamp(1.0 - uFlash / 6.0, 0.0, 1.0) : 0.0;
  // Never through the eye: faded within a couple of gibsons of the camera.
  float away = length(mv.xyz);
  vB = uFade * (lit + flash * 1.5) * mix(1.0, ${RAIL.toFixed(2)}, aRail) * smoothstep(0.6, 2.4, away);
  gl_Position = projectionMatrix * mv;
}`
const LINE_FRAGMENT = `
varying float vB;
void main() {
  float b = clamp(vB, 0.0, 4.0);
  if (b < 0.004) discard;
  gl_FragColor = vec4(clamp(vec3(${BLUE.join(', ')}) * b * 1.4, 0.0, 64.0), 1.0);
  #include <colorspace_fragment>
}`
const DOT_VERTEX = `
attribute float aAngle;
uniform float uShip;
uniform float uSpan;
uniform float uFade;
uniform float uPx;
varying float vB;
const float PI = 3.141592653589793;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = mod(aAngle - uShip + 4.0 * PI, 2.0 * PI);
  float ahead = exp(-d / max(uSpan, 1e-4));
  float away = max(length(mv.xyz), 1e-3);
  vB = uFade * clamp(${BASE.toFixed(2)} + (1.0 - ${BASE.toFixed(2)}) * ahead, 0.0, 1.0) * smoothstep(0.6, 2.4, away);
  // About a fifth of a gibson across, never under two pixels nor over seven.
  gl_PointSize = clamp(0.22 * uPx / away, 2.0, 7.0);
  gl_Position = projectionMatrix * mv;
}`
const DOT_FRAGMENT = `
varying float vB;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = dot(c, c);
  if (r > 1.0 || vB < 0.004) discard;
  float b = clamp(vB, 0.0, 4.0) * (1.0 - smoothstep(0.35, 1.0, r));
  gl_FragColor = vec4(clamp(mix(vec3(${BLUE.join(', ')}), vec3(0.85, 0.93, 1.0), 0.6) * b * 1.6, 0.0, 64.0), 1.0);
  #include <colorspace_fragment>
}`

/**
 * The tube of `count` triangles round a ring of radius `R`, half-width `w`, in the ring's own frame (x along e1, y along
 * e2, z along the plane's normal): each triangle's apex toward the centre, its base outward, standing across the lane.
 */
export function tubeGeometry(R: number, w: number, count: number): { lines: BufferGeometry; dots: BufferGeometry } {
  const corner = (k: number, j: number): [number, number, number, number] => {
    const th = (2 * Math.PI * k) / count
    const c = Math.cos(th), s = Math.sin(th)
    // In the triangle's plane: out from the centre (radial) and along the normal.
    const out = j === 0 ? -w : w / 2
    const up = j === 0 ? 0 : j === 1 ? (w * Math.sqrt(3)) / 2 : (-w * Math.sqrt(3)) / 2
    return [(R + out) * c, (R + out) * s, up, th]
  }
  const pos: number[] = [], ang: number[] = [], rail: number[] = []
  const dotPos: number[] = [], dotAng: number[] = []
  const add = (a: [number, number, number, number], b: [number, number, number, number], isRail: number): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2])
    // A rail's far end keeps the near end's angle unwrapped, so its brightness runs along it smoothly.
    ang.push(a[3], b[3] < a[3] && isRail ? b[3] + 2 * Math.PI : b[3])
    rail.push(isRail, isRail)
  }
  for (let k = 0; k < count; k++) {
    const t = [corner(k, 0), corner(k, 1), corner(k, 2)]
    add(t[0], t[1], 0); add(t[1], t[2], 0); add(t[2], t[0], 0)
    const n = [corner((k + 1) % count, 0), corner((k + 1) % count, 1), corner((k + 1) % count, 2)]
    for (let j = 0; j < 3; j++) {
      add(t[j], n[j], 1)
      dotPos.push(t[j][0], t[j][1], t[j][2]); dotAng.push(t[j][3])
    }
  }
  const lines = new BufferGeometry()
  lines.setAttribute('position', new Float32BufferAttribute(pos, 3))
  lines.setAttribute('aAngle', new Float32BufferAttribute(ang, 1))
  lines.setAttribute('aRail', new Float32BufferAttribute(rail, 1))
  const dots = new BufferGeometry()
  dots.setAttribute('position', new Float32BufferAttribute(dotPos, 3))
  dots.setAttribute('aAngle', new Float32BufferAttribute(dotAng, 1))
  return { lines, dots }
}

/** Frames drawn, for a probe. */
export const orbitTubeStats = { frames: 0 }

export function OrbitTube({ axes }: { axes: ViewAxes }): JSX.Element {
  const group = useRef<Group>(null)
  const kit = useMemo(() => {
    const uniforms = { uShip: { value: 0 }, uPhase: { value: 0 }, uSpan: { value: 0.3 }, uFlash: { value: 0 }, uFade: { value: 0 }, uPx: { value: 400 } }
    const common = { transparent: true, depthWrite: false, toneMapped: false, fog: false, blending: AdditiveBlending } as const
    const lineMat = new ShaderMaterial({ vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, uniforms, ...common })
    const dotMat = new ShaderMaterial({ vertexShader: DOT_VERTEX, fragmentShader: DOT_FRAGMENT, uniforms, ...common })
    const lines = new LineSegments(new BufferGeometry(), lineMat)
    const dots = new Points(new BufferGeometry(), dotMat)
    for (const o of [lines, dots]) { o.frustumCulled = false; o.raycast = () => {}; o.renderOrder = 4; o.matrixAutoUpdate = false }
    return {
      uniforms, lineMat, dotMat, lines, dots,
      size: '', phase: 0,
      base: new Matrix4(), ring: new Matrix4(), was: { anchor: null as Position | null, drawn: null as Position | null, zoom: NaN, axes: null as ViewAxes | null },
    }
  }, [])
  useEffect(() => () => { kit.lines.geometry.dispose(); kit.dots.geometry.dispose(); kit.lineMat.dispose(); kit.dotMat.dispose() }, [kit])
  useEffect(() => (group.current ? keepOutOfViews(group.current) : undefined), [])
  useFrame((state, delta) => {
    const g = group.current
    if (!g) return
    const t = orbitTube
    const on = t.fade > 0 && t.key !== '' && t.anchor !== null && t.R > 0
    if (g.visible !== on) g.visible = on
    if (!on) return
    orbitTubeStats.frames++
    const size = `${t.R}|${t.w}|${t.count}`
    if (size !== kit.size) {
      kit.size = size
      const made = tubeGeometry(t.R, t.w, t.count)
      kit.lines.geometry.dispose(); kit.dots.geometry.dispose()
      kit.lines.geometry = made.lines
      kit.dots.geometry = made.dots
    }
    const zoom = drawnScale()
    const was = kit.was
    const at = t.anchor as Position
    const drawn = drawnAnchor()
    // The walk hands a fresh anchor every frame: worked out again only when it is another gibson (or the zoom, the axes).
    if (!was.anchor || was.anchor.x !== at.x || was.anchor.y !== at.y || was.anchor.z !== at.z || was.drawn !== drawn || was.zoom !== zoom || was.axes !== axes) {
      originMatrix(at, axes, zoom, kit.base, [0, 0, 0])
      kit.base.multiply(HALF)
      was.anchor = { ...at }; was.drawn = drawn; was.zoom = zoom; was.axes = axes
    }
    // The ring's frame at its centre, in cyberspace axes: x e1, y e2, z the normal.
    const e1 = t.e1, e2 = t.e2, n = t.n
    kit.ring.set(
      e1[0], e2[0], n[0], t.c[0],
      e1[1], e2[1], n[1], t.c[1],
      e1[2], e2[2], n[2], t.c[2],
      0, 0, 0, 1,
    )
    kit.ring.premultiply(kit.base)
    kit.lines.matrix.copy(kit.ring); kit.lines.matrixWorldNeedsUpdate = true
    kit.dots.matrix.copy(kit.ring); kit.dots.matrixWorldNeedsUpdate = true
    const u = kit.uniforms
    const span = Math.max(0.05, Math.min(0.9, (6 * 2 * Math.PI) / Math.max(24, t.count)))
    u.uSpan.value = span
    u.uShip.value = t.ship
    // Eased, so it comes and goes softly, never a pop.
    u.uFade.value = t.fade * t.fade * (3 - 2 * t.fade)
    // At twice your speed round the ring, as an angle; still under reduced motion.
    if (!reducedMotionNow()) kit.phase = (kit.phase + Math.min(0.1, delta) * 2 * (Math.max(0.5, t.speed) / t.R)) % (2 * Math.PI * 1000)
    u.uPhase.value = kit.phase % (span * 2 * Math.PI / 1.6)
    u.uFlash.value = t.held && t.heldFor < 0.8 ? 0.01 + t.heldFor * 9 : 0
    const cam = state.camera as PerspectiveCamera
    u.uPx.value = state.size.height / (2 * Math.tan(((cam.fov ?? 60) * Math.PI) / 360)) / 2 ** zoom
  })
  return (
    <group ref={group} name="orbit-tube" visible={false}>
      <primitive object={kit.lines} />
      <primitive object={kit.dots} />
    </group>
  )
}

/** A gibson's middle from its low corner. */
const HALF = new Matrix4().makeTranslation(0.5, 0.5, 0.5)
