/**
 * SlotName.tsx - the name of what is in the hotbar slot just tapped (owner, 2026-12-21: "tapping on a hotbar slot
 * should briefly show a popup right above the hotbar with the name of the thing you tapped on (full shard name)").
 *
 * A tap, a click or a number key on a slot holding something (terrain/Hotbar.tsx tapSlot): the whole name, wrapped when
 * it is long and never cut, fades in, holds SLOT_NAME_HOLD_MS and fades out. A new tap replaces it, the time starting
 * again; an empty slot shows nothing and puts it away, and so does the slot's long-press menu, which stands in its place.
 *
 * It floats over the scene in the app's own layer, takes no tap, and stands where the one line does, by the line's own
 * reckoning (terrain/HudLine.tsx readLine, planLine): just over the hotbar, beside or over whatever controls stand
 * there, never on one, and clear of the line itself. The walk stick's resting mark is drawn over the name, which could
 * not be read through it: a name that would touch it stands clear of it too, over the controls. With no clear place, it is not drawn. With the bag open the controls are away and it stands over the bag's foot.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { useTerrain } from '../store/useTerrain'
import { useShards } from '../store/useShards'
import { heldAt } from '../lib/terrain/hotbarSlots'
import { QUARRY_PLUS_ID, isAurora, isMarker, isCompiler, isHammer, isPod, isQuarry, type Inventory } from '../lib/terrain/terrainDb'
import { QUARRY_NAME, QUARRY_PLUS_NAME } from '../lib/blueprint/gameCard'
import { flareBlockOfSlot, isFlareSlot } from '../lib/flare/flareItem'
import { VOIDSIREN_NAME, isVoidsiren } from '../lib/voidsiren/item'
import { blockName } from '../lib/terrain/blocks'
import { shipByItem } from '../lib/ships/shipDef'
import { resolveHeld } from '../store/hotbarPlace'
import { HUD_LINE_DECK, HUD_LINE_GAP, HUD_LINE_MAX, HUD_LINE_UNDER, LINE_HOLD, planLine, readLine, type LineBox, type LineSpot } from './HudLine'

export const SLOT_NAME_IN_MS = 140
export const SLOT_NAME_HOLD_MS = 1500
export const SLOT_NAME_OUT_MS = 260
export const SLOT_NAME_MS = SLOT_NAME_IN_MS + SLOT_NAME_HOLD_MS + SLOT_NAME_OUT_MS

/** What it stands clear of: all the line does, and the line; the stick's resting mark is minded apart (planOffStick). */
export const SLOT_NAME_UNDER = `${HUD_LINE_UNDER.split(', ').filter((s) => s !== '.walkstick-home').join(', ')}, .hudline__text:not(.hudline__probe)`

/** The full name of what slot `i` holds, or null when it holds nothing. */
export function slotName(inv: Inventory, i: number): string | null {
  const id = inv.hotbar[i]
  if (isCompiler(id)) return 'The Compiler'
  if (isHammer(id)) return 'The Hammer'
  if (isQuarry(id)) return id === QUARRY_PLUS_ID ? QUARRY_PLUS_NAME : QUARRY_NAME
  if (isPod(id)) return 'The Swarm Pod'
  if (isAurora(id)) return 'The Aurora'
  if (isMarker(id)) return 'The Region Marker'
  if (isVoidsiren(id)) return VOIDSIREN_NAME
  // A ship by its own name alone (owner, 2026-12-22: "it should say Sailfin or Skiff").
  const ship = shipByItem(id)
  if (ship) return ship.name.replace(/^The /, '')
  if (isFlareSlot(id)) return `${blockName(flareBlockOfSlot(id))} Beacon Flare`
  if (id) return blockName(id)
  const e = heldAt(inv, i)
  return e ? resolveHeld(e).name : null
}

/** The name up now, `n` counting the taps so the same name twice is shown afresh. */
export const useSlotName = create<{ name: string | null; n: number }>(() => ({ name: null, n: 0 }))

let timer: ReturnType<typeof setTimeout> | undefined

export function hideSlotName(): void {
  clearTimeout(timer)
  if (useSlotName.getState().name !== null) useSlotName.setState({ name: null })
}

/** Slot `i` was tapped: its thing's name for a moment, in place of the one up; nothing for an empty slot. */
export function showSlotName(i: number): void {
  const name = slotName(useTerrain.getState().inventory, i)
  if (name === null) { hideSlotName(); return }
  clearTimeout(timer)
  useSlotName.setState((s) => ({ name, n: s.n + 1 }))
  timer = setTimeout(hideSlotName, SLOT_NAME_MS)
}

/**
 * planLine for the name: nothing gives way to it, and with no clear place there is none. On one line when there is room
 * for that just over the hotbar, a little to the side if need be; else wrapped, as the one line is.
 */
export const planName: typeof planLine = (view, hotbar, under, deck, inDeck, soft, text, opts) => {
  const all = [...under, ...soft]
  const tall = (w: number, small?: boolean): number => text.heightAt?.(w, small) ?? text.oneLine
  const whole = Math.ceil(text.nat)
  let s: ReturnType<typeof planLine> = null
  if (hotbar && whole <= Math.min(HUD_LINE_MAX, view.vw - 16)) {
    // Any narrower box is taller than the screen: never picked.
    s = planLine(view, hotbar, all, deck, inDeck, [], { ...text, heightAt: (w, small) => (w < whole ? view.vh : tall(w, small)) }, opts)
    if (s === null || s === LINE_HOLD || s.small || s.width < whole || Math.abs(s.top + tall(s.width) + HUD_LINE_GAP - hotbar.top) > 1) s = null
  }
  s ??= planLine(view, hotbar, all, deck, inDeck, [], text, opts)
  if (s === null || s === LINE_HOLD) return null
  const { left, top, width } = s
  const foot = top + tall(width, s.small)
  const on = all.some((o) => Math.min(left + width, o.right) - Math.max(left, o.left) > 0.5 && Math.min(foot, o.bottom) - Math.max(top, o.top) > 0.5)
  return on ? null : s
}

/**
 * planName, off the stick's resting mark (`marks`): just over the bar when the name does not touch the mark there (a
 * short one goes under it, nearer than the line's gap), else where it is clear of the mark as of a control.
 */
export const planOffStick = (marks: readonly LineBox[]): typeof planLine => (view, hotbar, under, deck, inDeck, soft, text, opts) => {
  const s = planName(view, hotbar, under, deck, inDeck, soft, text, opts)
  if (s === null || s === LINE_HOLD) return s
  const foot = s.top + (text.heightAt?.(s.width, s.small) ?? text.oneLine)
  const on = marks.some((o) => Math.min(s.left + s.width, o.right) - Math.max(s.left, o.left) > 0.5 && Math.min(foot, o.bottom) - Math.max(s.top, o.top) > 0.5)
  return on ? planName(view, hotbar, [...under, ...marks], deck, inDeck, soft, text, opts) ?? s : s
}

/** The stick's resting mark on screen now: its ring, not the box it is centred in. */
const stickMarks = (): LineBox[] => [...document.querySelectorAll('.walkstick-home')].filter((e) => getComputedStyle(e).visibility !== 'hidden').map((e) => (e.querySelector('.walkstick__ring') ?? e).getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)

/** With the bag open: over the hotbar's middle, whatever of the bag is under it. */
const planOverBag: typeof planLine = (view, hotbar, _under, _deck, _inDeck, _soft, text, opts) => planLine(view, hotbar, [], null, [], [], text, opts)

export function SlotName(): JSX.Element | null {
  const { name, n } = useSlotName()
  const message = useTerrain((s) => s.message)
  const bag = useTerrain((s) => s.sheet)
  const deckUp = useShards((s) => s.pending !== null)
  const ref = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [spot, setSpot] = useState<LineSpot | null>(null)
  const [host, setHost] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return
    setHost(document.querySelector('.app') ?? document.body ?? null)
  }, [])
  // It goes with its bar.
  useEffect(() => hideSlotName, [])
  // Placed before it is painted; again when what is round it changes while it shows.
  useLayoutEffect(() => {
    if (name === null || !probe.current || typeof window === 'undefined' || typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return
    const place = (): void => {
      const at = readLine(document, window, ref.current, probe.current, bag ? planOverBag : planOffStick(stickMarks()), { under: SLOT_NAME_UNDER, deck: HUD_LINE_DECK })
      setSpot(at === LINE_HOLD ? null : at)
    }
    place()
    // Once more a frame later: PLACE HERE, a held thing and the line come and go with the slot chosen.
    const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(place) : 0
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('resize', place)
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [name, n, message, bag, deckUp, host])
  if (name === null) return null
  const drawn = (
    <div
      ref={ref}
      className={`slotname${spot?.small ? ' hudline--small' : ''}`}
      // The slot pressed says its own name to a screen reader.
      aria-hidden
      style={spot ? { left: spot.left, top: spot.top, width: spot.width } : { visibility: 'hidden' }}
    >
      <span key={n} className="hudline__text slotname__text chamfered" style={{ animationDuration: `${SLOT_NAME_MS}ms` }}>{name}</span>
      {/* The name on one line, unseen, for its size (HudLine.tsx planLine). */}
      <span ref={probe} className="hudline__text hudline__probe">{name}</span>
    </div>
  )
  return host ? createPortal(drawn, host) as unknown as JSX.Element : drawn
}
