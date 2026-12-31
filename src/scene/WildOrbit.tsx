/**
 * WildOrbit.tsx - ORBIT: a watched wild well's whole path, drawn as a sprite's ROUTE is (scene/SpriteRoute.tsx): one
 * line, faint at HOME and brighter along the way, and the ring where the well is now. What path, and the VIEW that fits
 * it, are store/wildOrbit.ts.
 *
 * A wild well has no colour of its own, so the line is the pale white of the well's own ring. The path is written to
 * the buffer when it or the view changes; a frame moves only the ring. Shown only in the path's plane.
 */

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Line, LineBasicMaterial, Points, ShaderMaterial } from 'three'
import { alignTo, type ViewAxes } from '../lib/space'
import { stateAt } from '../lib/wildWells/wildWells'
import { useCyberspace } from '../store/useCyberspace'
import { useWildOrbit, type WildOrbitShown } from '../store/wildOrbit'
import { wildClock } from '../store/wildClock'
import { ROUTE_RING_PX, ROUTE_TOP, routeLight, type RouteFrame } from './SpriteRoute'

/** The line's colour at full: the pale white of a well's ring. */
const ORBIT_RGB: readonly [number, number, number] = [0.86, 0.9, 1]
const RING_GAIN = 2
const AXIS = { x: 0, y: 1, z: 2 } as const
const AMBIENT = { ambientGeometry: true }
const noRaycast = (): void => {}

/** A point `g` gibsons from the region's base (itself `base` gibsons from the frame's corner) in render cells. */
export function orbitPlace(out: Float32Array, o: number, base: readonly [number, number, number], g: ArrayLike<number>, go: number, f: RouteFrame): void {
  for (let k = 0; k < 3; k++) {
    const a = f.axis[k]
    out[o + k] = ((base[a] + g[go + a]) / f.cell - 0.5) * f.dir[k]
  }
}

const RING_VERTEX = /* glsl */ `
uniform float uSize;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize;
}`
const RING_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float ring = smoothstep(0.62, 0.72, r) * (1.0 - smoothstep(0.86, 0.98, r));
  float dot = 1.0 - smoothstep(0.16, 0.26, r);
  float a = max(ring, dot);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`

/** Reads only whether an orbit is shown: with none (nearly always) nothing here follows the view. */
export function WildOrbit({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const shown = useWildOrbit((s) => s.shown)
  return shown ? <WildOrbitDrawn axes={axes} shown={shown} /> : null
}

function WildOrbitDrawn({ axes, shown }: { axes: ViewAxes; shown: WildOrbitShown }): JSX.Element | null {
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const plane = useCyberspace((s) => s.anchorPlane)
  const here = shown.plane === plane
  const n = shown.points.length / 3

  const line = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3))
    g.setDrawRange(0, 0)
    return g
  }, [n])
  const ring = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(3), 3))
    return g
  }, [])
  const lineMaterial = useMemo(() => new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false, toneMapped: false }), [])
  const ringMaterial = useMemo(() => new ShaderMaterial({
    uniforms: { uSize: { value: ROUTE_RING_PX }, uColor: { value: new Color(ORBIT_RGB[0] * ROUTE_TOP * RING_GAIN, ORBIT_RGB[1] * ROUTE_TOP * RING_GAIN, ORBIT_RGB[2] * ROUTE_TOP * RING_GAIN) } },
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  }), [])
  const lineObject = useMemo(() => {
    const l = new Line(line, lineMaterial)
    l.frustumCulled = false
    l.raycast = noRaycast
    l.userData = AMBIENT
    l.renderOrder = 5
    return l
  }, [line, lineMaterial])
  const ringObject = useMemo(() => {
    const p = new Points(ring, ringMaterial)
    p.frustumCulled = false
    p.raycast = noRaycast
    p.userData = AMBIENT
    p.renderOrder = 6
    return p
  }, [ring, ringMaterial])
  useEffect(() => () => { line.dispose(); ring.dispose(); lineMaterial.dispose(); ringMaterial.dispose() }, [line, ring, lineMaterial, ringMaterial])

  const frame = useRef<RouteFrame | null>(null)
  const base = useRef<[number, number, number]>([0, 0, 0])
  const scratch = useMemo(() => ({ p: new Float64Array(6), v: new Float64Array(6) }), [])

  // The path, written again when it or the view changes: never per frame.
  useLayoutEffect(() => {
    if (!here) { frame.current = null; line.setDrawRange(0, 0); return }
    const w = shown.well
    const at = { x: alignTo(anchor.x, scaleExp), y: alignTo(anchor.y, scaleExp), z: alignTo(anchor.z, scaleExp) }
    const f: RouteFrame = { cell: 2 ** scaleExp, axis: [AXIS[axes.right.axis], AXIS[axes.up.axis], AXIS[axes.out.axis]], dir: [axes.right.dir, axes.up.dir, axes.out.dir], at }
    base.current = [Number(w.bx - at.x), Number(w.by - at.y), Number(w.bz - at.z)]
    const position = line.getAttribute('position') as BufferAttribute
    const colour = line.getAttribute('color') as BufferAttribute
    const p = position.array as Float32Array
    const c = colour.array as Float32Array
    const [r, g, b] = ORBIT_RGB.map((v) => v * ROUTE_TOP)
    for (let i = 0; i < n; i++) {
      orbitPlace(p, i * 3, base.current, shown.points, i * 3, f)
      const light = routeLight(n <= 1 ? 1 : i / (n - 1))
      c[i * 3] = r * light; c[i * 3 + 1] = g * light; c[i * 3 + 2] = b * light
    }
    line.setDrawRange(0, n)
    position.needsUpdate = true
    colour.needsUpdate = true
    frame.current = f
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, here, anchor.x, anchor.y, anchor.z, scaleExp, axes, line, n])

  // The ring, where the well is this frame.
  useFrame(() => {
    const f = frame.current
    if (!f) return
    stateAt(shown.well, wildClock.now(), scratch.p, scratch.v)
    const rp = ring.getAttribute('position') as BufferAttribute
    orbitPlace(rp.array as Float32Array, 0, base.current, scratch.p, 0, f)
    rp.needsUpdate = true
  })

  if (!here) return null
  return (
    <>
      <primitive object={lineObject} />
      <primitive object={ringObject} />
    </>
  )
}
