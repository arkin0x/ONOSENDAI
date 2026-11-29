/**
 * MoveHandles.tsx - move handles on the object (workshop redesign, phase 2,
 * decision 2), in place of the nine-key pad that covered a quarter of a
 * phone. While anything is held, three handles stand out from its middle,
 * one per axis, in the axes' colors (X red, Y green, Z blue, as the view
 * ball draws them). Drag one to slide what is held along that axis in grid
 * steps; tap one for a single step its way. A whole drag is one UNDO. The
 * keys are unchanged, and the old pad is in MORE.
 *
 * Drawn over the canvas, not in it: a handle is a 44px button that takes the
 * press before the bench can, so a point under a handle is never picked by
 * mistake (orbit a little to reach it). The bench reports where they stand
 * every frame it draws (benchAxes reportHandles); they are moved here without
 * React, as the compass labels are.
 *
 * Their middle is BY SIZE (owner, 2026-11-23: "move the selection by units
 * of the selection itself"): a chip that switches every move (drag, tap, the
 * keys; X) between the grid step and the held size on each axis, which its
 * second line prints ("16 × 16 × 16", in grid units, the step a move takes
 * either way). It sat on the held middle and hid the very point it moved
 * (owner, 2026-11-29: "put it floating in the top left relative to the point
 * so we can see the vertex it's currently covering"). Now it floats beside
 * it, its bottom right corner 24px left of and above the point, and travels
 * with it (bySizeBox): to another corner where that one would leave the
 * view or meet a handle or its line.
 *
 * In SET EYE (AVATAR's FIRST-PERSON EYE; shell/EyeBar) the same handles move
 * the eye: the middle is an eye marker, a cyan ring with an eye, and a dashed
 * line runs from it to the model's 0, 0, 0, labelled TODAY'S EYE, the eye
 * every avatar had before it could choose one.
 */

import { useEffect, useMemo, useRef } from 'react'
import { Eye, Ruler } from 'lucide-react'
import { TICKS_PER_UNIT, unitsLabel } from 'sno-core/shards'
import { dragHistory } from '../../lib/opacityStep'
import { useWorkshop } from '../../store/useWorkshop'
import { useBenchResolved } from '../../store/heldSize'
import { handleSteps, setHandleSink, useBenchView, type HandleFrame } from '../benchAxes'
import { slopFor } from '../deadZone'

/** How far a handle stands from the middle, in CSS pixels. */
export const HANDLE_REACH_PX = 72

const AXES = [
  { axis: 0 as const, label: '+X', cls: 'x' },
  { axis: 1 as const, label: '+Y', cls: 'y' },
  { axis: 2 as const, label: '+Z', cls: 'z' },
]

/**
 * Where a handle stands: `reach` pixels from the middle along the axis as it
 * looks on screen. An axis seen end on has no direction on screen; its
 * handle hides rather than sitting on the middle. Pure.
 */
export function handleAt(frame: HandleFrame, axis: 0 | 1 | 2, reach = HANDLE_REACH_PX): [number, number] | null {
  const [dx, dy] = frame.perUnit[axis]
  const len = Math.hypot(dx, dy)
  if (len < 4) return null
  return [frame.center[0] + (dx / len) * reach, frame.center[1] + (dy / len) * reach]
}

/** The BY SIZE chip's box in CSS pixels (styles.css .ws__bysize), and its gap from the point on each axis. */
export const BYSIZE_W = 84
export const BYSIZE_H = 44
export const BYSIZE_GAP = 24
/** A knob's radius (styles.css .ws__handle): the chip may come no nearer its middle. */
const KNOB_R = 22
/** Room kept from the view's edges. */
const EDGE_ROOM = 4

/** The part of the canvas left to see, in CSS pixels. */
export interface ViewBox { left: number; top: number; right: number; bottom: number }

/** Whether the segment from `a` to `b` crosses the box at x0, y0, `w` by `h` (Liang and Barsky's clip). */
function crosses(a: readonly [number, number], b: readonly [number, number], x0: number, y0: number, w: number, h: number): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  let t0 = 0, t1 = 1
  const sides: Array<[number, number]> = [[-dx, a[0] - x0], [dx, x0 + w - a[0]], [-dy, a[1] - y0], [dy, y0 + h - a[1]]]
  for (const [p, q] of sides) {
    if (p === 0) { if (q < 0) return false; continue }
    const t = q / p
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t } else { if (t < t0) return false; if (t < t1) t1 = t }
  }
  return true
}

/**
 * Where the BY SIZE chip goes for the handles in `frame`: its top left
 * corner, in CSS pixels. Above and left of the point first, its bottom right
 * corner BYSIZE_GAP from it on each axis, so the point, its dot and the move
 * handles all stay in sight. Then above right, below left and below right,
 * mirrored the same way: the first that stays inside `view` and clear of
 * every knob and the line out to it. If none is clear, the first inside the
 * view; if none is inside, above left held inside it. The gap is from the
 * point, wider than any dot is drawn (handleDots), however the division
 * shrinks them. Pure.
 */
export function bySizeBox(frame: HandleFrame, view: ViewBox, w = BYSIZE_W, h = BYSIZE_H, gap = BYSIZE_GAP): [number, number] {
  const [cx, cy] = frame.center
  const knobs = AXES.map(({ axis }) => handleAt(frame, axis)).filter((k): k is [number, number] => k !== null)
  const corners: Array<[number, number]> = [
    [cx - gap - w, cy - gap - h],
    [cx + gap, cy - gap - h],
    [cx - gap - w, cy + gap],
    [cx + gap, cy + gap],
  ]
  const inside = ([x, y]: [number, number]): boolean => x >= view.left + EDGE_ROOM && y >= view.top + EDGE_ROOM && x + w <= view.right - EDGE_ROOM && y + h <= view.bottom - EDGE_ROOM
  const clear = ([x, y]: [number, number]): boolean => knobs.every((k) => {
    const nx = Math.max(x, Math.min(x + w, k[0]))
    const ny = Math.max(y, Math.min(y + h, k[1]))
    return Math.hypot(k[0] - nx, k[1] - ny) > KNOB_R && !crosses(frame.center, k, x, y, w, h)
  })
  const pick = corners.find((c) => inside(c) && clear(c)) ?? corners.find(inside)
  if (pick) return pick
  const [x, y] = corners[0]
  return [
    Math.max(view.left + EDGE_ROOM, Math.min(view.right - EDGE_ROOM - w, x)),
    Math.max(view.top + EDGE_ROOM, Math.min(view.bottom - EDGE_ROOM - h, y)),
  ]
}

/** One step's length on `axis`, in ticks: the snap's for the eye; for the selection, its own size there with BY SIZE on (useWorkshop moveStep). */
function stepOf(axis: 0 | 1 | 2): number {
  const w = useWorkshop.getState()
  return w.eyeEdit ? w.step() : w.moveStep(axis)
}

/** One move of what the handles hold: the eye in SET EYE, else the selection. */
function moveHeld(axis: 0 | 1 | 2, delta: number): void {
  const w = useWorkshop.getState()
  if (w.eyeEdit) w.moveEye(axis, delta)
  else w.moveSelected(axis, delta)
}

/** BY SIZE's second line: the step a move takes on X, Y and Z, in grid units ("16 × 16 × 16", "1/2 × 1/2 × 1/2"). Pure on the store's moveStep. */
export function stepLine(moveStep: (axis: 0 | 1 | 2) => number): string {
  return ([0, 1, 2] as const).map((a) => unitsLabel(moveStep(a))).join(' × ')
}

/**
 * BY SIZE, the handles' middle: tap (or X) to step by what is held's own
 * size. Lit, it says so in the accent fill every lit chip has; its size and
 * its two lines never change, only what they say.
 */
function BySize({ hub }: { hub: React.Ref<HTMLButtonElement> }): JSX.Element {
  const on = useWorkshop((s) => s.stepBySize)
  // Measured again only when what it measures changes (a big held piece is many points), and only while something is held.
  const shard = useWorkshop((s) => s.current())
  const selection = useWorkshop((s) => s.selection)
  const partSel = useWorkshop((s) => s.partSel)
  const division = useWorkshop((s) => s.division)
  const resolved = useBenchResolved((s) => s.resolved)
  const steps = useMemo(() => (selection.length || partSel.length ? stepLine(useWorkshop.getState().moveStep) : ''), [shard, selection, partSel, division, on, resolved])
  return (
    <button
      ref={hub}
      className={`ws__handle-hub ws__bysize${on ? ' is-on' : ''}`}
      aria-pressed={on}
      aria-label={`By size. A move steps ${steps}.`}
      title={on ? `BY SIZE (X): a move steps by the size of what you hold: ${steps}` : `BY SIZE (X): a move steps by the grid: ${steps}. On: by the size of what you hold`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => { const w = useWorkshop.getState(); w.setStepBySize(!w.stepBySize) }}
      // Enter and Space here are this switch's, not the bench's (Enter there is FILL).
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') e.nativeEvent.stopPropagation() }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="ws__bysize-top">
        <Ruler size={12} strokeWidth={2.25} aria-hidden />
        <b>BY SIZE</b>
        <kbd className="ws__key ws__bysize-key" aria-hidden>X</kbd>
      </span>
      <span className="ws__bysize-step">{steps}</span>
    </button>
  )
}

export function MoveHandles(): JSX.Element {
  const eyeEdit = useWorkshop((s) => s.eyeEdit)
  const root = useRef<HTMLDivElement>(null)
  const eyeLine = useRef<SVGLineElement>(null)
  const origin = useRef<HTMLSpanElement>(null)
  const lines = useRef<Array<SVGLineElement | null>>([])
  const knobs = useRef<Array<HTMLButtonElement | null>>([])
  const hub = useRef<HTMLElement | null>(null)
  const hubRef = (el: HTMLElement | null): void => { hub.current = el }
  const frame = useRef<HandleFrame | null>(null)
  // The drag in flight: which axis, where it began, the steps it has made, and the history to fold it into.
  const drag = useRef<{ axis: 0 | 1 | 2; id: number; x: number; y: number; perUnit: [number, number]; steps: number; travel: number; past: ReturnType<typeof useWorkshop.getState>['past']; before: ReturnType<ReturnType<typeof useWorkshop.getState>['current']>; shardId: string | null; slop: number; step: number } | null>(null)

  useEffect(() => {
    const draw = (f: HandleFrame | null): void => {
      frame.current = f
      const el = root.current
      if (!el) return
      el.hidden = f === null
      if (!f) return
      const h = hub.current
      if (h && !useWorkshop.getState().eyeEdit) {
        // Beside the point, never on it, inside what the sheets and the side panel leave of the canvas.
        const ins = useBenchView.getState().insets
        const at = bySizeBox(f, { left: 0, top: ins.top, right: (el.clientWidth || Infinity) - (ins.right ?? 0), bottom: (el.clientHeight || Infinity) - ins.bottom })
        h.style.transform = `translate(${at[0]}px, ${at[1]}px)`
      } else if (h) h.style.transform = `translate(${f.center[0]}px, ${f.center[1]}px)`
      // SET EYE: the dashed line down to 0, 0, 0 and its label, where the origin is in front of the camera.
      const o = f.origin ?? null
      if (eyeLine.current) {
        eyeLine.current.style.display = o ? '' : 'none'
        if (o) { eyeLine.current.setAttribute('x1', String(f.center[0])); eyeLine.current.setAttribute('y1', String(f.center[1])); eyeLine.current.setAttribute('x2', String(o[0])); eyeLine.current.setAttribute('y2', String(o[1])) }
      }
      if (origin.current) {
        origin.current.style.display = o ? '' : 'none'
        if (o) origin.current.style.transform = `translate(${o[0]}px, ${o[1]}px)`
      }
      AXES.forEach(({ axis }) => {
        const at = handleAt(f, axis)
        const line = lines.current[axis]
        const knob = knobs.current[axis]
        if (line) {
          line.style.display = at ? '' : 'none'
          if (at) { line.setAttribute('x1', String(f.center[0])); line.setAttribute('y1', String(f.center[1])); line.setAttribute('x2', String(at[0])); line.setAttribute('y2', String(at[1])) }
        }
        if (knob) {
          knob.style.display = at ? '' : 'none'
          if (at) knob.style.transform = `translate(${at[0]}px, ${at[1]}px)`
        }
      })
    }
    setHandleSink(draw)
    return () => setHandleSink(null)
  }, [])

  const down = (axis: 0 | 1 | 2) => (e: React.PointerEvent<HTMLButtonElement>): void => {
    const f = frame.current
    if (!f || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    e.stopPropagation()
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* followed by the element anyway */ }
    const st = useWorkshop.getState()
    drag.current = { axis, id: e.pointerId, x: e.clientX, y: e.clientY, perUnit: f.perUnit[axis], steps: 0, travel: 0, past: st.past, before: st.current(), shardId: st.currentId, slop: slopFor(e.pointerType), step: stepOf(axis) }
  }
  const move = (e: React.PointerEvent<HTMLButtonElement>): void => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    d.travel = Math.max(d.travel, Math.hypot(dx, dy))
    if (d.travel < d.slop) return
    // Measured once as the drag began: the count of steps stays in one length, and a big piece is not measured again every move.
    const step = d.step
    const steps = handleSteps(dx, dy, d.perUnit, TICKS_PER_UNIT, step)
    if (steps !== d.steps) {
      moveHeld(d.axis, (steps - d.steps) * step)
      d.steps = steps
    }
  }
  const up = (e: React.PointerEvent<HTMLButtonElement>): void => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    // A tap: one step the handle's way.
    if (d.travel < d.slop && e.type === 'pointerup') { moveHeld(d.axis, stepOf(d.axis)); return }
    // A drag: every step it made, one UNDO, as an OPACITY drag is (shardRows),
    // a full history too: the history keeps its cap, so its length tells nothing.
    const now = useWorkshop.getState()
    if (d.before && now.currentId === d.shardId && now.current() !== d.before) useWorkshop.setState({ past: dragHistory(d.past, d.before, now.past) })
  }

  return (
    <div className={`ws__handles${eyeEdit ? ' ws__handles--eye' : ''}`} ref={root} hidden aria-label={eyeEdit ? 'Move the eye' : 'Move handles'}>
      <svg className="ws__handles-lines" aria-hidden>
        {/* Under the handles' lines: the eye's line down to 0, 0, 0. */}
        {eyeEdit && <line ref={eyeLine} className="ws__eye-line" style={{ display: 'none' }} />}
        {AXES.map(({ axis, cls }) => <line key={cls} ref={(el) => { lines.current[axis] = el }} className={`ws__handle-line ws__handle-line--${cls}`} />)}
      </svg>
      {/* The origin's label stays put while the eye moves off it. */}
      {eyeEdit && (
        <span className="ws__eye-origin" ref={origin} style={{ display: 'none' }} aria-hidden>
          <i className="ws__eye-origin-dot" /><span className="ws__eye-origin-label">0, 0, 0 · TODAY'S EYE</span>
        </span>
      )}
      {eyeEdit
        ? <span className="ws__handle-hub ws__handle-hub--eye" ref={hubRef} aria-hidden><Eye size={16} strokeWidth={2.25} /><b>EYE</b></span>
        : <BySize hub={hubRef} />}
      {AXES.map(({ axis, label, cls }) => (
        <button
          key={cls}
          ref={(el) => { knobs.current[axis] = el }}
          className={`ws__handle ws__handle--${cls}`}
          aria-label={`Move ${eyeEdit ? 'the eye ' : ''}along ${label.slice(1)}: drag, or tap for one step`}
          title={`Drag to move ${eyeEdit ? 'the eye ' : ''}along ${label.slice(1)} in grid steps; tap for one step`}
          onPointerDown={down(axis)}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onContextMenu={(e) => e.preventDefault()}
          // From the keyboard: one step, as a tap.
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.nativeEvent.stopPropagation(); moveHeld(axis, stepOf(axis)) } }}
        >
          <span>{label}</span>
        </button>
      ))}
    </div>
  )
}
