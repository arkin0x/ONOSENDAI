/**
 * hintRoom.ts - where the first visit's step box ("1 of 3 Mine a block: tap or click it (Q).") stands on a short
 * screen, so it is always in clear space (owner, 2026-12-05: "we are refining a product... always be improving the
 * ui"; at 640x360 and 568x320 the box stood over the top-left stack, HYPERSPACE RETRYING, its back button and the
 * stack's fold arrow).
 *
 * On a screen under 521px tall (a phone on its side, a short window) there is no room for the box over the walk pad
 * and under the cross, where a taller screen keeps it. Two places are clear there, tried in turn:
 *
 *  1. 'top': the top of the screen between the top-left stack and the right column (the compass and the tools), over
 *     the cross. The stack's chips come and go (who is here shows "…" while it looks, then goes; NEARBY comes when
 *     someone is), so the room is reserved for the widest the status row gets, CHAIN with NEARBY and who is here
 *     beside it, whatever shows now, and it never narrows while the window keeps its width: the box never moves while
 *     a step shows (review of #1140). It is used when it is at least MIN_TOP wide and the box in it ends RETICLE_AIR
 *     or more over the cross.
 *  2. 'row': else the bottom row's two columns held empty for HOP HERE (MAIN's row: MENU, CHAT, the star, those two,
 *     STOP while a walk is proved, BAG, VIEW; terrain/TerrainDock.tsx DockBack), the step in its short words, a few
 *     pixels clear of the cells either side and under the hotbar. STOP's column is never used: STOP comes and goes.
 *  3. 'none': with neither (a screen smaller than any phone), the box is kept out of sight rather than laid over
 *     anything.
 *
 * Written on the box's slot (.terrain-hint) as data-room and --hint-l, --hint-r, --hint-t, --hint-h, which
 * styles.css reads under 521px tall. Taller screens ignore them.
 *
 * DOM only, no imports, no React and no stores, so a real-browser layout test runs this same code
 * (terrain/__tests__/tutorialBoxLayout.test.tsx).
 */

/** A box on screen, CSS pixels from the viewport's top left. */
export interface Room { left: number; top: number; right: number; bottom: number }

/** Where the box stands on a short screen (see the file's head). */
export type RoomKind = 'top' | 'row' | 'none'

/** The air kept between the step box and anything beside it, CSS pixels. */
export const HINT_AIR = 10
/** The least the box keeps between itself and the cross, CSS pixels: no words near the reticle (owner rule). */
export const RETICLE_AIR = 40
/** The narrowest the top room may be for the step's words, CSS pixels: narrower, the box goes to the row. */
export const MIN_TOP = 140
/** The narrowest the row's free columns may be for the short words, CSS pixels. */
export const MIN_ROW = 70
/** The air kept inside the row's free columns, from the cells either side, CSS pixels (the grid's own gap is 2px). */
export const ROW_AIR = 3
/** What the reserve counts for a count chip (NEARBY, who is here) at its widest: an icon, two figures and a +. */
export const CHIP_RESERVE = 66
/** What the reserve counts for the chain chip when it is not drawn yet. */
export const CHAIN_RESERVE = 150

/** The top-left stack: the chips, HYPERSPACE RETRYING, the back button and the fold arrow (App.tsx .instruments). */
export const STACK_SEL = '.instruments'
/** The status row in it: CHAIN, then NEARBY and who is here (hud/InstrumentStack.tsx). */
export const ROW_SEL = '.statusrow'
/** The chain chip (hud/ChainExplorer.tsx) and the count chips (NEARBY, who is here). */
export const CHAIN_SEL = '.explorer__toggle--compact'
export const COUNT_SEL = '.statchip'
/**
 * What comes and goes in the stack for a moment, under its chips (a toast: "Haven't finished the tutorial yet?"; the
 * OPEN chip a tap on a shard shows, hud/ShardOfferChip.tsx): not counted. It stands under the top room, whose top is
 * the chips' top, so the step box never moves for it.
 */
export const STACK_SKIP = '.hyperbar--toast, .shardoffer-line'
/** The right column at the top: the compass (the plane letter on it), RECENTER, the tools, the LOOK ball, JUMP and DOWN. */
export const RIGHT_SEL = ['.compassdock', '.terrain-tools', '.walkside', '.orbsquare']
/** MAIN's bottom row (terrain/TerrainDock.tsx), and its two columns held empty for HOP HERE. */
export const DOCK_SEL = '.terrainview .terraindock'
export const FREE_SEL = '.terraindock__cell--back'
/** The cross. */
export const CROSS_SEL = '.terrain-crosshair'
/** A panel a top chip opens (styles.css .hudpanel): laid over what is under the stack while it is open. */
export const PANEL_SEL = '.hudpanel'

/**
 * How far right the stack may reach: the widest of what it draws now (`drawn`, the status row left out) and the
 * widest the status row gets (CHAIN, then two count chips, `gap` apart, from the row's left; no wider than the row's
 * `rowMax`, past which it wraps), never less than `before` (the reserve already made at this width).
 */
export function stackReserve(rowLeft: number | null, chainW: number, gap: number, drawn: number, before = 0, rowMax = Infinity): number {
  const row = rowLeft === null ? 0 : rowLeft + Math.min(rowMax, Math.max(chainW, CHAIN_RESERVE) + 2 * (gap + CHIP_RESERVE))
  return Math.max(row, drawn, before)
}

/** The top room: from HINT_AIR past the reserve to HINT_AIR short of the nearest of the right column. */
export function topRoom(view: { width: number }, reserve: number, top: number, right: ReadonlyArray<Room>): { left: number; right: number; top: number } {
  const left = Math.max(16, reserve + HINT_AIR)
  const edge = right.reduce((m, r) => Math.min(m, r.left), view.width - 16 + HINT_AIR)
  return { left, right: Math.max(left, edge - HINT_AIR), top }
}

/** The room in the row's free columns: their box, ROW_AIR in from each side. */
export function rowRoom(free: Room): Room {
  return { left: free.left + ROW_AIR, right: free.right - ROW_AIR, top: free.top, bottom: free.bottom }
}

/** Shown and with a size: what is out of sight (hidden, or under the bag or the menu) takes no room. */
function seen(e: Element): boolean {
  const r = e.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return false
  const s = getComputedStyle(e)
  return s.visibility !== 'hidden' && s.display !== 'none'
}

const rect = (e: Element): Room => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }

/** What draws something of its own in a stack: a control or a plate (a wrapper only spans what is in it). */
const DRAWN = 'button, a, input, .chamfered, .hudplate, .hudnotice, .statchip'

/**
 * The union of the shown boxes of what `el` draws: its leaves and its controls and plates, not its wrappers, which a
 * wide child stretches; leaving out any inside `skip`. `el`'s own box when nothing in it shows.
 *
 * `inner`: `el` itself may be out of sight with something in it shown (the top-left stack while one chip's panel is
 * open: the stack is hidden, the open chip and its panel shown over it, styles.css .instruments:has(...)); what shows
 * in it counts, and nothing when nothing does.
 */
function boxOf(el: Element, skip?: string, inner = false): Room | null {
  if (inner) { const r = el.getBoundingClientRect(); if (getComputedStyle(el).display === 'none' || (r.width <= 0 && r.height <= 0 && el.childElementCount === 0)) return null }
  else if (!seen(el)) return null
  let box: Room | null = null
  for (const c of el.querySelectorAll('*')) {
    // An open chip's panel always counts, wherever it hangs from (who is here hangs from its chip in the row).
    if ((skip && c.closest(skip) && !c.closest(PANEL_SEL)) || (c.childElementCount > 0 && !c.matches(DRAWN)) || !seen(c)) continue
    const b = rect(c)
    box = box ? { left: Math.min(box.left, b.left), top: Math.min(box.top, b.top), right: Math.max(box.right, b.right), bottom: Math.max(box.bottom, b.bottom) } : b
  }
  return box ?? (inner ? null : rect(el))
}

/**
 * What each slot has settled on at a window width: the reserve, and whether the box has gone down to the row. Neither
 * goes back while the width stands (the reserve only grows, the top room only narrows), so the box never moves back
 * and forth while a step shows; a new width starts both again.
 */
const settled = new WeakMap<HTMLElement, { width: number; reserve: number; row: boolean }>()

/** Measures the room now and writes it on `slot` (the step box's slot, .terrain-hint). Returns where it stands. */
export function placeHint(slot: HTMLElement): RoomKind {
  const width = window.innerWidth
  const stackEl = document.querySelector(STACK_SEL)
  const rowEl = stackEl?.querySelector(ROW_SEL) ?? null
  const chain = rowEl?.querySelector(CHAIN_SEL)
  const rowStyle = rowEl ? getComputedStyle(rowEl) : null
  const gap = rowStyle ? parseFloat(rowStyle.columnGap) || 6 : 6
  const rowMax = rowStyle ? parseFloat(rowStyle.maxWidth) || Infinity : Infinity
  // What the stack shows, a chip's open panel too (the HYPERSPACE chip's overlay lies over the top room on a phone on
  // its side, from the stack's top): the box steps right of it (review of #1152).
  const drawn = stackEl ? boxOf(stackEl, `${STACK_SKIP}, ${ROW_SEL}`, true) : null
  const row = rowEl && seen(rowEl) ? rect(rowEl) : null
  const kept = settled.get(slot)
  const was = kept && kept.width === width ? kept : null
  const reserve = stackReserve(row ? row.left : null, chain && seen(chain) ? chain.getBoundingClientRect().width : 0, gap, drawn ? drawn.right : 0, was ? was.reserve : 0, rowMax)
  settled.set(slot, { width, reserve, row: was ? was.row : false })
  const top = row ? row.top : drawn ? drawn.top : 12
  const right: Room[] = []
  for (const sel of RIGHT_SEL) for (const e of document.querySelectorAll(sel)) { const b = boxOf(e); if (b) right.push(b) }
  const set = (k: string, v: number): void => { const s = `${Math.round(v)}px`; if (slot.style.getPropertyValue(k) !== s) slot.style.setProperty(k, s) }
  const room = (kind: RoomKind): void => { if (slot.dataset.room !== kind) slot.dataset.room = kind }

  const t = topRoom({ width }, reserve, top, right)
  if (!was?.row && t.right - t.left >= MIN_TOP) {
    set('--hint-l', t.left)
    set('--hint-r', width - t.right)
    set('--hint-t', t.top)
    room('top')
    // Laid out there: kept only if its words end well over the cross.
    const box = slot.querySelector('.terrain-hint__box')
    const cross = document.querySelector(CROSS_SEL)
    if (!box || !cross || box.getBoundingClientRect().bottom <= cross.getBoundingClientRect().top - RETICLE_AIR) return 'top'
  }
  const free = document.querySelector(`${DOCK_SEL} ${FREE_SEL}`)
  const g = free && seen(free) ? rowRoom(rect(free)) : null
  if (g && g.right - g.left >= MIN_ROW) {
    set('--hint-l', g.left)
    set('--hint-r', width - g.right)
    set('--hint-t', g.top)
    set('--hint-h', g.bottom - g.top)
    room('row')
    settled.set(slot, { width, reserve, row: true })
    return 'row'
  }
  room('none')
  return 'none'
}

/** How often the room is measured again regardless, ms, on a short screen while a step shows and the page is seen. */
const AGAIN_MS = 1000

/**
 * Keeps `slot` placed: now, when the window changes, when the stack, the right column, the row or the slot itself
 * changes size (a chip comes, a step shows), and once a second for what moves without changing size, only on a short
 * screen while a step shows and the page can be seen. `moved` is told when the box has been put somewhere new. Returns
 * the stop.
 */
export function keepHintPlaced(slot: HTMLElement, moved?: () => void): () => void {
  // Not a page (a test's stand-in elements): nothing to measure.
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function' || typeof window === 'undefined' || !slot.style) return () => {}
  const short = typeof window.matchMedia === 'function' ? window.matchMedia('(max-height: 520px)') : null
  const again = (): void => {
    if ((short && !short.matches) || !slot.querySelector('.terrain-hint__box')) return
    const before = `${slot.dataset.room}|${slot.style.cssText}`
    placeHint(slot)
    if (moved && `${slot.dataset.room}|${slot.style.cssText}` !== before) moved()
  }
  again()
  window.addEventListener('resize', again)
  let ro: ResizeObserver | null = null
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(again)
    ro.observe(slot)
    for (const sel of [STACK_SEL, ...RIGHT_SEL, DOCK_SEL]) for (const e of document.querySelectorAll(sel)) ro.observe(e)
  }
  // A chip's panel opening lies over the stack without changing its size: heard as it comes, not a second later, and
  // followed as it widens (it eases wider as the compass eases small, styles.css .hudpanel).
  let mo: MutationObserver | null = null
  const stackNow = document.querySelector(STACK_SEL)
  if (stackNow && typeof MutationObserver !== 'undefined') {
    mo = new MutationObserver(() => {
      if (ro) for (const p of stackNow.querySelectorAll(PANEL_SEL)) ro.observe(p)
      again()
    })
    mo.observe(stackNow, { childList: true, subtree: true })
  }
  const timer = window.setInterval(() => { if (document.visibilityState !== 'hidden') again() }, AGAIN_MS)
  return () => { window.removeEventListener('resize', again); ro?.disconnect(); mo?.disconnect(); window.clearInterval(timer) }
}
