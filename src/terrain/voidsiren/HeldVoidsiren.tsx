/**
 * HeldVoidsiren.tsx: the Voidsiren in your hand, and playing it.
 *
 * | | Held | Raised |
 * |---|---|---|
 * | where | low, its far end well under the cross; on a phone beside the thumbs' controls (lib/voidsiren/pose.ts) | its tines under your thumbs, its yoke just under the cross |
 * | walking | as with anything in hand | the keys walk on, or a phone's stick, which stands over its left shoulder |
 * | looking | as ever | a drag on the scene over it |
 * | the tines | rest | a finger or the mouse on one, sliding from one to the next; or the notes' keys (hud/melody/keyboard.ts) |
 *
 * PLAY (or E) raises it; the ✕, E or Esc lowers it, and so does anything that takes the screen: another slot, the bag,
 * the menu, VIEW, leaving GO. Put away or out of GO, it is quiet at once; lowered, its last notes ring out.
 *
 * It is drawn in the one canvas every held thing shares (scene/heldStage.tsx), only when something moved: you turned, a
 * tine rings, or it is on its way up or down. At rest it costs nothing.
 */

import { ArrowBigUp } from 'lucide-react'
import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, type Group, type PerspectiveCamera } from 'three'
import { HeldView, useHeldViewEntry, warmHeldView } from '../../scene/heldStage'
import { touchScreen } from '../../scene/renderBudget'
import { cameraPose } from '../../lib/cameraPose'
import { PADS, padNote } from '../../lib/melody/keys'
import { holdNoteKeys } from '../../hud/melody/keyboard'
import { ModalClose } from '../../hud/ui/ModalClose'
import { useEscape } from '../../hooks/useEscape'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useFollowView } from '../../store/followView'
import { useTerrain } from '../../store/useTerrain'
import { useWalk } from '../../store/useWalk'
import { raiseVoidsiren, useVoidsiren, voidsirenReady } from '../../store/useVoidsiren'
import { isVoidsiren } from '../../lib/voidsiren/item'
import { loadVoidsiren } from '../../lib/voidsiren/loadModel'
import { TINES, TINE_ROW, tineY, voidsirenGeometry, type VoidsirenParts } from '../../lib/voidsiren/model'
import { bakeSky, glowMaterial, newMoving, noiseTexture, voidsirenMaterials } from '../../lib/voidsiren/material'
import { POSE_ORDER, VOIDSIREN_CAMERA, aimCamera, tineAt, tineSpots, closeRight, type Box, type TineSpot } from '../../lib/voidsiren/pose'
import { hush, pluckTine, voiceOpen, wakeVoice } from '../../lib/voidsiren/voice'
import './voidsiren.css'

/** How long it takes to come up, ms. */
const RAISE_MS = 240
/** How fast a tine's light goes, a second: gone in about two. */
const FADE = 2.76
/** How far a ringing tine trembles at its point, and how fast. */
const TREMBLE = 0.0062, TREMBLE_HZ = 13.5

/** When each tine was last plucked, and how far along: read by the drawing alone, so a note renders nothing. */
const rung = Array.from({ length: TINES }, () => ({ at: -1e9, touch: 0.8 }))
let rings = 0

/** Pluck a tine: heard, lit and trembling. */
function pluck(index: number, touch = 0.8): void {
  rung[index].at = performance.now()
  rung[index].touch = touch
  rings++
  pluckTine(index)
}

/** The glows' quads: one along each tine, one round each small light. */
function glowGeometry(parts: VoidsirenParts): BufferGeometry {
  const pos: number[] = [], at: number[] = [], span: number[] = [], glow: number[] = [], index: number[] = []
  const quad = (p: number[][], middle: number[][], id: number, along: number[]): void => {
    const first = pos.length / 3
    for (let i = 0; i < 4; i++) { pos.push(...p[i]); at.push(...middle[i]); span.push(i % 2 ? 1 : -1, i < 2 ? -1 : 1); glow.push(id, along[i]) }
    index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2)
  }
  TINE_ROW.forEach((tn, i) => {
    const half = tn.w * 1.9, a = -0.03, b = 1.04, end = (t: number): number[] => [tn.x, tineY(tn, t) - 0.012, tn.root + t * tn.len]
    const [r, p] = [end(a), end(b)]
    quad([[r[0] - half, r[1], r[2]], [r[0] + half, r[1], r[2]], [p[0] - half, p[1], p[2]], [p[0] + half, p[1], p[2]]], [r, r, p, p], i, [a, a, b, b])
  })
  for (const g of parts.glows) { const c = [g.x, g.y, g.z]; quad([[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => [g.x + x * g.r, g.y + y * g.r, g.z]), [c, c, c, c], -1, [0, 0, 0, 0]) }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('aAt', new Float32BufferAttribute(at, 3))
  g.setAttribute('aSpan', new Float32BufferAttribute(span, 2)); g.setAttribute('aGlow', new Float32BufferAttribute(glow, 2))
  g.setIndex(index)
  return g
}

/** Whether the box can be seen: not hidden by its own style or by the page's (the bag open, the pad put away). */
const seen = (el: Element | null): boolean => !el || getComputedStyle(el).visibility !== 'hidden'

/** Standing still, or the bag open. */
const calmNow = (): boolean => { const w = useWalk.getState(); return useTerrain.getState().sheet || (w.behind <= 0 && w.open === null) }

/** The instrument in the held things' canvas. */
function Instrument({ parts, shown, playing, frame }: { parts: VoidsirenParts; shown: boolean; playing: boolean; frame: { box: Box | null; el: Element | null } }): JSX.Element {
  const invalidate = useThree((s) => s.invalidate), gl = useThree((s) => s.gl), camera = useThree((s) => s.camera) as PerspectiveCamera
  const still = useReducedMotion()
  const group = useRef<Group>(null)
  const made = useMemo(() => {
    const moving = newMoving(), sky = bakeSky(gl), noise = noiseTexture()
    const body = voidsirenGeometry(parts), glows = glowGeometry(parts), stuff = voidsirenMaterials(moving, sky, noise), shine = glowMaterial(moving)
    return { moving, body, glows, stuff, shine, dispose: () => { for (const x of [sky, noise, body, glows, ...stuff, shine]) x.dispose() } }
  }, [parts, gl])
  useEffect(() => made.dispose, [made])
  // On the bar and not in hand: its shaders are built now, not when it is taken.
  const view = useHeldViewEntry()?.id
  useEffect(() => { if (view && !shown) warmHeldView(view, calmNow) }, [view, made]) // eslint-disable-line react-hooks/exhaustive-deps
  const up = useRef(0), turn = useRef(new Matrix4())

  // Asked for a frame only while something moves.
  useEffect(() => {
    if (!shown) return
    const pose = new Quaternion(0, 0, 0, 0)
    let raf = 0, skipped = 0, last = performance.now(), box: Box | null = null, heard = -1, drawnRinging = false
    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop)
      const dt = now - last
      last = now
      const goal = playing ? 1 : 0, moving = up.current !== goal
      if (moving) up.current = still ? goal : goal ? Math.min(1, up.current + dt / RAISE_MS) : Math.max(0, up.current - dt / RAISE_MS)
      const ringing = rung.some((r) => now - r.at < 2200)
      if (!moving && !ringing && !drawnRinging && heard === rings && box === frame.box && pose.equals(cameraPose)) return
      // Only turning: its light runs over it, which half the frames show as well.
      if (!moving && !ringing && !drawnRinging && heard === rings && box === frame.box && skipped++ < 1) return
      if (!seen(frame.el)) return
      skipped = 0
      drawnRinging = ringing
      heard = rings
      box = frame.box
      pose.copy(cameraPose)
      invalidate()
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [shown, playing, still, invalidate, frame, made])

  useFrame(() => {
    const g = group.current
    if (!g || !frame.box) return
    const e = up.current, eased = e * e * (3 - 2 * e), m = made.moving, now = performance.now()
    const p = aimCamera(camera, frame.box, eased)
    g.position.set(p.x, p.y, p.z)
    g.rotation.set(p.tilt, p.yaw, p.roll, POSE_ORDER)
    m.uTurn.value.setFromMatrix4(turn.current.makeRotationFromQuaternion(cameraPose))
    m.uUp.value = eased
    m.uPearl.value.set(0, 0, 0)
    for (let i = 0; i < TINES; i++) {
      const age = (now - rung[i].at) / 1000, a = age < 2.2 ? Math.exp(-FADE * Math.max(0, age)) : 0
      m.uGlow.value[i] = a
      m.uTouch.value[i] = rung[i].touch
      m.uShake.value[i] = still ? 0 : Math.sin(age * TREMBLE_HZ * Math.PI * 2) * TREMBLE * a * a
      const pearl = i < 7 ? 'x' : i < 13 ? 'y' : 'z'
      m.uPearl.value[pearl] = Math.max(m.uPearl.value[pearl], a)
    }
  })

  return (
    <group ref={group}>
      <mesh geometry={made.body} material={made.stuff} frustumCulled={false} />
      <mesh geometry={made.glows} material={made.shine} frustumCulled={false} renderOrder={1} />
    </group>
  )
}

/** The box it is drawn in, as laid out, and where the controls' edges stand in it (voidsiren.css). */
function useBox(raised: boolean): { ref: (el: HTMLDivElement | null) => void; box: Box | null; el: HTMLDivElement | null } {
  const [el, ref] = useState<HTMLDivElement | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const again = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    if (!el) return
    const read = (): void => {
      const cs = getComputedStyle(el), px = (v: string): number => parseFloat(v) || 0
      const width = px(cs.width), height = px(cs.height)
      const mark = (which: string): { x: number; y: number; w: number; foot: number } => {
        const f = el.querySelector(`.voidsiren__mark--${which}`), m = f && getComputedStyle(f)
        return m ? { x: px(m.left), y: height - px(m.bottom) - px(m.height), w: px(m.width), foot: px(m.bottom) } : { x: 0, y: 0, w: 0, foot: 0 }
      }
      const stick = mark('stick'), column = mark('column')
      const now: Box = {
        width, height, heldFoot: mark('held').foot, raisedFoot: mark('raised').foot, over: Math.max(0, Math.round(height - mark('low').foot)),
        stick: stick.w > 0 ? { x: stick.x + stick.w / 2, y: stick.y + stick.w / 2, r: stick.w / 2 } : null,
        column: column.w > 0 ? { x: column.x, y: column.y } : null,
      }
      setBox((was) => (width <= 0 || height <= 0 || (was && JSON.stringify(was) === JSON.stringify(now)) ? was : now))
    }
    again.current = read
    read()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    for (const f of el.querySelectorAll('.voidsiren__mark')) ro.observe(f)
    return () => ro.disconnect()
  }, [el])
  // A mark can move and keep its size, which nothing tells of: read again as it goes up or down.
  useLayoutEffect(() => { again.current?.() }, [raised])
  return { ref, box, el }
}

/** How far along its tine a finger is, 0 at the root. */
const along = (t: TineSpot, y: number): number => Math.max(0, Math.min(1, (y - t.rootY) / (t.tipY - t.rootY)))

/** The tines as they are played: a fan of its own that takes fingers and the mouse, the notes' keys, and the ✕. */
function Tines({ box }: { box: Box }): JSX.Element {
  const spots = useMemo(() => tineSpots(box), [box])
  const fan = useRef<SVGSVGElement>(null)
  const down = useRef(new Map<number, number>())
  const lower = useCallback(() => raiseVoidsiren(false), [])
  useEscape('chip', true, lower)
  useEffect(() => { wakeVoice() }, [])
  // The game's own keys for these nineteen notes: ` 1 to 9 0 - and Shift. Every other key goes where it always does.
  useEffect(() => {
    let sharp = false
    return holdNoteKeys({
      pad: (i) => { const midi = padNote(PADS[i], sharp); if (midi !== null) pluck(midi - PADS[0].midi) },
      sharp: (on) => { sharp = on; fan.current?.parentElement?.classList.toggle('is-sharp', on) },
    })
  }, [])

  const under = (e: ReactPointerEvent): { i: number; touch: number } => {
    const r = fan.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, i = tineAt(spots, x, y)
    return { i, touch: i < 0 ? 0.8 : along(spots[i], y) }
  }
  const press = (e: ReactPointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId) } catch { /* the finger is gone already */ }
    const { i, touch } = under(e)
    down.current.set(e.pointerId, i)
    if (i >= 0) pluck(i, touch)
  }
  const slide = (e: ReactPointerEvent): void => {
    if (!down.current.has(e.pointerId)) return
    const { i, touch } = under(e)
    if (i !== down.current.get(e.pointerId)) { down.current.set(e.pointerId, i); if (i >= 0) pluck(i, touch) }
  }
  const lift = (e: ReactPointerEvent): void => { down.current.delete(e.pointerId) }

  const plain = spots.filter((t) => !t.sharp), first = plain[0], last = plain[plain.length - 1]
  const reach = [[first.rootX - 16, first.rootY - 14], [last.rootX + 16, last.rootY - 14], [last.tipX + 22, last.tipY], ...[...plain].reverse().map((t) => [t.tipX, t.tipY + 36]), [first.tipX - 22, first.tipY]]
  return (
    <div className="voidsiren__play" style={{ '--close-right': `${closeRight(box).toFixed(1)}px` } as CSSProperties} role="group" aria-label="The Voidsiren's tines">
      <svg ref={fan} className="voidsiren__fan" aria-hidden>
        <polygon points={reach.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')} onPointerDown={press} onPointerMove={slide} onPointerUp={lift} onPointerCancel={lift} onLostPointerCapture={lift} onContextMenu={(e) => e.preventDefault()} />
      </svg>
      {spots.map((t) => (
        <span key={t.index} className={`voidsiren__key${t.sharp ? ' is-sharp' : ''}`} style={{ left: t.tipX, top: t.tipY }} aria-hidden>
          {t.sharp ? <ArrowBigUp size={11} strokeWidth={2.25} /> : PADS[plain.indexOf(t)].hint}
        </span>
      ))}
      <ModalClose className="voidsiren__close" onClose={lower} label="Lower the Voidsiren" title="Lower it (E or Esc)" />
    </div>
  )
}

/** How long you stand still, or the bag is open, before it is made ready, ms: never in the middle of a walk. */
const CALM_MS = 400

export default function HeldVoidsiren({ shown, onBar, covered }: { shown: boolean; onBar: boolean; covered: boolean }): JSX.Element {
  const [parts, setParts] = useState<VoidsirenParts | null>(null)
  useEffect(() => {
    let on = true
    loadVoidsiren().then((p) => { if (on) setParts(p) }, () => { /* no shape: nothing in the hand */ })
    return () => { on = false }
  }, [])
  const walking = useWalk((w) => w.behind > 0 || w.open !== null)
  const away = useFollowView((s) => s.on || s.away)
  const bag = useTerrain((s) => s.sheet)
  const raised = useVoidsiren((s) => s.playing)
  const [early, setEarly] = useState(false)
  const calm = bag || !walking
  useEffect(() => {
    if (!onBar) { setEarly(false); return }
    if (early || !parts || !calm) return
    const t = setTimeout(() => setEarly(true), CALM_MS)
    return () => clearTimeout(t)
  }, [onBar, early, parts, calm])
  const free = shown && !covered && !away && !bag
  const ready = free && parts !== null
  const playing = raised && ready
  const { ref, box, el } = useBox(playing)
  // Whatever takes the screen lowers it; put away or out of GO, it is quiet too.
  useEffect(() => { voidsirenReady(ready) }, [ready])
  // The very moment it is, not once the screen has caught up: a slow phone may take a while to draw what comes next.
  useEffect(() => {
    const look = (): void => {
      const t = useTerrain.getState(), v = useFollowView.getState()
      if (voiceOpen() && (!t.active || v.on || v.away || !isVoidsiren(t.inventory.hotbar[t.inventory.slot]))) hush()
    }
    const off = [useTerrain.subscribe(look), useFollowView.subscribe(look)]
    return () => { for (const f of off) f(); voidsirenReady(false); hush() }
  }, [])
  const frame = useRef<{ box: Box | null; el: Element | null }>({ box: null, el: null }).current
  frame.box = box
  frame.el = el
  // As sharp as a phone's own picture, up to twice over: its tines are a few pixels wide.
  const dpr = touchScreen() ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : undefined
  return (
    <>
      <div ref={ref} className={`terrain-held terrain-held--voidsiren${walking && !playing ? ' is-walking' : ''}${playing ? ' is-raised' : ''}${shown ? ' is-shown' : ''}`} style={shown ? undefined : { visibility: 'hidden' }} aria-hidden>
        <span className="voidsiren__mark voidsiren__mark--held" />
        <span className="voidsiren__mark voidsiren__mark--raised" />
        <span className="voidsiren__mark voidsiren__mark--low" />
        <span className="voidsiren__mark voidsiren__mark--stick" />
        <span className="voidsiren__mark voidsiren__mark--column" />
        <div className="voidsiren__sway">
          <HeldView shown={shown && parts !== null} keep={early && parts !== null} camera={VOIDSIREN_CAMERA} className="voidsiren__view" dpr={dpr}>
            {parts && <Instrument parts={parts} shown={shown} playing={playing} frame={frame} />}
          </HeldView>
        </div>
      </div>
      {playing && box && <Tines box={box} />}
    </>
  )
}
