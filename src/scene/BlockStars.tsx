/**
 * BlockStars.tsx - the block stars (lib/blockStars/stars.ts): the Bitcoin
 * blocks nearest you, as their HYPERSPACE stops, drawn as twinkling points of
 * light on a far sky in their true direction from you. One draw, a fixed
 * number of points, no work on the page's thread per frame but a few
 * numbers: the twinkle and the shift as you travel are the shader's.
 *
 * Preview only for now: `?blockstars=1` on a preview or local build
 * (lib/blockStars/switch.ts).
 *
 * The stops are the line the app already holds (store/useHyperspace.ts
 * getStopIndex). It is handed to the worker (workers/blockStars.worker.ts)
 * once it is there, and again when it has grown; the worker picks the
 * nearest PORT_STARS ports and LANDFALL_STARS landfalls again whenever you
 * have moved REPICK_SHARE of the nearer group's farthest star (needsRepick,
 * StarField.reach).
 *
 * The sky is drawn behind everything (on the far plane, depth tested, writing
 * no depth), so blocks, shards and Earth hide the stars behind them. No fog,
 * no tone mapping, and the bloom's tag in the alpha is left as it was, so a
 * star never blooms into a blob.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, CustomBlending, AddEquation, DynamicDrawUsage, Matrix3, OneFactor, Points, ShaderMaterial, SrcAlphaFactor, ZeroFactor } from 'three'
import type { ViewAxes } from '../lib/space'
import { getStopIndex, useHyperspace } from '../store/useHyperspace'
import { useCyberspace } from '../store/useCyberspace'
import { drawnAnchor } from './TerrainLayer'
import { LANDFALL_STARS, LOOK_BYTES, PORT_STARS, axesRows, needsRepick, shiftOf, type StarField } from '../lib/blockStars/stars'
import { blockStarsOn } from '../lib/blockStars/switch'
import type { StarAnswer, StarAsk, StarLine, StarLineTaken, StarReady } from '../workers/blockStars.worker'

/** Above this zoom the stops themselves are in view (scene/StopField.tsx): no sky of them. */
export const STARS_MAX_SCALE = 40
/** Once loaded, the line is handed to the worker again when it has grown by this many stops (while loading: by a quarter). */
export const LINE_REGROW = 5000
/** How long the sky takes to come in the first time, ms. */
const SHOW_MS = 1500
/** How often the line's size is looked at, ms. */
const LINE_LOOK_MS = 2000

/** What the last answers took, for the preview's own readout and the measurements (window.__blockStars). */
export const starStats = { lineMs: 0, lineStops: 0, pickMs: [] as number[], picks: 0, drawn: 0, near: 0, far: 0, frames: 0, frameMs: 0 }

const vertex = /* glsl */ `
attribute vec4 aLook;
attribute vec3 aTint;
attribute float aDepth;
uniform vec3 uShift;
uniform mat3 uAxes;
uniform float uTime;
uniform float uPx;
varying vec3 vColour;
varying float vAlpha;
void main() {
  // Where the star is seen from now, in the field's unit (every length 1 or less: no large numbers here).
  // Landfalls near Earth can be 2^-34 of the farthest port: scaled by the largest part first, so the length is never tiny.
  vec3 rel = position - uShift;
  float m = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  vec3 dir = m > 1e-30 ? normalize(rel / m) : vec3(0.0, 0.0, 1.0);
  // Its direction in the scene, on the far plane: never in front of anything.
  vec3 sceneDir = uAxes * dir;
  vec4 view = viewMatrix * vec4(sceneDir, 0.0);
  gl_Position = projectionMatrix * vec4(view.xyz * 1000.0, 1.0);
  gl_Position.z = gl_Position.w * 0.999999;
  // Nearer stars of each group (ports, landfalls) a little larger and brighter; each group's farthest fade out, so a new pick never pops one in.
  float t = clamp(aDepth, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.85, 1.0, t);
  // Twinkle: a gentle dimming, its speed, phase and depth the block's own.
  float tw = 1.0 - aLook.w * (0.5 + 0.5 * sin(uTime * aLook.y + aLook.z));
  vAlpha = clamp(mix(1.0, 0.4, sqrt(t)) * edge * tw, 0.0, 1.0);
  vColour = clamp(aTint, 0.0, 1.0);
  gl_PointSize = max(aLook.x * mix(1.15, 0.85, t) * uPx, 1.0);
}
`

const fragment = /* glsl */ `
uniform float uShow;
varying vec3 vColour;
varying float vAlpha;
void main() {
  // A round point, bright at its centre, soft to its edge.
  vec2 c = gl_PointCoord - vec2(0.5);
  float r = clamp(length(c) * 2.0, 0.0, 1.0);
  float core = 1.0 - smoothstep(0.0, 1.0, r);
  // A third brighter than the plain core, still with no halo beyond the point.
  float a = clamp(core * core * vAlpha * uShow * 1.35, 0.0, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(clamp(vColour, 0.0, 1.0), a);
}
`

function makeMaterial(): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uShift: { value: [0, 0, 0] },
      uAxes: { value: new Matrix3() },
      uTime: { value: 0 },
      uPx: { value: 1 },
      uShow: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: false,
    // Light added over what is behind; the alpha (the bloom's tag) left as it was.
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: SrcAlphaFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
  })
  m.name = 'block-stars'
  return m
}

/** The rotation from cyberspace axes to the scene's, as the scene places everything (TerrainLayer originMatrix). */
export function axesMatrix(axes: ViewAxes, out: Matrix3): Matrix3 {
  const e = axesRows(axes)
  return out.set(e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8])
}

export function BlockStars({ axes }: { axes: ViewAxes }): JSX.Element | null {
  return blockStarsOn() ? <StarSky axes={axes} /> : null
}

function StarSky({ axes }: { axes: ViewAxes }): JSX.Element {
  const material = useMemo(makeMaterial, [])
  const points = useMemo(() => {
    // Buffers of the most stars there can be, made once and filled again at each pick: never a new one on the graphics card.
    const most = PORT_STARS + LANDFALL_STARS
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(most * 3), 3).setUsage(DynamicDrawUsage))
    g.setAttribute('aLook', new BufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage))
    g.setAttribute('aTint', new BufferAttribute(new Float32Array(most * 3), 3).setUsage(DynamicDrawUsage))
    g.setAttribute('aDepth', new BufferAttribute(new Float32Array(most), 1).setUsage(DynamicDrawUsage))
    g.setDrawRange(0, 0)
    const p = new Points(g, material)
    p.frustumCulled = false
    p.matrixAutoUpdate = false
    p.renderOrder = -10
    p.raycast = () => {}
    p.name = 'block-stars'
    return p
  }, [material])
  const gl = useThree((s) => s.gl)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const field = useRef<StarField | null>(null)
  const worker = useRef<Worker | null>(null)
  const lineCount = useRef(0)
  const asked = useRef<{ gen: number; busy: boolean; at: [number, number, number] | null }>({ gen: 0, busy: false, at: null })
  const shownAt = useRef<number | null>(null)
  const anchorMemo = useRef<{ anchor: unknown; at: [number, number, number] }>({ anchor: null, at: [0, 0, 0] })

  useEffect(() => {
    const w = new Worker(new URL('../workers/blockStars.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onmessage = (e: MessageEvent<StarAnswer | StarLineTaken | StarReady>) => {
      const m = e.data
      if (m.type === 'line-taken') {
        starStats.lineMs = m.ms; starStats.lineStops = m.count
        // A new line: pick again from where you are.
        asked.current.at = null
        return
      }
      if (m.type !== 'field') return
      asked.current.busy = false
      if (m.gen !== asked.current.gen) return
      starStats.pickMs.push(m.ms); starStats.picks++; starStats.drawn = m.field.count; starStats.near = m.field.near; starStats.far = m.field.far
      const f = m.field
      field.current = f
      const g = points.geometry
      const count = Math.min(f.count, PORT_STARS + LANDFALL_STARS)
      const fill = (name: string, from: Float32Array, size: number): void => {
        const at = g.getAttribute(name) as BufferAttribute
        ;(at.array as Float32Array).set(from.subarray(0, count * size))
        at.clearUpdateRanges()
        at.addUpdateRange(0, count * size)
        at.needsUpdate = true
      }
      fill('position', f.places, 3)
      fill('aLook', f.looks, 4)
      fill('aTint', f.tints, 3)
      fill('aDepth', f.depths, 1)
      g.setDrawRange(0, count)
      if (shownAt.current === null) shownAt.current = performance.now()
    }
    // The line, handed over once it is there and again once it has grown.
    let sentReady = false
    const sendLine = (): void => {
      const index = getStopIndex()
      const n = index.size
      // While the line loads, again only once it has grown by a quarter, so a first visit's load is a few handovers, not dozens.
      const ready = useHyperspace.getState().sync.status === 'ready'
      const had = lineCount.current
      if (n === 0 || n <= had) return
      if (had > 0 && !ready && n < had * 1.25) return
      if (had > 0 && ready && sentReady && n - had < LINE_REGROW) return
      lineCount.current = n
      sentReady = ready
      const coords = index.coords.slice(0, n * 32)
      const looks = new Uint8Array(n * LOOK_BYTES)
      const merkles = index.merkles
      for (let r = 0; r < n; r++) {
        const o = r * 32 + 31, l = r * LOOK_BYTES
        for (let i = 0; i < LOOK_BYTES; i++) looks[l + i] = merkles[o - i]
      }
      const heights = index.heights.slice(0, n)
      const kinds = index.kinds.slice(0, n)
      const line: StarLine = { type: 'line', count: n, coords: coords.buffer, looks: looks.buffer, heights: heights.buffer, kinds: kinds.buffer }
      w.postMessage(line, [coords.buffer, looks.buffer, heights.buffer, kinds.buffer])
    }
    sendLine()
    const timer = setInterval(sendLine, LINE_LOOK_MS)
    const unsub = useHyperspace.subscribe((s, p) => { if (s.sync.status !== p.sync.status) sendLine() })
    // DEV window handle, the house pattern (__store): the browser probe reads the timings and hides the sky to compare.
    if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __blockStars: starStats, __blockStarsPoints: points })
    return () => { clearInterval(timer); unsub(); w.terminate(); worker.current = null; points.geometry.dispose(); material.dispose() }
  }, [material, points])

  useFrame((state) => {
    const started = performance.now()
    tick(state.clock.elapsedTime)
    starStats.frames++; starStats.frameMs += performance.now() - started
  })

  function tick(time: number): void {
    const u = material.uniforms
    const anchor = drawnAnchor()
    const memo = anchorMemo.current
    if (memo.anchor !== anchor) { memo.anchor = anchor; memo.at = [Number(anchor.x), Number(anchor.y), Number(anchor.z)] }
    const at = memo.at
    const a = asked.current
    if (worker.current && lineCount.current > 0 && !a.busy && needsRepick(a.at, field.current?.reach ?? 0, at)) {
      a.gen++; a.busy = true; a.at = at
      const ask: StarAsk = { type: 'pick', gen: a.gen, at, ports: PORT_STARS, landfalls: LANDFALL_STARS }
      worker.current.postMessage(ask)
    }
    const f = field.current
    if (!f) return
    u.uShift.value = shiftOf(f, at)
    axesMatrix(axes, u.uAxes.value as Matrix3)
    u.uTime.value = time
    u.uPx.value = gl.getPixelRatio()
    u.uShow.value = shownAt.current === null ? 0 : Math.min(1, (performance.now() - shownAt.current) / SHOW_MS)
  }

  return <primitive object={points} visible={scaleExp <= STARS_MAX_SCALE} />
}
