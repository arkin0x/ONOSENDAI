/**
 * BlockStars.tsx - the block stars (lib/blockStars/stars.ts): the Bitcoin
 * blocks nearest you, as their HYPERSPACE stops, drawn as twinkling points of
 * light on a far sky in their true direction from you. One draw, a fixed
 * number of points, no work on the page's thread per frame but a few
 * numbers: the twinkle and the shift as you travel are the shader's.
 *
 * On for everyone, with its own Settings row, "Block stars" (store/useLayers.ts
 * blockStars, hud/ViewPanel.tsx), on by default and kept per device.
 *
 * The stops are the line the app already holds (store/useHyperspace.ts
 * getStopIndex). It is handed to the worker (workers/blockStars.worker.ts)
 * once it is there, and again when it has grown, copied a slice per task
 * (LineCopy) so the load never holds a frame; the worker picks the
 * nearest PORT_STARS ports and LANDFALL_STARS landfalls again whenever you
 * have moved REPICK_SHARE of the nearer group's farthest star (needsRepick,
 * StarField.reach).
 *
 * The sky is drawn behind everything (on the far plane, depth tested, writing
 * no depth), so blocks, shards and Earth hide the stars behind them. No fog,
 * no tone mapping, and the bloom's tag in the alpha is left as it was, so a
 * star never blooms into a blob.
 *
 * Never a NaN: each field is made safe before it is drawn (saneField), the
 * shift and the clock are held to finite ranges (safeShift, twinkleTime), and
 * the shader hides any star it cannot place and clamps every size and light
 * (starVertex is its twin, for the tests). A NaN pixel is what the bloom
 * spread into black squares on phones once.
 *
 * A pick that fails (the worker throws or dies) is tried again on your next
 * move (wantsPick), never left stuck until a reload.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, CustomBlending, AddEquation, DynamicDrawUsage, Matrix3, OneFactor, Points, ShaderMaterial, SrcAlphaFactor, ZeroFactor } from 'three'
import type { ViewAxes } from '../lib/space'
import { getStopIndex, useHyperspace } from '../store/useHyperspace'
import { useCyberspace } from '../store/useCyberspace'
import { drawnAnchor } from './TerrainLayer'
import { HANDOVER_ROWS, LANDFALL_STARS, LineCopy, PORT_STARS, STAR_POINT_MAX, STAR_SIZE_MAX, axesRows, safeShift, saneField, twinkleTime, wantsPick, type PickState, type StarField } from '../lib/blockStars/stars'
import { useLayers } from '../store/useLayers'
import type { StarAnswer, StarAsk, StarFailed, StarLine, StarLineTaken, StarReady } from '../workers/blockStars.worker'

/** Above this zoom the stops themselves are in view (scene/StopField.tsx): no sky of them. */
export const STARS_MAX_SCALE = 40
/** Once loaded, the line is handed to the worker again when it has grown by this many stops (while loading: by a quarter). */
export const LINE_REGROW = 5000
/** How long the sky takes to come in the first time, ms. */
const SHOW_MS = 1500
/** How often the line's size is looked at, ms. */
const LINE_LOOK_MS = 2000

/** What the last answers took, for the preview's own readout and the measurements (window.__blockStars). */
export const starStats = { lineMs: 0, lineStops: 0, pickMs: [] as number[], picks: 0, drawn: 0, near: 0, far: 0, frames: 0, frameMs: 0, failures: 0 }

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
  // A star that cannot be placed (on top of you, or a number gone bad: NaN fails both tests) gives no light.
  bool placed = m > 1e-30 && m < 1e34;
  vec3 dir = placed ? normalize(rel / m) : vec3(0.0, 0.0, 1.0);
  // Its direction in the scene, on the far plane: never in front of anything.
  vec3 sceneDir = uAxes * dir;
  vec4 view = viewMatrix * vec4(sceneDir, 0.0);
  gl_Position = projectionMatrix * vec4(view.xyz * 1000.0, 1.0);
  gl_Position.z = gl_Position.w * 0.999999;
  // Nearer stars of each group (ports, landfalls) a little larger and brighter; each group's farthest fade out, so a new pick never pops one in.
  float t = clamp(aDepth, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.85, 1.0, t);
  // Twinkle: a gentle dimming, its speed, phase and depth the block's own.
  float size = clamp(aLook.x, 0.0, ${STAR_SIZE_MAX.toFixed(2)});
  float rate = clamp(aLook.y, 0.0, 4.0);
  float phase = clamp(aLook.z, 0.0, 6.2832);
  float dim = clamp(aLook.w, 0.0, 0.5);
  float tw = 1.0 - dim * (0.5 + 0.5 * sin(uTime * rate + phase));
  vAlpha = placed ? clamp(mix(1.0, 0.4, sqrt(t)) * edge * tw, 0.0, 1.0) : 0.0;
  vColour = clamp(aTint, 0.0, 1.0);
  gl_PointSize = clamp(size * mix(1.15, 0.85, t) * clamp(uPx, 0.5, 4.0), 1.0, ${STAR_POINT_MAX.toFixed(1)});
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
  float a = clamp(core * core * clamp(vAlpha, 0.0, 1.0) * clamp(uShow, 0.0, 1.0) * 1.35, 0.0, 1.0);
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
  const on = useLayers((s) => s.blockStars)
  return on ? <StarSky axes={axes} /> : null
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
  const asked = useRef<PickState & { gen: number }>({ gen: 0, busy: false, at: null, failedAt: null })
  const shownAt = useRef<number | null>(null)
  const anchorMemo = useRef<{ anchor: unknown; at: [number, number, number] }>({ anchor: null, at: [0, 0, 0] })

  useEffect(() => {
    // No workers here (an old browser, a test under node): no sky, nothing else changes.
    if (typeof Worker === 'undefined') return
    const w = new Worker(new URL('../workers/blockStars.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    // A pick that failed: free to ask again, but only once you have moved from where it failed.
    const failed = (): void => {
      const a = asked.current
      a.busy = false
      a.failedAt = a.at
      a.at = null
      starStats.failures++
    }
    w.onerror = (e) => { e.preventDefault(); failed() }
    w.onmessageerror = failed
    w.onmessage = (e: MessageEvent<StarAnswer | StarLineTaken | StarReady | StarFailed>) => {
      const m = e.data
      if (m.type === 'failed') {
        // The line itself could not be taken: hand it over again at the next look.
        if (m.what === 'line') { if (++lineFailures <= 3) lineCount.current = 0 }
        else if (m.gen === asked.current.gen) failed()
        return
      }
      if (m.type === 'line-taken') {
        starStats.lineMs = m.ms; starStats.lineStops = m.count
        // A new line: pick again from where you are.
        asked.current.at = null
        return
      }
      if (m.type !== 'field') return
      asked.current.busy = false
      if (m.gen !== asked.current.gen) return
      asked.current.failedAt = null
      starStats.pickMs.push(m.ms); if (starStats.pickMs.length > 100) starStats.pickMs.shift(); starStats.picks++; starStats.drawn = m.field.count; starStats.near = m.field.near; starStats.far = m.field.far
      const f = saneField(m.field)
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
    // The line, handed over once it is there and again once it has grown: copied a slice per task, so no frame waits on it.
    let sentReady = false
    let lineFailures = 0
    let copy: LineCopy | null = null
    let slice: ReturnType<typeof setTimeout> | null = null
    let gone = false
    const copyOn = (): void => {
      slice = null
      if (gone || !copy) return
      if (!copy.step(HANDOVER_ROWS)) { slice = setTimeout(copyOn, 0); return }
      const c = copy
      copy = null
      const line: StarLine = { type: 'line', count: c.count, coords: c.coords.buffer as ArrayBuffer, looks: c.looks.buffer as ArrayBuffer, heights: c.heights.buffer as ArrayBuffer, kinds: c.kinds.buffer as ArrayBuffer }
      w.postMessage(line, [line.coords, line.looks, line.heights, line.kinds])
    }
    const sendLine = (): void => {
      // One handover at a time; a line that grows meanwhile is taken at a later look.
      if (copy) return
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
      copy = new LineCopy(index, n)
      slice = setTimeout(copyOn, 0)
    }
    sendLine()
    const timer = setInterval(sendLine, LINE_LOOK_MS)
    const unsub = useHyperspace.subscribe((s, p) => { if (s.sync.status !== p.sync.status) sendLine() })
    // DEV window handle, the house pattern (__store): the browser probe reads the timings and hides the sky to compare.
    if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __blockStars: starStats, __blockStarsPoints: points })
    return () => { gone = true; if (slice !== null) clearTimeout(slice); copy = null; clearInterval(timer); unsub(); w.terminate(); worker.current = null; points.geometry.dispose(); material.dispose() }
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
    if (worker.current && lineCount.current > 0 && wantsPick(a, field.current?.reach ?? 0, at)) {
      a.gen++; a.busy = true; a.at = at; a.failedAt = null
      const ask: StarAsk = { type: 'pick', gen: a.gen, at, ports: PORT_STARS, landfalls: LANDFALL_STARS }
      worker.current.postMessage(ask)
    }
    const f = field.current
    if (!f) return
    u.uShift.value = safeShift(f, at)
    axesMatrix(axes, u.uAxes.value as Matrix3)
    u.uTime.value = twinkleTime(time)
    u.uPx.value = gl.getPixelRatio()
    u.uShow.value = shownAt.current === null ? 0 : Math.min(1, (performance.now() - shownAt.current) / SHOW_MS)
  }

  return <primitive object={points} visible={scaleExp <= STARS_MAX_SCALE} />
}
