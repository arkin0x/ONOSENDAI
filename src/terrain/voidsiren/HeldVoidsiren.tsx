/**
 * HeldVoidsiren.tsx: the Voidsiren in your hand, and playing it.
 *
 * In your hand it is carried by its handle at the bottom right, behind the controls, and everything works as with
 * anything else in hand. Its slot chosen (terrain/Hotbar.tsx), PLAY or E opens it: it comes up in front of you, upright
 * over its pads, a pad for each of its tines (VoidsirenPads.tsx); the tines themselves can be pressed and strummed too
 * (lib/voidsiren/strum.ts), and the button by the ✕ brings it close for two thumbs, the pads away. It has the screen to
 * itself until the ✕ or Esc closes it, back into the hand. Everything else is out of sight in its place (voidsiren.css),
 * nobody walks, no key does anything but play, and the mouse is free. The menu, the bag, VIEW, another slot or leaving GO
 * closes it too. Put away or out of GO, it is quiet at once; closed, its last notes ring out. Nothing played here is kept
 * or sent.
 *
 * It is drawn in the one canvas every held thing shares (scene/heldStage.tsx), the whole screen wide: often while a tine
 * rings, it moves or you turn; a few times a second for its slow turning. The floating is the box's own (CSS).
 */

import { useFrame, useThree } from '@react-three/fiber'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type SyntheticEvent } from 'react'
import { BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, Vector2, type Group, type PerspectiveCamera } from 'three'
import { HeldView } from '../../scene/heldStage'
import { touchScreen } from '../../scene/renderBudget'
import { cameraPose } from '../../lib/cameraPose'
import { holdEveryKey } from '../../hud/melody/keyboard'
import { ModalClose } from '../../hud/ui/ModalClose'
import { useEscape } from '../../hooks/useEscape'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useFollowView } from '../../store/followView'
import { useTerrain } from '../../store/useTerrain'
import { useWalk } from '../../store/useWalk'
import { raiseVoidsiren, useVoidsiren, voidsirenReady } from '../../store/useVoidsiren'
import { isVoidsiren } from '../../lib/voidsiren/item'
import { loadVoidsiren } from '../../lib/voidsiren/loadModel'
import { TINE_ROW, tineY, voidsirenGeometry, type VoidsirenParts } from '../../lib/voidsiren/model'
import { KEYS, LOWEST, TINES } from '../../lib/voidsiren/notes'
import { bakeSky, glowMaterial, newMoving, noiseTexture, voidsirenMaterials } from '../../lib/voidsiren/material'
import { VOIDSIREN_CAMERA, aimCamera, swayAt, tineLines, type Box, type Room, type Way } from '../../lib/voidsiren/pose'
import { Strum, type Point } from '../../lib/voidsiren/strum'
import { hush, keepVoice, pluckTine, voiceOpen } from '../../lib/voidsiren/voice'
import VoidsirenLight, { lightNote, lightOut } from './VoidsirenLight'
import { VoidsirenPads, nextFrame } from './VoidsirenPads'
import './voidsiren.css'

/** How fast a tine's light goes, a second: gone in about two. */
const FADE = 2.76
/** How far a ringing tine trembles at its point, and how fast. */
const TREMBLE = 0.0062, TREMBLE_HZ = 13.5
/** How long it takes to come up from the hand, or close, or to go back, ms. */
const GLIDE_MS = 280
/** How often its slow turning is drawn while nothing else moves, ms: in the hand, and as it is played. */
const SWAY_EVERY = [66, 30] as const

/** When each tine was last plucked: read by the drawing alone, so a note renders nothing. */
const rung = new Array<number>(TINES).fill(-1e9)
/** How far along its tine a note is plucked: near the point, where a thumb is. */
const TOUCH = 0.8
let rings = 0
/** The row's end, for where in it a tine hangs. */
const ROW_END = Math.max(...TINE_ROW.map((t) => Math.abs(t.x)))
/** How long a note can be heard, echo and all, s: the lowest and the highest. */
const HEARD = [2.9, 1.6] as const

/** Pluck a tine: heard, lit and trembling, now or `later` ms from now. The sound goes first and alone: a phone at rest
 *  has only so much ready, so everything drawn for it waits for the next frame. */
function pluck(index: number, later = 0): void {
  pluckTine(index, later / 1000)
  rung[index] = performance.now() + later
  rings++
  nextFrame(() => { if (useVoidsiren.getState().playing) lightNote(LOWEST + index, TINE_ROW[index].x / ROW_END, HEARD[0] + ((HEARD[1] - HEARD[0]) * index) / (TINES - 1)) })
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

const ease = (k: number): number => k * k * (3 - 2 * k)

/** Whether the box can be seen: not hidden by its own style or by the page's (the bag open, the pad put away). */
const seen = (el: Element | null): boolean => !el || getComputedStyle(el).visibility !== 'hidden'

/** What the drawing shares with its box: where it goes in it; reading that again now; and being back in the hand. */
interface Frame { box: Box | null; el: Element | null; read: () => Box | null; home: () => void }
const drawnSize = new Vector2()

/** The instrument in the held things' canvas. */
function Instrument({ parts, shown, playing, near, frame }: { parts: VoidsirenParts; shown: boolean; playing: boolean; near: boolean; frame: Frame }): JSX.Element {
  const invalidate = useThree((s) => s.invalidate), scene = useThree((s) => s.scene), gl = useThree((s) => s.gl), camera = useThree((s) => s.camera) as PerspectiveCamera
  const still = useReducedMotion()
  const group = useRef<Group>(null)
  const made = useMemo(() => {
    const moving = newMoving(), sky = bakeSky(gl), noise = noiseTexture()
    const body = voidsirenGeometry(parts), glows = glowGeometry(parts), stuff = voidsirenMaterials(moving, sky, noise), shine = glowMaterial(moving)
    return { moving, body, glows, stuff, shine, dispose: () => { for (const x of [sky, noise, body, glows, ...stuff, shine]) x.dispose() } }
  }, [parts, gl])
  useEffect(() => made.dispose, [made])
  const turn = useRef(new Matrix4())
  // How far it is on its way from the hand to upright, and from there to the thumbs, 0 to 1 each.
  const way = useRef({ open: 0, near: 0 }).current
  const wayNow = useCallback((): Way => ({ open: ease(way.open), near: ease(way.near), sway: still ? 0 : swayAt(performance.now()) }), [way, still])
  // Its box grown for the playing, or small again: the canvas is drawn at once in its new size, so it is aimed anew too.
  useLayoutEffect(() => {
    scene.onBeforeRender = (r) => {
      r.getSize(drawnSize)
      const was = frame.box
      if (!was || (Math.abs(was.width - drawnSize.x) < 1 && Math.abs(was.height - drawnSize.y) < 1)) return
      const now = frame.read()
      if (now) { frame.box = now; aimCamera(camera, now, wayNow()) }
    }
    return () => { scene.onBeforeRender = () => undefined }
  }, [scene, camera, frame, wayNow])

  // Asked for a frame only while something moves.
  useEffect(() => {
    if (!shown) { way.open = way.near = 0; frame.home(); return }
    const pose = new Quaternion(0, 0, 0, 0)
    let raf = 0, skipped = 0, last = performance.now(), swayed = 0, box: Box | null = null, heard = -1, drawnRinging = false
    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop)
      const goal = { open: playing ? 1 : 0, near: near && playing ? 1 : 0 }, by = still ? 1 : Math.min(100, Math.max(0, now - last)) / GLIDE_MS
      const moving = way.open !== goal.open || way.near !== goal.near || (!still && now - swayed >= SWAY_EVERY[playing ? 1 : 0])
      last = now
      for (const k of ['open', 'near'] as const) way[k] = goal[k] ? Math.min(1, way[k] + by) : Math.max(0, way[k] - by)
      if (!playing && way.open === 0) frame.home()
      const ringing = rung.some((at) => now - at < 2200), same = !moving && !ringing && !drawnRinging && heard === rings && box === frame.box
      // Only turning: its light runs over it, which half the frames show as well.
      if (same && (pose.equals(cameraPose) || skipped++ < 1)) return
      swayed = now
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
  }, [shown, playing, near, still, invalidate, frame, made, way])

  useFrame(() => {
    const g = group.current
    if (!g || !frame.box) return
    const m = made.moving, now = performance.now(), to = wayNow()
    const { q, at } = aimCamera(camera, frame.box, to)
    g.position.copy(at)
    g.quaternion.copy(q)
    m.uTurn.value.setFromMatrix4(turn.current.makeRotationFromQuaternion(cameraPose))
    m.uUp.value = to.open
    m.uPearl.value.set(0, 0, 0)
    for (let i = 0; i < TINES; i++) {
      const age = (now - rung[i]) / 1000, a = age < 2.2 ? Math.exp(-FADE * Math.max(0, age)) : 0
      m.uGlow.value[i] = a
      m.uTouch.value[i] = TOUCH
      m.uShake.value[i] = still ? 0 : Math.sin(age * TREMBLE_HZ * Math.PI * 2) * TREMBLE * a * a
      const pearl = i < 8 ? 'x' : i < 17 ? 'y' : 'z'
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

/** The box it is drawn in, as laid out, and where it goes in it, held and played (voidsiren.css). */
function useBox(): { ref: (el: HTMLDivElement | null) => void; box: Box | null; el: HTMLDivElement | null; read: () => Box | null } {
  const [el, ref] = useState<HTMLDivElement | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const again = useRef<() => Box | null>(() => null)
  useLayoutEffect(() => {
    if (!el) return
    const read = (): Box | null => {
      const cs = getComputedStyle(el), px = (v: string): number => parseFloat(v) || 0
      const width = px(cs.width), height = px(cs.height)
      const mark = (which: string): Room & { foot: number } => {
        const f = el.querySelector(`.voidsiren__mark--${which}`), m = f && getComputedStyle(f)
        return m ? { x: px(m.left), y: height - px(m.bottom) - px(m.height), w: px(m.width), h: px(m.height), foot: px(m.bottom) } : { x: 0, y: 0, w: 0, h: 0, foot: 0 }
      }
      const hand = mark('hand'), { foot: _, ...room } = mark('room'), close = mark('near')
      const now: Box = { width, height, hand: { x: hand.x, y: hand.y, long: hand.h }, room, near: { w: close.w, foot: close.foot } }
      setBox((was) => (width <= 0 || height <= 0 || (was && JSON.stringify(was) === JSON.stringify(now)) ? was : now))
      return width > 0 && height > 0 ? now : null
    }
    again.current = read
    read()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { read() })
    ro.observe(el)
    for (const f of el.querySelectorAll('.voidsiren__mark')) ro.observe(f)
    return () => ro.disconnect()
  }, [el])
  return { ref, box, el, read: useCallback(() => again.current(), []) }
}

const stop = (e: SyntheticEvent): void => e.stopPropagation()

/** Whether a key is for a dialog that has opened over it, the button it is on, or the browser. */
const theirs = (e: KeyboardEvent): boolean => e.code === 'Escape' || e.code === 'Tab' || (/^(Enter|NumpadEnter|Space)$/.test(e.code) && !!document.activeElement?.closest?.('.voidsiren__play button')) || /^F\d+$/.test(e.key) || !!document.querySelector('[aria-modal="true"]')

/** The longest the tines one movement crossed are spread over, ms: a strum, never a chord, and never late. */
const SPREAD_MS = 40

/** How a place on the screen is a place on the instrument's box, floating as it is this moment. */
function ontoBox(el: Element, box: Box): (x: number, y: number) => Point {
  const r = el.getBoundingClientRect(), sway = el.querySelector('.voidsiren__sway'), how = sway && getComputedStyle(sway).transform
  const back = how && how !== 'none' && typeof DOMMatrixReadOnly !== 'undefined' ? new DOMMatrixReadOnly(how).inverse() : null
  const mx = box.width / 2, my = box.height / 2
  return (sx, sy) => {
    const x = sx - r.left - mx, y = sy - r.top - my
    return back ? { x: back.a * x + back.c * y + back.e + mx, y: back.b * x + back.d * y + back.f + my } : { x: x + mx, y: y + my }
  }
}

/** Its own tines under fingers or a mouse held down, for the pane that takes every press beside the pads and the ✕. `light` lights a note's pad. */
function useStrum(box: Box | null, el: Element | null, near: boolean, light: (note: number) => void): Pick<React.DOMAttributes<HTMLDivElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'> {
  const still = useReducedMotion()
  // Where they are this very moment, turning as they do.
  const lines = box && (() => tineLines(box, { open: 1, near: near ? 1 : 0, sway: still ? 0 : swayAt(performance.now()) }))
  const strum = useRef<Strum>()
  strum.current ??= new Strum()
  const s = strum.current, was = useRef(new Map<number, { at: number; last: number; on: (x: number, y: number) => Point }>()).current
  const play = (index: number, later = 0): void => { pluck(index, later); light(index) }
  const lift = (e: ReactPointerEvent): void => { e.stopPropagation(); s.up(e.pointerId); was.delete(e.pointerId) }
  return {
    onPointerDown: (e) => {
      e.stopPropagation()
      if (e.target !== e.currentTarget || e.button !== 0 || !lines || !box || !el) return
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* it is followed while it is over the pane */ }
      const on = ontoBox(el, box), hit = s.down(e.pointerId, lines(), on(e.clientX, e.clientY))
      was.set(e.pointerId, { at: e.timeStamp, last: 0, on })
      if (hit >= 0) play(hit)
    },
    onPointerMove: (e) => {
      const f = was.get(e.pointerId)
      if (!f || !lines) return
      // A mouse let go where nobody told of it (another window): it is up.
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) { lift(e); return }
      // A quick finger is told of in jumps: the places in between where the browser has them, and every tine between two places.
      const all = e.nativeEvent.getCoalescedEvents?.() ?? [], places = all.length ? all : [e.nativeEvent], row = lines()
      const crossed = places.flatMap((p, i) => s.move(e.pointerId, row, f.on(p.clientX, p.clientY)).map((c) => ({ note: c.note, at: (i + c.at) / places.length })))
      const over = Math.min(SPREAD_MS, Math.max(0, e.timeStamp - f.at)), now = performance.now()
      f.at = e.timeStamp
      // Never before the last one planned for this finger: a flick after a rest keeps its order.
      for (const c of crossed) { f.last = Math.max(f.last, now + c.at * over); play(c.note, f.last - now) }
    },
    onPointerUp: lift,
    onPointerCancel: lift,
  }
}

/** The pads it is played on and the ✕, on a pane over the whole scene: no press gets through to it, so none takes the mouse. */
function Playing({ box, el, near, onNear }: { box: Box | null; el: Element | null; near: boolean; onNear: (on: boolean) => void }): JSX.Element {
  const light = useRef<((note: number) => void) | null>(null)
  const tines = useStrum(box, el, near, (note) => light.current?.(note))
  const close = useCallback(() => raiseVoidsiren(false), [])
  // As a modal: walking stops as it opens, and the keys and the controls stand down (hooks/useEscape.ts, store/walkInput.ts).
  useEscape('modal', true, close)
  useEffect(() => keepVoice(), [])
  // A thumb on the tines is never the phone's to scroll or go back a page with.
  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const p = pane.current, ours = (e: TouchEvent): void => { if (e.target === p && e.cancelable) e.preventDefault() }
    p?.addEventListener?.('touchstart', ours, { passive: false })
    return () => p?.removeEventListener?.('touchstart', ours)
  }, [])
  // A key plays its note, once however long it is held; every other does nothing.
  useEffect(() => holdEveryKey((e) => {
    if (theirs(e)) return false
    const note = e.repeat ? undefined : KEYS[e.code]
    if (note !== undefined) { pluck(note); light.current?.(note) }
    return true
  }), [])
  return (
    <div ref={pane} className={`voidsiren__play${near ? ' is-near' : ''}`} role="group" aria-label="The Voidsiren" {...tines} onClick={stop} onWheel={stop} onContextMenu={(e) => e.preventDefault()}>
      <div className="mbar chamfered voidsiren__pads">
        <VoidsirenPads onNote={pluck} light={light} />
      </div>
      <button type="button" className="modal-close voidsiren__nearer" aria-label={near ? 'Pads' : 'Close up'} title={near ? 'Pads' : 'Close up'} onClick={() => onNear(!near)}>{near ? <ZoomOut size={14} aria-hidden /> : <ZoomIn size={14} aria-hidden />}</button>
      <ModalClose className="voidsiren__close" onClose={close} title="Close (Esc)" />
    </div>
  )
}

export default function HeldVoidsiren({ shown, covered }: { shown: boolean; covered: boolean }): JSX.Element {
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
  const free = shown && !covered && !away && !bag
  const ready = free && parts !== null
  const playing = raised && ready
  const { ref, box, el, read } = useBox()
  // From the moment it opens until it is back in the hand it has the whole screen to be drawn on, else its corner.
  const [out, setOut] = useState(false)
  useLayoutEffect(() => { if (playing) setOut(true) }, [playing])
  const home = useCallback(() => setOut(false), [])
  // It opens over the pads each time.
  const [near, setNear] = useState(false)
  useEffect(() => { if (!playing) setNear(false) }, [playing])
  // Whatever takes the screen closes it; put away or out of GO, it is quiet too.
  useEffect(() => { voidsirenReady(ready) }, [ready])
  // The very moment it is, not once the screen has caught up: a slow phone may take a while to draw what comes next.
  useEffect(() => {
    const look = (): void => {
      const t = useTerrain.getState(), v = useFollowView.getState()
      if (voiceOpen() && (!t.active || v.on || v.away || !isVoidsiren(t.inventory.hotbar[t.inventory.slot]))) { hush(); lightOut() }
    }
    const off = [useTerrain.subscribe(look), useFollowView.subscribe(look)]
    return () => { for (const f of off) f(); voidsirenReady(false); hush(); lightOut() }
  }, [])
  const frame = useRef<Frame>({ box: null, el: null, read, home }).current
  frame.box = box
  frame.el = el
  // As sharp as a phone's own picture, up to twice over: its tines are a few pixels wide.
  const dpr = touchScreen() ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : undefined
  return (
    <>
      <div ref={ref} className={`terrain-held terrain-held--voidsiren${walking && !playing ? ' is-walking' : ''}${playing || out ? ' is-out' : ''}${playing ? ' is-raised' : ''}${playing && near ? ' is-near' : ''}${shown ? ' is-shown' : ''}`} style={shown ? undefined : { visibility: 'hidden' }} aria-hidden>
        {playing && <VoidsirenLight low={LOWEST} high={LOWEST + TINES - 1} near={near} />}
        <span className="voidsiren__mark voidsiren__mark--hand" />
        <span className="voidsiren__mark voidsiren__mark--room" />
        <span className="voidsiren__mark voidsiren__mark--near" />
        <div className="voidsiren__sway">
          <HeldView shown={shown && parts !== null} camera={VOIDSIREN_CAMERA} className="voidsiren__view" dpr={dpr}>
            {parts && <Instrument parts={parts} shown={shown} playing={playing} near={near} frame={frame} />}
          </HeldView>
        </div>
      </div>
      {playing && <Playing box={box} el={el} near={near} onNear={setNear} />}
    </>
  )
}
