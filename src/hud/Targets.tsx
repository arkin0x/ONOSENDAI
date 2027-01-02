/**
 * Targets.tsx — the HUD half of the target system.
 *
 * Reads the projections TargetProjector wrote and draws one marker per target,
 * on its own animation frame rather than through React. A marker moves whenever
 * the camera moves, which is most frames, and re-rendering the HUD tree at that
 * rate to nudge two divs would be absurd.
 *
 * In frame it is a reticle sitting on the thing. Out of frame it is a chevron
 * pinned to the nearest edge, rotated to point at it. Both carry the same label
 * and distance, so it reads as one object that is sometimes visible rather than
 * as two different indicators.
 *
 * Never over the menu (owner, 2026-11-23: "can we make these target markers
 * not go over the menus?"). The layer sits under the HUD, so a panel always
 * draws over a marker (styles.css). And a chevron stops short of the panels
 * and the other overlays BUILD's framing measures (hooks/useCover), in the
 * part of the screen they leave uncovered, so it stays in sight instead of
 * going under them (lib/markerClear). A target on screen but behind a panel
 * is pointed at from the panel's edge the same way.
 *
 * Behind you, a marker points the way you would turn to face the target:
 * the left or the right edge for one level with you, the top or the foot
 * for one mostly above or below (lib/behindMarker). Whether it is behind and
 * which side it is on are both held a little past the turning point, so a
 * target nearly straight behind, above or below does not flick the marker
 * between edges. At the camera's side its bearing is the chevron's, so it
 * hands over without a leap: one element, moved, never a second one put up.
 *
 * A marker behind you that ends on the screen's edge then moves along the
 * edge to the nearest place clear of the HUD standing there (the hotbar,
 * the chips, the compass, the menu button, the chat, and the pad and the
 * deploy bar at their unfolded extent, so a tap folding them never moves
 * it), of the chevrons, and of the markers behind you already placed, in
 * their order round the edge, so they stack instead of piling up. Near the
 * right side its name stands left of the chevron, on the screen. Chevrons
 * for targets in front are placed exactly as before: none of this moves
 * them, so a toast in the chip stack or the chat opening never slides one.
 * (A toast on the top line in a ship on a phone on its side is a cover, so a
 * chevron heading up stops short of it: hud/ToastChip.tsx placeToast.)
 * Only another chevron in the same place does: the later one stands clear of
 * it, up or down the screen toward the middle (lib/markerClear stackClear).
 */

import { useEffect, useRef } from 'react'
import { formatDistance } from 'sno-core/scale'
import { hudChosen, targetDistance, targetScreens, viewAxis, viewLens, type CyberTarget, type TargetScreen } from '../lib/targets'
import { labelDrop } from '../lib/avatarLabel'
import { verdictFadeAt } from '../lib/verdictFade'
import { Flame } from 'lucide-react'
import { boxesOverlap, edgePlace, hiddenByCover, markerBox, stackClear, type Reach } from '../lib/markerClear'
import { backDirection, backMode, edgeRect, flipFrom, labelLeft, mirrorReach, onFrame, perimeterClear, perimeterOf, pickSide, type BackSide } from '../lib/behindMarker'
import type { Box, Cover } from '../lib/coverBand'
import { readCovers, readGuards, setCoverWatch, type Guard } from '../hooks/useCover'
import { useWorkshop } from '../store/useWorkshop'
import { useProfile } from '../hooks/useProfile'
import { ProfilePic } from './ProfileBadge'

/** Keep chevrons off the very edge, where they get clipped. */
const EDGE_INSET = 26

/**
 * How far the chevron reaches from the marker's point, turned any way: the
 * 13px glyph about the point, with a margin.
 */
const CHEVRON: Reach = { left: -10, top: -10, right: 10, bottom: 10 }

/** The name and distance's width before it has been measured, px. */
const BODY_GUESS = 96

/**
 * The name and distance's measured width is rounded up to this many pixels,
 * so a distance ticking from 31.1 to 31.2 nm does not nudge a chevron that
 * stands beside a panel on the right.
 */
const BODY_STEP = 16

/**
 * How far a marker off screen reaches from its point, its name and distance
 * as well as the chevron: the body stands 14px right of the point
 * (styles.css .target__body), centred on it vertically.
 */
export function reachFor(bodyWidth: number, bodyHeight: number): Reach {
  const w = Math.ceil(bodyWidth / BODY_STEP) * BODY_STEP
  const half = Math.max(CHEVRON.bottom, Math.ceil(bodyHeight / 2) + 2)
  return { left: CHEVRON.left, top: -half, right: Math.max(CHEVRON.right, 14 + w + 4), bottom: half }
}

/**
 * How long the HUD the edge markers keep clear of is still measured after
 * the last one leaves the edge, ms: a target hovering at the screen's side
 * would otherwise start and stop the measuring every few frames.
 */
const GUARD_LINGER_MS = 2000

/**
 * How far past a panel's edge a target behind it must come before it is drawn
 * on the target again, px: a target moving along the edge would otherwise
 * flick between its ring and a chevron beside the panel.
 */
const HIDE_MARGIN = 8

/** Reticle bounds in pixels. Small enough to read as an annotation. */
const RING_MIN = 15
const RING_MAX = 46

interface Props {
  targets: CyberTarget[]
}

/** One marker's elements, found once, and the values last written to them. */
interface Written {
  el: HTMLElement
  body: HTMLElement | null
  arrow: HTMLElement | null
  ring: HTMLElement | null
  dist: HTMLElement | null
  /** How far the marker reaches off screen, from its name's measured size. */
  reach: Reach
  /** Whether its target counts as behind you, held (lib/behindMarker backMode); null until first seen off screen. */
  back: boolean | null
  /** The side it points to while its target is behind you, else null (lib/behindMarker pickSide). */
  side: BackSide | null
  /** Its name stands left of the chevron (near the screen's right side). */
  flip: boolean
  /** The HUD target on screen: its name stands left of its circle, clear of another marker or the screen's side (lib/behindMarker labelLeft). */
  left: boolean
  last: {
    transform?: string
    mode?: string
    side?: string
    flip?: string
    under?: string
    top?: string
    arrow?: string
    ring?: string
    dist?: string
    opacity?: string
  }
}

/** Where one marker stands this frame, worked out before anything is written. */
interface Plan {
  m: Written
  s: TargetScreen
  t: CyberTarget
  px: number
  py: number
  angle: number
  shown: boolean
  under: boolean
  /** On the screen's edge: moved along it clear of the HUD and the markers before it. */
  edge: boolean
  /** How far round the edge it wants to stand (lib/behindMarker perimeterOf). */
  at: number
}

export function Targets({ targets }: Props): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  // Each marker's elements and what it was last given, so a frame writes
  // only what changed. Every write used to happen every frame, the distance
  // text included: replacing a text node is a layout and a repaint of that
  // marker's layer (each is its own, will-change: transform), so a still
  // view with forty people in it re-rastered forty markers a frame
  // (arkinox, 2026-10-20: the laptop "still isn't great"; a Chrome trace of
  // a loaded scene). Kept across the effect's runs: the target list is
  // rebuilt whenever anyone nearby moves, and starting over then would
  // rewrite every marker each time.
  const written = useRef(new Map<string, Written>())
  // The name and distance's size, from a ResizeObserver (its callback runs
  // after layout, so the read is free), never read inside the frame.
  const sizer = useRef<ResizeObserver | null>(null)
  const byBody = useRef(new Map<Element, Written>())
  // The covers in this layer's pixels, worked out again only when the
  // measurement or the layer's size changes.
  const local = useRef<{ from: readonly Cover[] | null; w: number; h: number; boxes: Box[] }>({ from: null, w: 0, h: 0, boxes: [] })
  // What a marker on the edge keeps clear of, in this layer's pixels, the same way.
  const guarded = useRef<{ from: readonly Guard[] | null; covers: readonly Cover[] | null; w: number; h: number; boxes: Box[] }>({ from: null, covers: null, w: 0, h: 0, boxes: [] })
  // Whether that HUD is being measured (hooks/useCover 'guards'), and when a marker last stood on the edge.
  const guardWatch = useRef({ on: false, seen: 0 })
  // Each frame's placements, kept and reused so a frame allocates nothing per marker.
  const plans = useRef<Plan[]>([])
  const edgeOrder = useRef<Plan[]>([])

  // The overlays are measured while there is a marker to keep clear of them
  // (hooks/useCover), and not under the workshop, which covers the scene and
  // stops its frames (review of #508).
  const benchOpen = useWorkshop((s) => s.open)
  const watch = targets.length > 0 && !benchOpen
  const watching = useRef(watch)
  watching.current = watch
  useEffect(() => {
    if (!watch) return
    setCoverWatch(true, 'targets')
    return () => { setCoverWatch(false, 'targets') }
  }, [watch])
  useEffect(() => () => {
    if (guardWatch.current.on) setCoverWatch(false, 'guards')
    guardWatch.current.on = false
    sizer.current?.disconnect()
    sizer.current = null
    byBody.current.clear()
    // Every marker is found and observed afresh if the component comes back (a fast refresh).
    written.current.clear()
  }, [])

  useEffect(() => {
    let raf = 0
    const kept = written.current
    const bodies = byBody.current
    const ids = new Set(targets.map((t) => t.id))
    const forget = (m: Written): void => {
      if (!m.body) return
      bodies.delete(m.body)
      sizer.current?.unobserve(m.body)
    }
    for (const [id, m] of kept) if (!ids.has(id)) { forget(m); kept.delete(id) }
    if (!sizer.current && typeof ResizeObserver !== 'undefined') {
      sizer.current = new ResizeObserver((entries) => {
        for (const e of entries) {
          const m = bodies.get(e.target)
          if (m) m.reach = reachFor(e.contentRect.width, e.contentRect.height)
        }
      })
    }
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const root = host.current
      if (!root) return
      const w = root.clientWidth
      const h = root.clientHeight
      const covers = readCovers()
      const lc = local.current
      if (lc.from !== covers || lc.w !== w || lc.h !== h) {
        // Measured in viewport pixels; this layer's are from its own corner.
        const o = covers.length ? root.getBoundingClientRect() : { left: 0, top: 0 }
        lc.from = covers
        lc.w = w
        lc.h = h
        // Not the pad (hooks/useCover CoverOptions).
        // Clipped to the layer: a panel just off the screen is no reason to stop short.
        lc.boxes = []
        for (const c of covers) {
          if (c.markers === false) continue
          const b = { left: Math.max(0, c.box.left - o.left), top: Math.max(0, c.box.top - o.top), right: Math.min(w, c.box.right - o.left), bottom: Math.min(h, c.box.bottom - o.top) }
          if (b.right > b.left && b.bottom > b.top) lc.boxes.push(b)
        }
      }
      const boxes = lc.boxes
      // What a marker behind you on the edge keeps clear of, in this layer's
      // pixels: the guards (the hotbar, the chips, the compass, and the pad
      // and the deploy bar at their unfolded extent, so a tap folding them
      // never moves it) and every cover the chevrons stop beside. The
      // chevrons themselves never see the guards. Worked out again only
      // when they change.
      const guards = readGuards()
      const lg = guarded.current
      if (lg.from !== guards || lg.covers !== covers || lg.w !== w || lg.h !== h) {
        const o = guards.length || covers.length ? root.getBoundingClientRect() : { left: 0, top: 0 }
        lg.from = guards
        lg.covers = covers
        lg.w = w
        lg.h = h
        lg.boxes = []
        const put = (b: Box): void => {
          const c = { left: Math.max(0, b.left - o.left), top: Math.max(0, b.top - o.top), right: Math.min(w, b.right - o.left), bottom: Math.min(h, b.bottom - o.top) }
          if (c.right > c.left && c.bottom > c.top) lg.boxes.push(c)
        }
        for (const g of guards) put(g.box)
        for (const c of covers) if (c.markers !== false) put(c.box)
      }
      // The picture's middle, which BUILD's lens shift moves off the window's
      // (lib/targets viewAxis): an off-screen marker points from here.
      const cx = ((viewAxis.x + 1) / 2) * w
      const cy = ((1 - viewAxis.y) / 2) * h
      const rect = edgeRect(w, h, EDGE_INSET)

      // First where each marker would stand on its own; then the ones on
      // the edge, in their order round it, each clear of the HUD and of
      // those before it; then the writes.
      const list = plans.current
      let n = 0
      let edges = 0
      // Markers not moved along the edge (chevrons, and any stopped beside a
      // panel), which the markers behind you on the edge keep clear of.
      let others: Box[] | null = null
      // The chevrons for targets in front placed so far, which a later one in the same place stacks clear of (stackClear).
      let fronts: Box[] | null = null
      // The HUD target's chevrons in front this frame, which keep clear of the HUD (its guards measured meanwhile).
      let hudFronts = 0
      for (const t of targets) {
        const s = targetScreens[t.id]
        if (!s) continue
        let m = kept.get(t.id)
        if (!m || !m.el.isConnected) {
          if (m) { forget(m); kept.delete(t.id) }
          const el = root.querySelector<HTMLElement>(`[data-target="${t.id}"]`)
          if (!el) continue
          m = {
            el,
            body: el.querySelector<HTMLElement>('.target__body'),
            arrow: el.querySelector<HTMLElement>('.target__arrow'),
            ring: el.querySelector<HTMLElement>('.target__ring'),
            dist: el.querySelector<HTMLElement>('.target__dist'),
            reach: reachFor(BODY_GUESS, 20),
            back: null,
            side: null,
            flip: false,
            left: false,
            last: {},
          }
          kept.set(t.id, m)
          if (m.body) {
            bodies.set(m.body, m)
            sizer.current?.observe(m.body)
          }
        }
        const { last } = m
        // A proven break's move: the marker fades with the avatar (lib/targets.ts `fade`).
        const opacity = t.fade ? String(verdictFadeAt(t.fade.mode, t.fade.at, Date.now())) : ''
        if (last.opacity !== opacity) {
          last.opacity = opacity
          m.el.style.opacity = opacity
        }

        // The avatar as drawn, when it is drawn and on screen: the marker sits
        // on its middle and the name and picture hang under its lowest point
        // (lib/avatarLabel; arkinox, 2026-10-11). Otherwise the marker is the
        // raw coordinate, as for Earth or a target out of the field.
        const a = s.avatar
        const drawn = !!a && Math.abs(a.x) <= 1 && Math.abs(a.y) <= 1

        // Normalised device coords are +y up; screen pixels are +y down.
        let px = ((drawn && a ? a.x : s.x) + 1) / 2 * w
        let py = ((1 - (drawn && a ? a.y : s.y)) / 2) * h
        let angle = 0

        // On screen but behind a panel, it is out of sight as surely as off
        // the edge: pointed at from the panel's side instead.
        // Once hidden it stays so until HIDE_MARGIN clear of the panel.
        const margin = last.mode === 'off' ? HIDE_MARGIN : 0
        const shown = (s.onScreen || drawn) && !(boxes.length > 0 && hiddenByCover(px, py, cx, cy, boxes, CHEVRON, margin))
        const under = drawn && shown

        // Behind you, held a little past the camera's side, and which way
        // round, held a little past straight behind (lib/behindMarker).
        m.back = shown ? false : backMode(m.back, s.vz)
        m.side = m.back ? pickSide(m.side, s.vx) : null
        const side = m.side
        if (side) {
          // The way round to turn: the target's height against its whole
          // level distance on its side. At the camera's side this is the
          // chevron's own bearing.
          const d = backDirection(s.vx, s.vy, s.vz, side, viewLens, w, h)
          const p = edgePlace(w, h, cx, cy, cx + d.dx, cy + d.dy, EDGE_INSET, boxes, m.flip ? mirrorReach(m.reach) : m.reach, CHEVRON)
          px = p.x
          py = p.y
          angle = p.angle
        } else if (!shown) {
          // Slide along the true bearing until it meets the frame or a panel,
          // rather than clamping x and y separately. Independent clamps pull
          // anything far off-screen into a corner, so two targets in quite
          // different directions pile up in the same place and the marker
          // stops meaning "that way" (lib/markerClear).
          const p = edgePlace(w, h, cx, cy, px, py, EDGE_INSET, boxes, m.reach, CHEVRON)
          px = p.x
          py = p.y
          angle = p.angle
        }
        // Only a marker behind you is moved along the edge clear of the HUD;
        // a chevron stands exactly where its bearing puts it, as it always did.
        const edge = !!side && Number.isFinite(px) && Number.isFinite(py) && onFrame(rect, px, py)
        if (!side) m.flip = false

        const plan = list[n] ?? (list[n] = { m, s, t, px: 0, py: 0, angle: 0, shown: false, under: false, edge: false, at: 0 })
        n++
        plan.m = m
        plan.s = s
        plan.t = t
        plan.px = px
        plan.py = py
        plan.angle = angle
        plan.shown = shown
        plan.under = under
        plan.edge = edge
        plan.at = edge ? perimeterOf(rect, px, py) : 0
        if (edge) edges++
        else if (!shown) {
          // A chevron, or a marker behind you stopped beside a panel: the
          // markers behind you on the edge keep clear of it.
          // Near the screen's right side the name stands left of the chevron, on the screen: a chevron in front as one
          // behind you (owner, 2026-12-27: "a target is always visible").
          m.flip = px > flipFrom(w, m.reach)
          if (!side && Number.isFinite(px) && Number.isFinite(py)) {
            // Two chevrons in one place (you and someone near you, from a far view): the later stands clear of the
            // first, up or down the screen, its bearing kept (lib/markerClear stackClear).
            const facing = m.flip ? mirrorReach(m.reach) : m.reach
            if (fronts) plan.py = py = stackClear(px, py, facing, fronts, h)
            ;(fronts ??= []).push(markerBox(px, py, facing))
            // The HUD target's chevron is never under the HUD in a corner (the compass, the chips, the hotbar): its
            // name goes to the other side if that is clear and on the screen, else it moves along the edge to the
            // nearest place clear of them, as a marker behind you does (lib/behindMarker perimeterClear).
            if (hudChosen(s.chosen)) {
              hudFronts++
              const spot = clearOfHud(px, py, m.reach, m.flip, lg.boxes, rect, w)
              if (spot) { plan.px = px = spot.x; plan.py = py = spot.y; m.flip = spot.flip }
            }
          }
          ;(others ??= []).push(markerBox(px, py, m.flip ? mirrorReach(m.reach) : m.reach))
        }
      }

      if (edges > 0) {
        // Round the edge in order (by id where two want the same place), so
        // two markers passing each other trade places rather than one
        // leaping over the other.
        const order = edgeOrder.current
        order.length = 0
        for (let i = 0; i < n; i++) if (list[i].edge) order.push(list[i])
        order.sort((p, q) => p.at - q.at || (p.t.id < q.t.id ? -1 : p.t.id > q.t.id ? 1 : 0))
        // Clear of the HUD (the pad and the deploy bar at their unfolded
        // extent), the chevrons, and the markers behind you placed before.
        const taken = others ? lg.boxes.concat(others) : lg.boxes.slice()
        for (const plan of order) {
          const { m } = plan
          const spot = perimeterClear(rect, w, plan.px, plan.py, m.reach, taken)
          if (spot) {
            plan.px = spot.x
            plan.py = spot.y
            m.flip = spot.flip
          } else m.flip = plan.px > flipFrom(w, m.reach)
          taken.push(markerBox(plan.px, plan.py, m.flip ? mirrorReach(m.reach) : m.reach))
        }
      }

      // A target on screen keeps its name readable: left of its circle when the right would touch another marker or the
      // screen's side, and back only once the right is well clear. Every target, not only the HUD's own (a saved chunk,
      // place or well): the Earth's ran off a narrow phone's side (owner, 2027-01-02, a vehicle's HUD).
      for (let i = 0; i < n; i++) {
        const plan = list[i], { m } = plan
        if (!plan.shown || plan.under || !Number.isFinite(plan.px) || !Number.isFinite(plan.py)) { m.left = false; continue }
        const near: Box[] = []
        for (let j = 0; j < n; j++) {
          const o = list[j]
          if (j === i || !Number.isFinite(o.px) || !Number.isFinite(o.py)) continue
          near.push(markerBox(o.px, o.py, (o.shown ? o.m.left : o.m.flip) ? mirrorReach(o.m.reach) : o.m.reach))
        }
        m.left = labelLeft(m.left, plan.px, plan.py, m.reach, near, w)
      }

      // The HUD a marker behind you keeps clear of is measured only while one
      // stands on the edge, and a little after (hooks/useCover).
      const gw = guardWatch.current
      const now = performance.now()
      if ((edges > 0 || hudFronts > 0) && watching.current) {
        gw.seen = now
        if (!gw.on) { gw.on = true; setCoverWatch(true, 'guards') }
      } else if (gw.on && (!watching.current || now - gw.seen > GUARD_LINGER_MS)) {
        gw.on = false
        setCoverWatch(false, 'guards')
      }

      for (let i = 0; i < n; i++) {
        const { m, s, px, py, angle, shown, under } = list[i]
        const { el, body, arrow, ring, dist, last } = m
        const a = s.avatar
        const transform = `translate(${px}px, ${py}px)`
        if (last.transform !== transform) {
          last.transform = transform
          el.style.transform = transform
        }
        const mode = shown ? 'on' : m.side ? 'back' : 'off'
        if (last.mode !== mode) {
          last.mode = mode
          el.dataset.mode = mode
        }
        const sideText = m.side ?? ''
        if (last.side !== sideText) {
          last.side = sideText
          el.dataset.side = sideText
        }
        const flipText = (shown ? m.left : m.flip) ? 'yes' : 'no'
        if (last.flip !== flipText) {
          last.flip = flipText
          el.dataset.flip = flipText
        }
        const underText = under ? 'yes' : 'no'
        if (last.under !== underText) {
          last.under = underText
          el.dataset.under = underText
        }
        if (body) {
          const top = under && a ? `${labelDrop(a, h, RING_MIN / 2)}px` : ''
          if (last.top !== top) {
            last.top = top
            body.style.top = top
          }
        }
        if (arrow) {
          const turn = `rotate(${angle}rad)`
          if (last.arrow !== turn) {
            last.arrow = turn
            arrow.style.transform = turn
          }
        }
        if (ring) {
          // Hints at extent without standing in for it. Earth is already drawn
          // as a globe when you are near enough to see one, so a reticle scaled
          // to its true screen size was a 400px circle tracing something you can
          // see perfectly well, sweeping across the panels on its way. A marker
          // marks; the geometry is what shows size.
          const d = `${Math.max(RING_MIN, Math.min(RING_MAX, s.px * 2))}px`
          if (last.ring !== d) {
            last.ring = d
            ring.style.width = d
            ring.style.height = d
          }
        }
        if (dist) {
          // The HUD target (a saved chunk, place or well) is told in chunks as well (lib/targets.ts targetDistance).
          const text = hudChosen(s.chosen) ? targetDistance(s.distance) : formatDistance(s.distance)
          if (last.dist !== text) {
            last.dist = text
            dist.textContent = text
          }
        }
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [targets])

  return (
    <div className="targets" ref={host}>
      {targets.map((t) => (
        <TargetMarker key={t.id} target={t} />
      ))}
    </div>
  )
}

/**
 * Where the HUD target's chevron stands clear of the HUD boxes `blocks` (guards and covers), its name included: as it is
 * if clear; its name on the other side if that is clear and on the screen (width `w`); else the nearest clear place
 * along the frame `rect` when it stands on it. Null: as it is.
 */
export function clearOfHud(px: number, py: number, reach: Reach, flip: boolean, blocks: readonly Box[], rect: ReturnType<typeof edgeRect>, w: number): { x: number; y: number; flip: boolean } | null {
  if (blocks.length === 0) return null
  const hits = (f: boolean): boolean => { const b = markerBox(px, py, f ? mirrorReach(reach) : reach); return b.left < 2 || b.right > w - 2 || blocks.some((o) => boxesOverlap(b, o)) }
  if (!hits(flip)) return null
  if (!hits(!flip)) return { x: px, y: py, flip: !flip }
  if (!onFrame(rect, px, py)) return null
  return perimeterClear(rect, w, px, py, reach, blocks)
}

/**
 * One marker. Its position, distance, ring and chevron are driven imperatively
 * by the parent's animation frame, which finds it by data-target and reaches
 * the spans by class once per marker element, then keeps them: so those spans
 * are always rendered and never replaced while the marker stands.
 * The name and face are the reactive part: the profile arrives from the cache,
 * so a target that started as a wall of hex becomes a person without a reload.
 */
/** Real people have a 32-byte hex id; landmarks like Earth or the YOU marker
 * carry a plain word, which has no profile and no avatar. */
const IS_PUBKEY = /^[0-9a-f]{64}$/i

function TargetMarker({ target }: { target: CyberTarget }): JSX.Element {
  const who = target.flare?.pubkey ?? target.pubkey ?? target.id
  const person = IS_PUBKEY.test(who)
  const profile = useProfile(person ? who : null)
  const name = (person && profile?.name) || target.label
  const flare = target.flare
  return (
    <div className={`target${target.presence ? ' target--presence' : ''}${flare && !flare.onTarget ? ' target--flare' : ''}${flare?.line ? ' target--flare-far' : ''}`} data-target={target.id} style={{ color: target.color, ...(flare ? { ['--flare' as string]: flare.color } : {}) }}>
      <span className="target__ring" />
      {/* Points along +x unrotated, so a rotation by the screen bearing aims it
          at the target. The previous glyph pointed up and left, which put every
          chevron 135 degrees off. */}
      <span className="target__arrow">➤</span>
      {/* A flare out of reach of its plume: a thin line with a few sparks over its marker (lib/flare/flareView.ts). */}
      {flare?.line && <span className="target__flareline" aria-hidden><i /><i /><i /></span>}
      <span className="target__body">
        {person && <ProfilePic pubkey={who} size={18} />}
        <span className="target__text">
          <span className="target__label">{name}{flare && <FlareMark />}</span>
          <span className="target__dist" />
        </span>
      </span>
      {/* A flare's marker is a way to it: tapped, the view goes where it burns (store/flareView.ts). */}
      {flare && !flare.onTarget && <button type="button" className="target__tap" aria-label={`View ${name}'s flare`} onClick={() => { void import('../store/flareView').then((m) => m.spectateFlare({ at: target.at, plane: flare.plane, pubkey: flare.pubkey })) }} />}
    </div>
  )
}

/** The flare's mark after a lighter's name: a small flame in the flare's colour, flickering (still under reduced motion). */
function FlareMark(): JSX.Element {
  return <span className="flare-mark" aria-label="lit a flare"><Flame size={12} strokeWidth={2.25} aria-hidden /></span>
}
