/**
 * HeldVoidsiren.tsx: the Voidsiren in your hand, and playing it.
 *
 * In your hand it is carried by its handle at the bottom right, behind the controls, and everything works as with
 * anything else in hand. Its slot chosen (terrain/Hotbar.tsx), PLAY or E opens it: it comes up in front of you, upright
 * over its pads, a pad for each of its tines (VoidsirenPads.tsx); the tines themselves can be pressed and strummed too
 * (lib/voidsiren/strum.ts), and the button by the ✕ brings it close for two thumbs, the pads away. It has the screen to
 * itself until the ✕ or Esc closes it, back into the hand. Everything else is out of sight in its place (voidsiren.css),
 * nobody walks, no key does anything but play, and the mouse is free. The menu, the bag, VIEW, another slot or leaving GO
 * closes it too. Put away or out of GO, it is quiet at once; closed, its last notes ring out. Played for itself, the
 * notes so far show as marks over the pads, and once there is one a quiet ✕ clears them and SAVE keeps them in the bag
 * as a melody (hud/melody/FreeMelodyLine.tsx, owner, 2026-12-25); nothing else played here is kept or sent.
 *
 * At a chest or a door that opens to a melody (store/useMelody.ts) it comes up the same way in front of it, whatever is in
 * your hand, with one line for the lock: its name, a mark for each note, HEAR IT for its maker (hud/melody/
 * useMelodyLock.ts has what is played there). Played right, the place's answer lights each note's tine and pad and opens a
 * larger light behind it; it rises and turns, all the colours come up together on the last note, as the lid or the door
 * opens, and hold; then the light goes and it sinks back into the hand.
 *
 * It is drawn in the one canvas every held thing shares (scene/heldStage.tsx), the whole screen wide: often while a tine
 * rings, it moves or you turn; a few times a second for its slow turning. The floating is the box's own (CSS).
 */

import { useFrame, useThree } from '@react-three/fiber'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent, type ReactNode, type SyntheticEvent } from 'react'
import { BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, Vector2, type Group, type PerspectiveCamera } from 'three'
import { HeldView } from '../../scene/heldStage'
import { touchScreen } from '../../scene/renderBudget'
import { cameraPose } from '../../lib/cameraPose'
import { holdEveryKey } from '../../hud/melody/keyboard'
import { MelodyLine } from '../../hud/melody/MelodyBar'
import { FreeMelodyLine, type PlayedNote } from '../../hud/melody/FreeMelodyLine'
import { MAX_SAVED_NOTES } from '../../lib/melody/savedMelodies'
import { playTine } from '../../hud/melody/tines'
import { useMelodyLock, type MelodyPhase, type MelodyShow } from '../../hud/melody/useMelodyLock'
import { ModalClose } from '../../hud/ui/ModalClose'
import { useEscape } from '../../hooks/useEscape'
import { freeMouse, recaptureSoon } from '../../hooks/useMouseLock'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { playAnswer } from '../../lib/melody/voice'
import { useFollowView } from '../../store/followView'
import { useMelody, type MelodyAt } from '../../store/useMelody'
import { useTerrain } from '../../store/useTerrain'
import { useWalk } from '../../store/useWalk'
import { raiseVoidsiren, useVoidsiren, voidsirenPlaying, voidsirenReady } from '../../store/useVoidsiren'
import { isVoidsiren } from '../../lib/voidsiren/item'
import { loadVoidsiren } from '../../lib/voidsiren/loadModel'
import { TINE_ROW, tineY, voidsirenGeometry, type VoidsirenParts } from '../../lib/voidsiren/model'
import { KEYS, LOWEST, TINES } from '../../lib/voidsiren/notes'
import { bakeSky, glowMaterial, newMoving, noiseTexture, voidsirenMaterials } from '../../lib/voidsiren/material'
import { VOIDSIREN_CAMERA, aimCamera, swayAt, tineLines, type Box, type Room, type Way } from '../../lib/voidsiren/pose'
import { Strum, type Point } from '../../lib/voidsiren/strum'
import { hush, keepVoice, pluckTine, voiceOpen } from '../../lib/voidsiren/voice'
import VoidsirenLight, { lightAll, lightNote, lightOut } from './VoidsirenLight'
import { VoidsirenPads, nextFrame } from './VoidsirenPads'
import './voidsiren.css'

/** How fast a tine's light goes, a second: gone in about two. */
const FADE = 2.76
/** How far a ringing tine trembles at its point, and how fast. */
const TREMBLE = 0.0062, TREMBLE_HZ = 13.5
/** How long it takes to come up from the hand, or close, or to go back, ms. */
const GLIDE_MS = 280
/** How fast it goes into the pose it holds once a lock has opened, a second. */
const WON_RATE = 2.6
/** How long it holds it, all its colours up, and how long the light then takes to go, ms. */
const HOLD_MS = 2200, OVER_MS = 900
/** How much larger the light of a note the place plays back is than one you play. */
const ANSWER_SIZE = 1.35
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
  glow(index, later)
}
/** Its tine lit and trembling, and its light behind it, `size` times as large as it is played. */
function glow(index: number, later = 0, size = 1): void {
  rung[index] = performance.now() + later
  rings++
  nextFrame(() => { if (voidsirenPlaying()) lightNote(LOWEST + index, across(index), HEARD[0] + ((HEARD[1] - HEARD[0]) * index) / (TINES - 1), size) })
}
/** Where in the row a tine hangs, -1 to 1. */
const across = (index: number): number => TINE_ROW[index].x / ROW_END
/** A note's tine; one under the lowest, of a lock made before, is lit as the lowest. */
const tineOf = (midi: number): number => Math.min(TINES - 1, Math.max(0, midi - LOWEST))

/** Tines from the lowest to the highest, whose colours join the tune's own when all of them come up together. */
const EVERY_COLOUR = [0, 0.33, 0.66, 1].map((t) => Math.round(t * (TINES - 1)))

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
function Instrument({ parts, shown, playing, near, won, frame }: { parts: VoidsirenParts; shown: boolean; playing: boolean; near: boolean; won: number; frame: Frame }): JSX.Element {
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
  // How far it is on its way from the hand to upright, from there to the thumbs, and to how it is held when a lock has opened, 0 to 1 each.
  const way = useRef({ open: 0, near: 0, won: 0 }).current
  const wayNow = useCallback((): Way => ({ open: ease(way.open), near: ease(way.near), won: still ? 0 : way.won, sway: still ? 0 : swayAt(performance.now()) }), [way, still])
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
    if (!shown) { way.open = way.near = way.won = 0; frame.home(); return }
    const pose = new Quaternion(0, 0, 0, 0)
    let raf = 0, skipped = 0, last = performance.now(), swayed = 0, box: Box | null = null, heard = -1, drawnRinging = false
    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop)
      const goal = { open: playing ? 1 : 0, near: near && playing ? 1 : 0 }, by = still ? 1 : Math.min(100, Math.max(0, now - last)) / GLIDE_MS
      const moving = way.open !== goal.open || way.near !== goal.near || (!still && now - swayed >= SWAY_EVERY[playing ? 1 : 0])
      const up = playing ? won : 0, rising = Math.abs(up - way.won) > 0.002
      way.won = rising ? way.won + (up - way.won) * (1 - Math.exp((-WON_RATE * Math.min(100, Math.max(0, now - last))) / 1000)) : up
      last = now
      for (const k of ['open', 'near'] as const) way[k] = goal[k] ? Math.min(1, way[k] + by) : Math.max(0, way[k] - by)
      if (!playing && way.open === 0) frame.home()
      const ringing = rung.some((at) => now - at < 2200), same = !moving && !rising && !ringing && !drawnRinging && heard === rings && box === frame.box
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
  }, [shown, playing, near, won, still, invalidate, frame, made, way])

  useFrame(() => {
    const g = group.current
    if (!g || !frame.box) return
    const m = made.moving, now = performance.now(), to = wayNow()
    const { q, at } = aimCamera(camera, frame.box, to)
    g.position.copy(at)
    g.quaternion.copy(q)
    m.uTurn.value.setFromMatrix4(turn.current.makeRotationFromQuaternion(cameraPose))
    m.uUp.value = to.open
    const lit = way.won * (still ? 0.85 : 0.8 + 0.12 * Math.sin(now / 260))
    m.uPearl.value.set(lit, lit, lit)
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

/** Its own tines under fingers or a mouse held down, for the pane that takes every press beside the pads and the ✕. */
function useStrum(box: Box | null, el: Element | null, near: boolean, play: (note: number, later?: number) => void): Pick<React.DOMAttributes<HTMLDivElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'> {
  const still = useReducedMotion()
  // Where they are this very moment, turning as they do.
  const lines = box && (() => tineLines(box, { open: 1, near: near ? 1 : 0, sway: still ? 0 : swayAt(performance.now()) }))
  const strum = useRef<Strum>()
  strum.current ??= new Strum()
  const s = strum.current, was = useRef(new Map<number, { at: number; last: number; on: (x: number, y: number) => Point }>()).current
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

/** What the pane it is played on needs to know of where it is drawn. */
interface Where { box: Box | null; el: Element | null; near: boolean; onNear: (on: boolean) => void }

/** The pads it is played on and the ✕, on a pane over the whole scene: no press gets through to it, so none takes the
 *  mouse. `play` is a note pressed, on a pad, a tine or a key; false: it was not taken. */
function Pane({ box, el, near, onNear, light, play, onClose, onTap, className = '', children }: Where & { light: MutableRefObject<((note: number) => void) | null>; play: (note: number, later?: number) => boolean; onClose: () => void; onTap?: () => void; className?: string; children?: ReactNode }): JSX.Element {
  const both = (note: number, later = 0): void => { if (play(note, later)) light.current?.(note) }
  const tines = useStrum(box, el, near, both)
  const key = useRef(both)
  key.current = both
  // As a modal: walking stops as it opens, and the keys and the controls stand down (hooks/useEscape.ts, store/walkInput.ts).
  useEscape('modal', true, onClose)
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
    if (note !== undefined) key.current(note)
    return true
  }), [])
  return (
    <div ref={pane} className={`voidsiren__play${near ? ' is-near' : ''}${className}`} role="group" aria-label="The Voidsiren" {...tines} onPointerDownCapture={onTap} onClick={stop} onWheel={stop} onContextMenu={(e) => e.preventDefault()}>
      {children}
      <div className="mbar chamfered voidsiren__pads">
        <VoidsirenPads onNote={(note) => play(note)} light={light} />
      </div>
      <button type="button" className="modal-close voidsiren__nearer" aria-label={near ? 'Pads' : 'Close up'} title={near ? 'Pads' : 'Close up'} onClick={() => onNear(!near)}>{near ? <ZoomOut size={14} aria-hidden /> : <ZoomIn size={14} aria-hidden />}</button>
      <ModalClose className="voidsiren__close" onClose={onClose} title="Close (Esc)" />
    </div>
  )
}

/** Played for itself: the notes so far kept for its line, the first MAX_SAVED_NOTES, each as it sounds (a strum's later). */
function Playing(where: Where): JSX.Element {
  const light = useRef<((note: number) => void) | null>(null)
  const close = useCallback(() => raiseVoidsiren(false), [])
  const [played, setPlayed] = useState<PlayedNote[]>([])
  // A note played past the most kept: what is shown is no longer all that was played, so it is no saved melody.
  const [over, setOver] = useState(false)
  const clear = useCallback(() => { setPlayed([]); setOver(false) }, [])
  const play = (note: number, later = 0): boolean => {
    pluck(note, later)
    const at = { midi: LOWEST + note, ms: performance.now() + later }
    setPlayed((p) => {
      if (p.length < MAX_SAVED_NOTES) return [...p, at]
      setOver(true)
      return p
    })
    return true
  }
  return (
    <Pane {...where} light={light} play={play} onClose={close} className=" is-free">
      <FreeMelodyLine played={played} over={over} onClear={clear} />
    </Pane>
  )
}

/** How long after the answer begins a tap may end it, ms: the last taps of a quick hand are still notes. */
const TAP_AFTER_MS = 900

/** Played at a chest or a door that opens to a melody. */
function PlayingAt({ at, onPhase, ...where }: Where & { at: MelodyAt; onPhase: (phase: MelodyPhase) => void }): JSX.Element {
  const light = useRef<((note: number) => void) | null>(null)
  const lit = (midi: number): void => { if (midi >= LOWEST) light.current?.(midi - LOWEST) }
  const show: MelodyShow = {
    hear: (midi) => { playTine(midi); glow(tineOf(midi)); lit(midi) },
    answer: (midi, last, tune) => {
      playAnswer(midi, last)
      glow(tineOf(midi), 0, ANSWER_SIZE)
      lit(midi)
      if (last) nextFrame(() => { if (voidsirenPlaying()) lightAll([...tune.map(tineOf), ...EVERY_COLOUR].map((i) => ({ midi: LOWEST + i, across: across(i) })), HOLD_MS + OVER_MS, ANSWER_SIZE) })
    },
    hold: HOLD_MS, over: OVER_MS,
  }
  const p = useMelodyLock(at, show), since = useRef(0), { onNear } = where
  useLayoutEffect(() => {
    onPhase(p.phase)
    // The answer is seen with all of it in front of you.
    if (p.phase === 'answer') { since.current = performance.now(); onNear(false) }
  }, [p.phase, onPhase, onNear])
  const play = (note: number, later = 0): boolean => {
    if (p.phase !== 'play') return false
    pluck(note, later)
    p.note(LOWEST + note)
    return true
  }
  return (
    <Pane {...where} light={light} play={play} onClose={p.putAway} onTap={p.phase === 'play' ? undefined : () => { if (performance.now() - since.current > TAP_AFTER_MS) p.skip() }} className={` is-lock${p.phase === 'play' ? '' : ' is-won'}`}>
      <MelodyLine at={at} played={p} />
    </Pane>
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
  const ready = shown && !covered && !away && !bag && parts !== null
  // A lock is played wherever you stand by it, in GO or not; its pads are there before the instrument is.
  const at = useMelody((s) => s.at)
  const lock = at !== null && !covered
  const [phase, setPhase] = useState<MelodyPhase>('play')
  const playing = lock || (raised && ready)
  const { ref, box, el, read } = useBox()
  // From the moment it opens until it is back in the hand it has the whole screen to be drawn on, else its corner.
  const [out, setOut] = useState(false)
  useLayoutEffect(() => { if (playing) setOut(true) }, [playing])
  const home = useCallback(() => setOut(false), [])
  // Raised at a lock with something else in the hand: there until it has sunk away again.
  const there = shown || playing || out
  // It opens over the pads each time.
  const [near, setNear] = useState(false)
  useEffect(() => { if (!playing) setNear(false) }, [playing])
  // Whatever takes the screen closes it; put away or out of GO, it is quiet too.
  useEffect(() => { voidsirenReady(ready) }, [ready])
  // At a lock the mouse is free at once; the lock open and nothing in the way, it goes back to looking.
  useLayoutEffect(() => {
    if (!lock) return
    useVoidsiren.setState({ lock: true })
    freeMouse()
    return () => { useVoidsiren.setState({ lock: false }); setPhase('play'); lightOut() }
  }, [lock])
  const won = useRef(false)
  if (lock) won.current = phase !== 'play'
  useEffect(() => { if (!lock && won.current) { won.current = false; recaptureSoon() } }, [lock])
  // The very moment it is, not once the screen has caught up: a slow phone may take a while to draw what comes next.
  useEffect(() => {
    const look = (): void => {
      const t = useTerrain.getState(), v = useFollowView.getState()
      if (voiceOpen() && !useVoidsiren.getState().lock && (!t.active || v.on || v.away || !isVoidsiren(t.inventory.hotbar[t.inventory.slot]))) { hush(); lightOut() }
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
      <div ref={ref} className={`terrain-held terrain-held--voidsiren${walking && !playing ? ' is-walking' : ''}${playing || out ? ' is-out' : ''}${playing ? ' is-raised' : ''}${playing && near ? ' is-near' : ''}${there ? ' is-shown' : ''}${there && !shown && !playing ? ' is-going' : ''}${lock ? ' is-lock' : ''}${lock && phase === 'over' ? ' is-over' : ''}`} style={there ? undefined : { visibility: 'hidden' }} aria-hidden>
        {playing && <VoidsirenLight low={LOWEST} high={LOWEST + TINES - 1} near={near} back={lock ? 0.8 : 1} />}
        <span className="voidsiren__mark voidsiren__mark--hand" />
        <span className="voidsiren__mark voidsiren__mark--room" />
        <span className="voidsiren__mark voidsiren__mark--near" />
        <div className="voidsiren__sway">
          <HeldView shown={there && parts !== null} camera={VOIDSIREN_CAMERA} className="voidsiren__view" dpr={dpr}>
            {parts && <Instrument parts={parts} shown={there} playing={playing} near={near} won={!lock || phase === 'play' || phase === 'over' ? 0 : phase === 'answer' ? 0.55 : 1} frame={frame} />}
          </HeldView>
        </div>
      </div>
      {playing && (lock && at ? <PlayingAt key={at.id} at={at} onPhase={setPhase} box={box} el={el} near={near} onNear={setNear} /> : <Playing box={box} el={el} near={near} onNear={setNear} />)}
    </>
  )
}
