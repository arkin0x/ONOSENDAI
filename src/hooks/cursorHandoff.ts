/**
 * cursorHandoff.ts - the quick handoff between the free mouse's yellow triangle and the captured mouse's inverted
 * reticle (owner, 2026-12-11: "if there is any kind of nice quick transition we could do between locking the cursor and
 * unlocking it, that would be some nice polish"; "like making the yellow fade in, or fade out"; "i liked your ideas
 * too. lets try them").
 *
 * Captured (the lock taken), the yellow triangle is let go where the pointer stood and the reticle settles in at the
 * centre; freed (the lock gone), the reticle lets go and the yellow triangle comes back under the pointer. Three parts,
 * each switched by one flag of HANDOFF, so the owner can see them in any combination:
 *
 * | Flag | On capture | On free |
 * |---|---|---|
 * | `fade` | the yellow triangle fades out where the pointer stood | it fades in under the pointer |
 * | `scale` | the reticle settles in from 1.35 to its size as it fades in | it grows to 1.35 as it fades out |
 * | `glide` | the yellow triangle glides from the pointer to the centre, the reticle settling where it lands | it glides from the centre out to the pointer |
 *
 * The reticle always fades (styles.css .terrain-crosshair, :root[data-reticle-motion]). The real cursor cannot be
 * animated: the browser hides it at once on capture, and on free it is set to none for the handoff (:root[data-cursor-
 * handoff]) while a drawn copy of it (.cursor-ghost, the same art, size and hotspot as .vcursor) fades in and follows
 * the pointer, then the real cursor is handed back in the same frame as the copy goes, so the two never show together.
 *
 * Only in MAIN, where the reticle is (hooks/useMouseLock.ts watchMouseFree): WALK has no reticle, and its capture and
 * free stay instant.
 *
 * To check on a real Mac (review of #1239): a browser may apply the cursor's change to none only at the pointer's next
 * move, not at the style change. Then, as the mouse is freed with the pointer still, the real cursor shows at once over
 * its fading copy; without the glide the two are the same picture on the same spot, so nothing doubles, but with the
 * glide the copy travels in from the centre for 170 ms beside the real one. No cheap, known way forces the update
 * without a move; if it shows, turn the glide off (HANDOFF.glide).
 *
 * Never on touch, nor after a finger on a touch-screen laptop, nor with reduced motion: the switch is instant there. The
 * capture itself is never held up. A handoff that goes wrong never leaves the real cursor hidden: a hard timeout ends
 * it, and so do the window losing focus and the page being hidden. A capture with a card up (the drawn triangle,
 * hooks/virtualCursor.ts, takes the pointer's place at once) draws no copy, so there is never a second yellow triangle.
 */

import { CURSOR_HOTSPOT, RETICLE_CENTRE } from './virtualCursor'

/** The three parts of the handoff, each on or off by itself (see the table above), and how long it takes. */
export const HANDOFF = {
  /** The yellow triangle fades out on capture, in on free. */
  fade: true,
  /** The reticle scales as it fades: 1.35 to 1 settling in, 1 to 1.35 letting go. */
  scale: true,
  /** The yellow triangle glides between the pointer and the centre. */
  glide: true,
  /** How long the yellow triangle's part takes, in ms. */
  ms: 170,
}
/** How much bigger the reticle starts settling in, and ends letting go. */
export const RETICLE_POP = 1.35
/** With the glide, the reticle settles in as the triangle arrives: this far into the glide it starts, for this share of the glide's length (60 and 130 ms of 170: done by 190 ms). */
export const SETTLE_DELAY_SHARE = 0.35
export const SETTLE_SHARE = 0.765
/** The attribute on the page's root while the real cursor is set to none for a free's handoff (styles.css). */
export const HANDOFF_ATTR = 'data-cursor-handoff'
/** The attribute on the page's root while the reticle moves: settle or release, with -scale when it scales (styles.css). */
export const MOTION_ATTR = 'data-reticle-motion'
/** Past the handoff's own length, when everything is put back whatever happened (a frame that never came). */
const HARD_STOP_MS = 120

type Point = { x: number; y: number }
type Kind = 'lock' | 'unlock'

/** Where the free mouse's pointer last stood, in client pixels; NaN before the mouse is first heard. */
let last: Point = { x: NaN, y: NaN }
let ghost: HTMLElement | null = null
let raf = 0
let ghostRun: { kind: Kind; from: Point; start: number } | null = null
let hardStop: ReturnType<typeof setTimeout> | null = null
let reticleStop: ReturnType<typeof setTimeout> | null = null
let installed: (() => void) | null = null

/** Whether the player asked for less motion: the switch is instant then. */
export function reducedMotion(): boolean {
  try { return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true } catch { return false }
}

/** Where the free mouse's pointer last stood, in client pixels. */
export function lastPointerAt(): Point {
  return { ...last }
}

/**
 * Where the drawn triangle's point stands when it covers the reticle exactly: the reticle's centre is on the screen's
 * middle (styles.css .terrain-crosshair, RETICLE_CENTRE), and the drawn triangle is placed by its tip (CURSOR_HOTSPOT),
 * so the glide lands on the reticle and leaves from it.
 */
export function reticleTip(): Point {
  const w = typeof window !== 'undefined' ? window : null
  return { x: (w?.innerWidth ?? 0) / 2 + CURSOR_HOTSPOT.x - RETICLE_CENTRE.x, y: (w?.innerHeight ?? 0) / 2 + CURSOR_HOTSPOT.y - RETICLE_CENTRE.y }
}

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/**
 * The drawn triangle at `t` (0 to 1) of a handoff: where its point stands and how opaque it is. On capture it leaves
 * `from` (the pointer) for `to` (the centre) when it glides, and fades out; on free it leaves `from` (the centre) for
 * `to` (the pointer, which it follows) when it glides, and fades in. Without the fade it stays opaque until it goes.
 */
export function ghostFrame(kind: Kind, t: number, from: Point, to: Point, flags: Pick<typeof HANDOFF, 'fade' | 'glide'> = HANDOFF): { x: number; y: number; opacity: number } {
  const k = Math.min(1, Math.max(0, t))
  const e = easeOut(k)
  if (kind === 'lock') {
    const at = flags.glide ? { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e) } : from
    // Gliding, it stays clear while it travels and goes as it arrives, where the reticle settles in.
    const opacity = flags.fade ? (flags.glide ? 1 - k * k : 1 - k) : 1
    return { ...at, opacity }
  }
  const at = flags.glide ? { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e) } : to
  const opacity = flags.fade ? (flags.glide ? e : k) : 1
  return { ...at, opacity }
}

/** How the reticle moves for a handoff, and when: its attribute's value, its delay and its length in ms. */
export function reticleMotion(kind: Kind, flags: Pick<typeof HANDOFF, 'scale' | 'glide' | 'ms'> = HANDOFF, gliding = flags.glide): { value: string; delay: number; ms: number } {
  const base = kind === 'lock' ? 'settle' : 'release'
  const value = flags.scale ? `${base}-scale` : base
  // Settling in after a glide: as the triangle arrives. Letting go, at once, as the triangle leaves the centre.
  if (kind === 'lock' && gliding) return { value, delay: Math.round(flags.ms * SETTLE_DELAY_SHARE), ms: Math.round(flags.ms * SETTLE_SHARE) }
  return { value, delay: 0, ms: flags.ms }
}

function root(): HTMLElement | null {
  const r = typeof document !== 'undefined' ? document.documentElement : null
  return r && typeof r.setAttribute === 'function' ? r : null
}

/** The one element that draws the handoff's triangle, made on first use. */
function ghostNode(): HTMLElement | null {
  if (ghost?.isConnected) return ghost
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return null
  ghost = document.createElement('div')
  ghost.className = 'cursor-ghost'
  ghost.setAttribute('aria-hidden', 'true')
  document.body.appendChild(ghost)
  return ghost
}

function drawGhost(p: { x: number; y: number; opacity: number } | null): void {
  const el = p ? ghostNode() : ghost
  if (!el) return
  if (!p) { el.style.display = 'none'; return }
  el.style.display = 'block'
  el.style.opacity = String(p.opacity)
  el.style.transform = `translate3d(${p.x - CURSOR_HOTSPOT.x}px, ${p.y - CURSOR_HOTSPOT.y}px, 0)`
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())
const nextFrame = (f: (t: number) => void): number => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : (setTimeout(() => f(now()), 16) as unknown as number))
const cancelFrame = (id: number): void => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id) }

/** One frame of the drawn triangle: on to the next, or done, when the real cursor is handed back in the same frame. */
function tick(): void {
  raf = 0
  const run = ghostRun
  if (!run) return
  const t = (now() - run.start) / Math.max(1, HANDOFF.ms)
  if (t >= 1) { endGhost(); return }
  drawGhost(ghostFrame(run.kind, t, run.from, run.kind === 'lock' ? reticleTip() : last))
  raf = nextFrame(tick)
}

/** The drawn triangle gone and the real cursor back: one style change, so neither shows twice nor goes missing. */
function endGhost(): void {
  if (raf) cancelFrame(raf)
  raf = 0
  ghostRun = null
  drawGhost(null)
  root()?.removeAttribute(HANDOFF_ATTR)
}

function endReticle(): void {
  if (reticleStop !== null) clearTimeout(reticleStop)
  reticleStop = null
  root()?.removeAttribute(MOTION_ATTR)
}

/** Everything put back at once: the real cursor, the reticle, the drawn triangle gone. */
export function endHandoff(): void {
  if (hardStop !== null) clearTimeout(hardStop)
  hardStop = null
  endGhost()
  endReticle()
}

/** Whether a handoff plays: a mouse or a trackpad used last, and motion wanted. */
function plays(mouse: boolean): boolean {
  return mouse && !reducedMotion()
}

function startReticle(kind: Kind, gliding: boolean): number {
  const r = root()
  const m = reticleMotion(kind, HANDOFF, gliding)
  if (r) {
    r.style?.setProperty?.('--reticle-ms', `${m.ms}ms`)
    r.style?.setProperty?.('--reticle-delay', `${m.delay}ms`)
    r.setAttribute(MOTION_ATTR, m.value)
  }
  reticleStop = setTimeout(endReticle, m.delay + m.ms)
  return m.delay + m.ms
}

function startGhost(kind: Kind, from: Point): void {
  ghostRun = { kind, from, start: now() }
  drawGhost(ghostFrame(kind, 0, from, kind === 'lock' ? reticleTip() : last))
  raf = nextFrame(tick)
}

/**
 * The mouse just captured. `mouse` is whether the handoff plays at all: a mouse or a trackpad used last (never on touch)
 * in MAIN, where the reticle is (never in WALK, which has none: hooks/useMouseLock.ts); `drawn` whether the drawn
 * triangle stands in for the pointer at once (a card up), when no copy is drawn; `reticle` whether the reticle shows
 * (not under the bag), when it settles in.
 */
export function handLock(mouse: boolean, drawn: boolean, reticle = true): void {
  endHandoff()
  if (!plays(mouse)) return
  const known = Number.isFinite(last.x) && Number.isFinite(last.y)
  const copy = !drawn && known && (HANDOFF.fade || HANDOFF.glide)
  const total = Math.max(reticle ? startReticle('lock', copy && HANDOFF.glide) : 0, copy ? HANDOFF.ms : 0)
  if (copy) startGhost('lock', { ...last })
  hardStop = setTimeout(endHandoff, total + HARD_STOP_MS)
}

/**
 * The mouse just freed. `mouse` as for handLock; `reticle` whether the reticle was showing (not with the drawn triangle
 * over a card, nor under the bag, when it was hidden and stays so: nothing of it lets go); `from`, where the drawn
 * triangle over a card pointed (hooks/virtualCursor.ts virtualCursorAt), when it was shown: the copy glides from there,
 * where the yellow triangle just was, not from the hidden reticle.
 */
export function handUnlock(mouse: boolean, reticle = true, from?: Point): void {
  endHandoff()
  if (!plays(mouse)) return
  const known = Number.isFinite(last.x) && Number.isFinite(last.y)
  const copy = known && (HANDOFF.fade || HANDOFF.glide)
  const total = Math.max(reticle ? startReticle('unlock', false) : 0, copy ? HANDOFF.ms : 0)
  if (copy) {
    root()?.setAttribute(HANDOFF_ATTR, '')
    startGhost('unlock', from && Number.isFinite(from.x) && Number.isFinite(from.y) ? { ...from } : reticleTip())
  }
  hardStop = setTimeout(endHandoff, total + HARD_STOP_MS)
}

/** A real pointer's event: where the free mouse stands (a captured mouse's events stay where the capture began). */
export function notePointer(e: { pointerType?: string; clientX?: number; clientY?: number }, locked: boolean): void {
  if (locked || (e.pointerType && e.pointerType !== 'mouse')) return
  if (typeof e.clientX === 'number' && typeof e.clientY === 'number') last = { x: e.clientX, y: e.clientY }
}

/**
 * Hear the free mouse's pointer, and end any handoff when the window loses focus or the page is hidden. Once for the
 * page; `locked` says whether the mouse is captured now. Returns what stops it.
 */
export function installHandoff(locked: () => boolean): () => void {
  if (installed) return installed
  const w = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null
  const d = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null
  const hear = (ev: Event): void => notePointer(ev as PointerEvent, locked())
  const opts = { capture: true, passive: true }
  w?.addEventListener('pointermove', hear, opts)
  w?.addEventListener('pointerdown', hear, opts)
  w?.addEventListener('blur', endHandoff)
  d?.addEventListener('visibilitychange', endHandoff)
  const off = (): void => {
    w?.removeEventListener('pointermove', hear, opts)
    w?.removeEventListener('pointerdown', hear, opts)
    w?.removeEventListener('blur', endHandoff)
    d?.removeEventListener('visibilitychange', endHandoff)
    endHandoff()
    if (installed === off) installed = null
  }
  installed = off
  return off
}

/** Tests only: forget the pointer and stop everything. */
export function resetHandoffForTests(): void {
  installed?.()
  installed = null
  endHandoff()
  last = { x: NaN, y: NaN }
  ghost = null
}
