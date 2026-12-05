/**
 * hintRoom.ts - where the first visit's step box ("1 of 3 Mine a block: tap or click it (Q).") stands on a short
 * screen, so it is always in clear space (owner, 2026-12-05: "we are refining a product... always be improving the
 * ui"; at 640x360 and 568x320 the box stood over the top-left stack, HYPERSPACE RETRYING, its back button and the
 * stack's fold arrow).
 *
 * On a screen under 521px tall (a phone on its side, a short window) there is no room for the box over the walk pad
 * and under the cross, where a taller screen keeps it. The one place always clear there is the top of the screen
 * between the top-left stack and the right column (the compass and the tools, PLACE, SMASH and SURVEY): over the
 * cross, under nothing. That room depends on how wide the stack is (its chips come and go) and where the right column
 * stands (each layout puts it somewhere else), so it is measured, not guessed: the stack's right edge, the nearest of
 * the right column's left edges, and the stack's top, written as --hint-l, --hint-r and --hint-t on the box's slot,
 * which styles.css reads under 521px tall. Taller screens ignore them.
 *
 * DOM only, no React and no stores, so a real-browser layout test runs this same code
 * (terrain/__tests__/tutorialBoxLayout.test.ts).
 */

/** A box on screen, CSS pixels from the viewport's top left. */
export interface Room { left: number; top: number; right: number; bottom: number }

/** The air kept between the step box and anything beside it, CSS pixels. */
export const HINT_AIR = 10

/** The top-left stack: the chips, HYPERSPACE RETRYING, the back button and the fold arrow (App.tsx .instruments). */
export const STACK_SEL = '.instruments'
/**
 * What comes and goes in the stack for a moment, under its chips (a toast: "Haven't finished the tutorial yet?"): not
 * counted, so the box does not jump sideways each time one shows. It stands under the box's room, whose top is the
 * chips' top and whose words take a line or three.
 */
export const STACK_SKIP = '.hyperbar--toast'
/** The right column at the top: the compass (and the plane chip under it), the tools, the LOOK ball, JUMP and DOWN. */
export const RIGHT_SEL = ['.compassdock', '.terrain-tools', '.walkside', '.orbsquare']

/**
 * The room for the box at the top of a short screen, in viewport pixels: from `HINT_AIR` past the stack's right edge
 * (or the screen's 16px gutter with no stack) to `HINT_AIR` short of the nearest left edge of the right column (or the
 * gutter), its top level with the stack's top (12px with none).
 */
export function hintRoom(view: { width: number }, stack: Room | null, right: ReadonlyArray<Room>): { left: number; right: number; top: number } {
  const left = Math.max(16, stack ? stack.right + HINT_AIR : 16)
  const edge = right.reduce((m, r) => Math.min(m, r.left), view.width - 16 + HINT_AIR)
  return { left, right: Math.max(left, edge - HINT_AIR), top: stack ? stack.top : 12 }
}

/** Shown and with a size: what is out of sight (hidden, or under the bag or the menu) takes no room. */
function seen(e: Element): boolean {
  const r = e.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return false
  const s = getComputedStyle(e)
  return s.visibility !== 'hidden' && s.display !== 'none'
}

/** What draws something of its own in a stack: a control or a plate (a wrapper only spans what is in it). */
const DRAWN = 'button, a, input, .chamfered, .hudplate, .hudnotice, .statchip'

/**
 * The union of the shown boxes of what `el` draws (the stack is a column that grows down and right): its leaves and
 * its controls and plates, not its wrappers, which a wide child stretches; leaving out any inside `skip`. `el`'s own
 * box when nothing in it shows.
 */
function boxOf(el: Element, skip?: string): Room | null {
  if (!seen(el)) return null
  let box: Room | null = null
  for (const c of el.querySelectorAll('*')) {
    if ((skip && c.closest(skip)) || (c.childElementCount > 0 && !c.matches(DRAWN)) || !seen(c)) continue
    const b = c.getBoundingClientRect()
    box = box ? { left: Math.min(box.left, b.left), top: Math.min(box.top, b.top), right: Math.max(box.right, b.right), bottom: Math.max(box.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom }
  }
  if (box) return box
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

/** Measures the room now and writes it on `slot` (the step box's slot, .terrain-hint). */
export function placeHint(slot: HTMLElement): void {
  const stackEl = document.querySelector(STACK_SEL)
  const stack = stackEl ? boxOf(stackEl, STACK_SKIP) : null
  const right: Room[] = []
  for (const sel of RIGHT_SEL) for (const e of document.querySelectorAll(sel)) { const b = boxOf(e); if (b) right.push(b) }
  const room = hintRoom({ width: window.innerWidth }, stack, right)
  const set = (k: string, v: number): void => { const s = `${Math.round(v)}px`; if (slot.style.getPropertyValue(k) !== s) slot.style.setProperty(k, s) }
  set('--hint-l', room.left)
  set('--hint-r', window.innerWidth - room.right)
  set('--hint-t', room.top)
}

/** How often the room is measured again regardless, ms: a column slid aside by the menu changes no size. */
const AGAIN_MS = 1000

/**
 * Keeps `slot` placed: now, when the window changes, when the stack or the right column changes size (a chip comes,
 * the row wraps), and once a second for what moves without changing size. Returns the stop.
 */
export function keepHintPlaced(slot: HTMLElement): () => void {
  // Not a page (a test's stand-in elements): nothing to measure.
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function' || typeof window === 'undefined' || !slot.style) return () => {}
  const again = (): void => placeHint(slot)
  again()
  window.addEventListener('resize', again)
  let ro: ResizeObserver | null = null
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(again)
    for (const sel of [STACK_SEL, ...RIGHT_SEL]) for (const e of document.querySelectorAll(sel)) ro.observe(e)
  }
  const timer = window.setInterval(again, AGAIN_MS)
  return () => { window.removeEventListener('resize', again); ro?.disconnect(); window.clearInterval(timer) }
}
