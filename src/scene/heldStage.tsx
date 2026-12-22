/**
 * heldStage.tsx - one WebGL context for every held thing (owner, 2026-12-16: "put all held items into a single shared
 * context. If it's one context separate from the main scene, that's fine for now").
 *
 * The Compiler, the Quarry Charge, a beacon flare, a shard in hand, the Genesis shard and the swarm pod's launch panel
 * (terrain/Held*.tsx) each had a <Canvas> of its own: a context each, with its own drawing buffers, kept a while after
 * it was hidden (scene/canvasKeep.ts). A laptop could hold five of them beside the main scene; Chrome keeps about 16
 * contexts a page and a phone fewer, and going over drops the oldest, which may be the main scene's. The owner's phone
 * at block 101 (?diag=1, 2026-12-06) held two hidden ones, about 46 MB of the page's 54 MB of canvases.
 *
 * Now each held thing is a view (HeldView): its box in the page stays exactly where and as it was (the same element,
 * the same sway, dip, breathing and hiding rules, all CSS), and its scene (its lights, its model, its own camera,
 * its motion) is mounted in one shared canvas, each view in a scene of its own (an R3F portal), so its lights and its
 * camera are its own as before. Only one thing is in hand at a time, so the one canvas is moved into the box of the
 * view that shows, sized to it, and draws that view alone: what the page composites is the same canvas, at the same
 * size and ratio, in the same place in the same box as before, so it looks exactly as it did (the before and after
 * shots, scripts/held-canvas-shots.mjs). A view's own pacing is kept: it asks for a frame only while it shows and
 * something changed, and a view that does not show asks for none.
 *
 * Shared: the renderer, its pixel ratio (heldDpr), the programs its materials compile to (a Charge and a shard in
 * hand use the same ones), and the keep or let-go policy: a view keeps its scene while it shows and canvasKeepMs
 * after (8 s on a phone, 10 minutes with a mouse), as each canvas did, and the canvas lives while any view is kept.
 * Hidden views hold no drawing buffer at all: there is one, the size of the view in hand. Kept per view, as each
 * canvas had them: its clock (state.clock), its frame callbacks (useFrame, run only while it is in hand) and its halos'
 * budget (PointBillboards.tsx, keyed by its scene in place of the canvas).
 *
 * A view that draws with a composer (the Genesis shard's bloom, workshop/benchBloom.tsx) hands its own draw to its
 * view (useHeldDraw), which the stage calls instead of a plain draw when that view shows. Everything a draw sets on
 * the shared renderer (the tone curve, autoClear) is set again before each draw, so no view's settings reach another.
 */

import { Component, Suspense, createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { createPortal, createRoot, extend, useFrame, useThree, _roots, type RootState } from '@react-three/fiber'
import { heldDpr } from './renderBudget'
import { useCanvasKept } from './canvasKeep'

/** A held view's camera: where it is (the eye) and its lens, as each held Canvas had. */
export interface HeldCamera { fov: number; near: number; far: number }

/** One held thing's view, as the stage keeps it. */
export interface HeldViewEntry {
  id: string
  /** Its scene, as its component renders it now. */
  node: ReactNode
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  /** Its box in the page, into which the canvas moves while it shows. */
  slot: unknown
  width: number
  height: number
  /** Its own pixel ratio, where it asks for one (heldDpr otherwise). */
  dpr?: number
}

/** What the stage draws with: the one canvas (stageBackend), or a test's stand-in. */
export interface HeldBackend {
  /** The views now kept: their scenes mounted. */
  render(views: readonly HeldViewEntry[]): void
  /** The canvas into `view`'s box, sized to it, and that view drawn now, before the page paints. */
  place(view: HeldViewEntry): void
  /** A frame asked for. */
  invalidate(): void
  /** `view`'s shaders built and its shapes sent to the graphics chip, with nothing of it seen; a bit at a time, only while `calm`. */
  warm?(view: HeldViewEntry, calm: () => boolean): void
  /** Nothing in hand for a while: the canvas as small as can be. */
  rest?(): void
  /** The canvas taken off the page and its context let go of. */
  dispose(): void
}

const views = new Map<string, HeldViewEntry>()
/** A view's own draw (a composer's, useHeldDraw), by its id; a view without one is drawn plainly. */
const draws = new Map<string, (delta: number) => void>()
/** The views showing, the latest last: the one in hand is the last (only one is, but a change of slot may overlap). */
let showing: string[] = []
let backend: HeldBackend | null = null
let makeBackend: () => HeldBackend | null = () => stageBackend()
/** Counts for the tests and the probes: canvases made and let go of. */
export const heldStageCounts = { made: 0, letGo: 0 }

function active(): HeldViewEntry | null {
  for (let i = showing.length - 1; i >= 0; i--) {
    const v = views.get(showing[i])
    if (v) return v
  }
  return null
}

/** The id of the view in hand, or null. */
export function heldStageActive(): string | null {
  return active()?.id ?? null
}

/** The ids of the views kept, in the order they were kept. */
export function heldStageViews(): string[] {
  return [...views.keys()]
}

/** Whether the one canvas is made. */
export function heldStageLive(): boolean {
  return backend !== null
}

/** Draws with `make` from now on (a test's stand-in); `null` puts the real canvas back. Lets go of the current one. */
export function setHeldBackend(make: (() => HeldBackend | null) | null): void {
  if (backend) { backend.dispose(); backend = null; heldStageCounts.letGo++ }
  makeBackend = make ?? (() => stageBackend())
}

function renderAll(): void {
  if (!backend && views.size) {
    backend = makeBackend()
    if (backend) heldStageCounts.made++
  }
  backend?.render([...views.values()])
}

function placeActive(): void {
  const v = active()
  if (v && backend) backend.place(v)
}

/** A view kept, or its scene, box or size changed. */
function keepView(v: HeldViewEntry): void {
  const was = views.get(v.id)
  views.set(v.id, v)
  renderAll()
  // Shown before it could be placed (its first commit), or its size changed while in hand: placed now.
  if (active()?.id === v.id && (!was || was.slot !== v.slot || was.width !== v.width || was.height !== v.height)) placeActive()
}

/** A view let go of: its scene unmounted; the canvas too when it was the last. */
function dropView(id: string): void {
  const v = views.get(id)
  if (!v || !views.delete(id)) return
  // Kept again, it starts a clock of its own again, as a canvas made again did.
  clocks.delete(v.scene)
  deltas.delete(v.scene)
  draws.delete(id)
  showing = showing.filter((s) => s !== id)
  if (views.size === 0) {
    if (backend) { backend.dispose(); backend = null; heldStageCounts.letGo++ }
    return
  }
  renderAll()
}

function showView(id: string): void {
  showing = [...showing.filter((s) => s !== id), id]
  placeActive()
}

/** Makes a view that is kept but not in hand ready to be: its first moment in hand then waits for no shader. */
export function warmHeldView(id: string, calm: () => boolean): void {
  const v = views.get(id)
  if (v && active()?.id !== id) backend?.warm?.(v, calm)
}

function hideView(id: string): void {
  const was = active()
  showing = showing.filter((s) => s !== id)
  const now = active()
  // Another still shows (a change of slot overlapping): the canvas goes there. None: it stays, hidden with its box.
  if (now && now !== was) placeActive()
}

/** Draws `v` with the shared renderer: its own draw, else its scene through its camera. */
function drawView(gl: THREE.WebGLRenderer, v: HeldViewEntry, delta: number, toneMapping: THREE.ToneMapping): void {
  const own = draws.get(v.id)
  if (own) { own(delta); return }
  // A composer sets these on the renderer (postprocessing turns autoClear off; its wrapper turns the tone curve off):
  // set back for every plain draw, as each canvas of its own had them.
  gl.autoClear = true
  gl.toneMapping = toneMapping
  gl.setRenderTarget(null)
  // The viewport as setSize leaves it (rounded); back from a render target three floors it, a pixel short of the
  // drawing buffer at a fractional box size, which moves the picture half a pixel against a canvas of its own.
  gl.getSize(css)
  gl.setViewport(0, 0, css.x, css.y)
  gl.render(v.scene, v.camera)
}

const css = new THREE.Vector2()

/** Its camera's aspect, set as R3F set each held canvas's on a resize. */
function fitCamera(v: HeldViewEntry): void {
  const a = v.width / v.height
  if (v.width > 0 && v.height > 0 && v.camera.aspect !== a) {
    v.camera.aspect = a
    v.camera.updateProjectionMatrix()
  }
}

const Entry = createContext<HeldViewEntry | null>(null)

/** The view this scene is drawn in, inside a held view's scene; null anywhere else (the workshop's bench). */
export function useHeldViewEntry(): HeldViewEntry | null {
  return useContext(Entry)
}

/**
 * Inside a held view: `draw` is how its frame is drawn when it shows, in place of a plain draw (a composer's). Set
 * while mounted.
 */
export function useHeldDraw(draw: ((delta: number) => void) | null): void {
  const id = useContext(Entry)?.id
  useLayoutEffect(() => {
    if (!id || !draw) return
    draws.set(id, draw)
    return () => { if (draws.get(id) === draw) draws.delete(id) }
  }, [id, draw])
}

/** One view's scene failing draws nothing for it and leaves the rest drawing (it was a canvas of its own). */
class Guard extends Component<{ id: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true } }
  componentDidCatch(e: unknown): void { console.error(`held view ${this.props.id} failed`, e) }
  render(): ReactNode { return this.state.failed ? null : this.props.children }
}

/** A frame callback of a view not in hand: nothing. */
function idle(): void {}

type Internal = RootState['internal']

/**
 * The root's frame bookkeeping as one view sees it: whatever it subscribes (useFrame) runs on the root's loop, but
 * only while `runs` (in hand, and mounted with its effects run, as a canvas of its own drew no frame before that);
 * read at each frame, so it starts and stops with the slot without subscribing again. Its callbacks get `delta`, the
 * time since its own last frame, as a canvas's did: back in hand after a while, an easing (a halo's share) is where it
 * would have been, not a step behind.
 */
export function inHandOnly(root: Internal, runs: () => boolean, delta: () => number): Internal {
  const own = Object.create(root) as Internal
  own.subscribe = (ref, priority, store) => {
    const call = (state: RootState, _root: number, frame?: XRFrame): void => ref.current(state, delta(), frame)
    return root.subscribe({ get current() { return runs() ? call : idle } } as typeof ref, priority, store)
  }
  return own
}

/** Marks its view mounted once everything before it in the view's scene has run its effects (Ready goes last). */
function Ready({ flag }: { flag: { current: boolean } }): null {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    flag.current = true
    invalidate()
    return () => { flag.current = false }
  }, [flag, invalidate])
  return null
}

function ViewPortal({ v, node, width, height, invalidate }: { v: HeldViewEntry; node: ReactNode; width: number; height: number; invalidate: (frames?: number) => void }): JSX.Element {
  // Its own camera and size (its box's, not the canvas's now: a composer sizes its buffers by it), and a frame asked
  // for only while it shows.
  const camera = v.camera
  // Its frame callbacks (useFrame) run only while it is in hand, as a canvas of its own ran none while hidden: a kept
  // one neither moves nor spends the frame's shared budgets (the halos', PointBillboards.tsx spendGlow).
  const root = useThree((s) => s.internal)
  const id = v.id
  const ready = useRef(false)
  const scene = v.scene
  const internal = useMemo(() => inHandOnly(root, () => ready.current && active()?.id === id, () => deltas.get(scene) ?? 0), [root, id, scene])
  const clock = clockOf(v.scene)
  const state = useMemo(() => ({ camera, size: { width, height }, invalidate, internal, clock }), [camera, width, height, invalidate, internal, clock])
  return (
    <Guard id={v.id}>
      {createPortal(<Suspense fallback={null}><Entry.Provider value={v}>{node}</Entry.Provider><Ready flag={ready} /></Suspense>, v.scene, state as never)}
    </Guard>
  )
}

/**
 * Each view's own clock (state.clock in its scene), as each canvas had: started at its first frame, moved only by
 * the frames it is drawn in (Tick), so what flows on it (the halos', PointBillboards.tsx flowHalos) is where it was.
 */
const clocks = new WeakMap<THREE.Scene, THREE.Clock>()
function clockOf(scene: THREE.Scene): THREE.Clock {
  let c = clocks.get(scene)
  if (!c) { c = new THREE.Clock(); clocks.set(scene, c) }
  return c
}

/** Each view's time since its own last frame (its callbacks' delta), as of this frame. */
const deltas = new WeakMap<THREE.Scene, number>()

/** The view in hand's clock moved on, before any of its frame callbacks run. */
function Tick(): null {
  useFrame(() => {
    const v = active()
    if (v) deltas.set(v.scene, clockOf(v.scene).getDelta())
  }, -1000)
  return null
}

/** Draws the view in hand, once per frame the canvas draws. */
function Draw({ toneMapping }: { toneMapping: THREE.ToneMapping }): null {
  useFrame((state, delta) => {
    const v = active()
    if (!v) { state.gl.setRenderTarget(null); state.gl.clear(); return }
    fitCamera(v)
    drawView(state.gl, v, deltas.get(v.scene) ?? delta, toneMapping)
  }, 1)
  return null
}

/** The views' scenes, each in its own portal, and the draw. */
function Stage({ list, gate, toneMapping }: { list: readonly HeldViewEntry[]; gate: (id: string) => (frames?: number) => void; toneMapping: THREE.ToneMapping }): JSX.Element {
  return (
    <>
      <Tick />
      <Draw toneMapping={toneMapping} />
      {list.map((v) => <ViewPortal key={v.id} v={v} node={v.node} width={v.width} height={v.height} invalidate={gate(v.id)} />)}
    </>
  )
}

/** The context attributes every held canvas asked for. The Genesis shard's asked for no antialiasing and a stencil, but
 * it draws through a composer, whose own buffers carry both: its last pass, a full-screen one, comes out the same. */
const GL = { alpha: true, antialias: true, premultipliedAlpha: true } as const

/**
 * The one canvas: made when the first view is kept, let go of with the last. Its element sits in the box of the view
 * in hand, in a wrapper as R3F's <Canvas> drew it (100% of the box, its overflow hidden, never taking a tap).
 */
function stageBackend(): HeldBackend | null {
  if (typeof document === 'undefined') return null
  extend(THREE as never)
  const host = document.createElement('div')
  host.style.cssText = 'position: relative; width: 100%; height: 100%; overflow: hidden; pointer-events: none;'
  const inner = document.createElement('div')
  inner.style.cssText = 'width: 100%; height: 100%;'
  const canvas = document.createElement('canvas')
  canvas.style.display = 'block'
  inner.appendChild(canvas)
  host.appendChild(inner)
  const root = createRoot(canvas)
  root.configure({ gl: GL, dpr: heldDpr(), frameloop: 'demand', size: { width: 1, height: 1, top: 0, left: 0 } })
  const store = _roots.get(canvas)!.store as unknown as { getState(): RootState }
  const gl = store.getState().gl
  const toneMapping = gl.toneMapping
  /** The held things' own ratio, and whether the view placed last asked for another. */
  const usual = store.getState().viewport.dpr
  let own = false
  // Only the stage sizes the renderer (a composer's setSize would size it to its own view's box while another shows).
  const setSize = gl.setSize.bind(gl)
  gl.setSize = (w: number, h: number, style?: boolean) => {
    const s = store.getState().size
    if (w === s.width && h === s.height) setSize(w, h, style)
  }
  const gates = new Map<string, (frames?: number) => void>()
  const gate = (id: string): ((frames?: number) => void) => {
    let g = gates.get(id)
    if (!g) {
      g = (frames?: number) => { if (active()?.id === id) store.getState().invalidate(frames) }
      gates.set(id, g)
    }
    return g
  }
  return {
    render(list) {
      for (const id of gates.keys()) if (!list.some((v) => v.id === id)) gates.delete(id)
      root.render(<Stage list={list} gate={gate} toneMapping={toneMapping} />)
    },
    place(v) {
      if (host.parentNode !== v.slot && v.slot instanceof Element) v.slot.appendChild(host)
      // A box not laid out yet (no size) is placed again once it is (HeldView's ResizeObserver).
      if (!(v.width > 0 && v.height > 0)) return
      const st = store.getState()
      // Its own ratio while it shows, the held things' own for every other.
      const ratio = v.dpr ?? usual
      if (v.dpr !== undefined || own) { if (st.viewport.dpr !== ratio) st.setDpr(ratio); own = v.dpr !== undefined }
      if (st.size.width !== v.width || st.size.height !== v.height) st.setSize(v.width, v.height)
      fitCamera(v)
      // Drawn now, before the page paints: the canvas in its new box never shows the last view's picture. The scene as
      // it stands (the frame asked for next runs its motion), as a canvas of its own showed its last frame.
      drawView(st.gl, v, 0, toneMapping)
      st.invalidate()
    },
    invalidate() { store.getState().invalidate() },
    warm(v, calm) {
      // Asked for all at once: a browser that can builds them beside the page. Then each is drawn once, into one pixel,
      // with a rest between, since some browsers only build at the first use. What is in hand is drawn again in the same
      // go, so that pixel is never seen.
      try { gl.compile(v.scene, v.camera) } catch { return /* built when it is taken in hand, as everything else is */ }
      const all = new Set<THREE.Material>()
      v.scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) all.add(x) })
      const left = [...all]
      const step = (): void => {
        if (!left.length || views.get(v.id)?.scene !== v.scene || active()?.id === v.id) return
        setTimeout(step, 250)
        if (!calm() || !(gl.info.programs as unknown as { isReady(): boolean }[] | null)?.every((p) => p.isReady())) return
        const one = left.shift(), was = [...all].map((m) => m.visible)
        for (const m of all) m.visible = m === one
        gl.setScissor(0, 0, 1, 1)
        gl.setScissorTest(true)
        drawView(gl, v, 0, toneMapping)
        gl.setScissorTest(false);
        [...all].forEach((m, k) => { m.visible = was[k] })
        const now = active()
        if (now) drawView(gl, now, 0, toneMapping); else { gl.setRenderTarget(null); gl.clear() }
      }
      setTimeout(step, 250)
    },
    rest() {
      const st = store.getState()
      if (!active() && (st.size.width !== 1 || st.size.height !== 1)) st.setSize(1, 1)
    },
    dispose() {
      // Off the page first: a context let go of off the page is counted as let go (?diag=1), not lost.
      host.remove()
      root.unmount()
    },
  }
}

/** A box's size as laid out, in CSS px: its width and height before any transform (a sway's turn never grows it). */
function boxSize(el: unknown): { width: number; height: number } {
  if (typeof Element === 'undefined' || !(el instanceof Element)) return { width: 0, height: 0 }
  const cs = getComputedStyle(el)
  const w = parseFloat(cs.width), h = parseFloat(cs.height)
  return { width: Number.isFinite(w) ? w : 0, height: Number.isFinite(h) ? h : 0 }
}

/**
 * A held thing's box, its scene drawn in the shared canvas (in place of a <Canvas> of its own). `children` is its
 * scene, as a Canvas's children were; `camera` its lens, the eye at the origin looking down -z as R3F's was. The scene
 * is mounted while it shows and canvasKeepMs after (scene/canvasKeep.ts); while it shows, the canvas is in this box.
 * `keep`: mounted though it does not show, for a thing that is made ready before it is taken in hand (warmHeldView); the
 * canvas then shrinks to nothing once the wait is over, so no drawing buffer is held for it.
 */
export function HeldView({ shown, keep = false, camera, className, dpr, children }: { shown: boolean; keep?: boolean; camera: HeldCamera; className: string; dpr?: number; children?: ReactNode }): JSX.Element {
  const id = useId()
  const slot = useRef<HTMLDivElement>(null)
  const waits = useCanvasKept(shown), kept = waits || keep
  const scene = useMemo(() => new THREE.Scene(), [])
  const cam = useMemo(() => new THREE.PerspectiveCamera(camera.fov, 1, camera.near, camera.far), [camera.fov, camera.near, camera.far])
  const size = useRef({ width: 0, height: 0 })
  const entry = useRef<HeldViewEntry | null>(null)
  // Its size, read as laid out when the box is made and whenever it changes (a window's resize, the remote's place).
  useLayoutEffect(() => {
    const el = slot.current
    size.current = boxSize(el)
    if (typeof ResizeObserver === 'undefined' || typeof Element === 'undefined' || !(el instanceof Element)) return
    const ro = new ResizeObserver(() => {
      const now = boxSize(el)
      if (now.width === size.current.width && now.height === size.current.height) return
      size.current = now
      const e = entry.current
      if (e && views.get(e.id) === e) { entry.current = { ...e, ...now }; keepView(entry.current) }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Each render while kept: its scene as it is now.
  useLayoutEffect(() => {
    if (!kept) return
    const e: HeldViewEntry = { id, node: children, scene, camera: cam, slot: slot.current, ...size.current, dpr }
    entry.current = e
    keepView(e)
  })
  useLayoutEffect(() => {
    if (!kept) return
    return () => { entry.current = null; dropView(id) }
  }, [kept, id])
  useLayoutEffect(() => {
    if (!kept || !shown) return
    showView(id)
    return () => hideView(id)
  }, [kept, shown, id])
  useEffect(() => { if (keep && !waits) backend?.rest?.() }, [keep, waits])
  return <div ref={slot} className={className} />
}
