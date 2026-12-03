/**
 * TerrainDock.tsx - MAIN's bottom row and a desktop's key line (owner,
 * 2026-12-03: the decluttered layout, "build it as mocked").
 *
 * The row sits under the hotbar on the hotbar's own slot rhythm (owner: "their
 * spacing must match the hotbar's item row above them (same gaps and slot
 * rhythm)"), nine columns of a slot's width:
 *
 * | Column | What | Where it comes from |
 * |---|---|---|
 * | 1 | MENU | App's own menu button, moved here in TERRAIN by styles.css; this row draws its plate |
 * | 2 | CHAT | ChatDock's folded chip, moved here likewise; this row draws its plate |
 * | 3 | the star: SAVED (T), gold while where you are is saved | terrain/savedChunksUi.ts (T, G + Space) |
 * | 4 and 5 | empty, kept so nothing moves: VIEW is MAIN's only mode button (owner, 2026-12-03); in VIEW the mode button stands here | hud/TouchControls.tsx |
 * | 6 | STOP, only while the walk is still being proved | the pad's STOP (store/useWalk.ts stopPressed) |
 * | 7 | BAG (I), out of the hotbar | the inventory sheet (useTerrain setSheet) |
 * | 8 and 9 | VIEW | store/viewToggle.ts: the pad's TERRAIN mode block is gone from MAIN |
 *
 * MENU and CHAT stay the elements they always were (the tour, the newcomer
 * view and the prize flights find them by class), so only their plates are
 * drawn here: a plate is the house chamfer (hud/ui/chamfer.css), which may not
 * sit on an element with a border of its own.
 *
 * Each part is its own small component reading one boolean, so a step, a
 * count or a gravity change renders only the part it changes, never the row.
 */

import { useLayoutEffect, useRef } from 'react'
import { Backpack, Eye, Octagon, Star } from 'lucide-react'
import { useTerrain } from '../store/useTerrain'
import { useWalk } from '../store/useWalk'
import { useCyberspace } from '../store/useCyberspace'
import { useSurveyHold } from './surveyHold'
import { pressView } from '../store/viewToggle'
import { toggleSavedChunks, useSavedChunksUi } from './savedChunksUi'
import { hereOf, hereSpot } from './savedActs'
import { useStarredChunks } from '../store/starredChunks'
import { useStarred } from '../store/useStarred'
import { isStarred } from '../lib/starred'
import { isCompiler } from '../lib/terrain/terrainDb'
import { useRevealClass } from '../newcomer/useNewcomer'
import { noCallout } from '../hooks/useRepeatable'
import { Key } from './TerrainKey'

/** STOP's slot: the walk still being proved (the pad's own rule, hud/TouchControls.tsx `stopping`). */
function useStopping(): boolean {
  const behind = useWalk((s) => s.behind > 0 || s.open !== null || s.falling || s.riding)
  const computing = useCyberspace((s) => s.proof.status === 'computing')
  return behind || computing
}

/** STOP, in its own column, there only while the walk is still being proved: the slot stays, so nothing moves. */
function DockStop(): JSX.Element {
  const stopping = useStopping()
  return (
    <span className="terraindock__cell terraindock__cell--stop">
      {stopping && (
        <button
          type="button"
          className="terraindock__btn terraindock__btn--stop chamfered"
          title="Stop the walk where the chain is now (X)"
          aria-label="Stop the walk (X)"
          {...noCallout}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); useWalk.getState().stopPressed() }}
        >
          <Octagon size={16} strokeWidth={2.25} aria-hidden />
          <span className="terraindock__word">STOP</span>
        </button>
      )}
    </span>
  )
}

/**
 * Columns 4 and 5, kept empty so nothing moves (owner, 2026-12-03: "there's a hop button at the bottom of the screen in
 * main mode. We don't need this. The view button is all we need"). The dim way back to the ring that stood here went:
 * VIEW is MAIN's only mode button. In VIEW these same columns are held empty too, for HOP HERE (hud/TouchControls.tsx
 * reservedSlot).
 */
function DockBack(): JSX.Element {
  return <span className="terraindock__cell terraindock__cell--back" aria-hidden />
}

/**
 * The star: SAVED open or shut (T), outlined while open (terrain/SavedChunks.tsx). Gold only while the chunk you are
 * in or the gibson you stand on is saved (owner, 2026-12-03: "The STAR button in MAIN should only be yellow if the
 * chunk you are in or the coordinate you are on is saved"; terrain/savedActs.ts hereOf).
 */
export function DockStar(): JSX.Element {
  const open = useSavedChunksUi((s) => s.open)
  // Read again whenever where you are moves; the chunks and places kept, whenever they change.
  useCyberspace((s) => { const h = hereSpot(s); return `${h.plane}|${h.input}` })
  const keys = useStarredChunks((s) => s.keys)
  const places = useStarred((s) => s.places)
  const here = hereOf(useCyberspace.getState())
  const saved = keys.has(here.chunk) || isStarred(places, here.spot)
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--star chamfered${open ? ' is-on' : ''}${saved ? ' is-saved' : ''}`}
      aria-pressed={open}
      title={saved ? 'Saved: where you are is saved. Saved chunks and places (T)' : 'Saved chunks and places (T)'}
      aria-label={saved ? 'Saved, where you are is saved (T)' : 'Saved (T)'}
      onClick={(e) => { e.currentTarget.blur(); toggleSavedChunks() }}
    >
      <Star size={18} strokeWidth={2} fill={saved ? 'currentColor' : 'none'} aria-hidden />
      <Key desktop>T</Key>
    </button>
  )
}

/** BAG, the inventory (I), lit while it is open. */
function DockBag(): JSX.Element {
  const open = useTerrain((s) => s.sheet)
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--bag chamfered${open ? ' is-on' : ''}`}
      aria-pressed={open}
      title="Inventory (I)"
      aria-label="Open the inventory (I)"
      onClick={(e) => { e.currentTarget.blur(); useTerrain.getState().setSheet(true) }}
    >
      <Backpack size={18} strokeWidth={2} aria-hidden />
      <Key desktop>I</Key>
    </button>
  )
}

/** VIEW: into VIEW at your avatar, the way back to MAIN being VIEW's own lit button there (store/viewToggle.ts). */
function DockView({ veil }: { veil: string }): JSX.Element {
  return (
    <button
      type="button"
      className={`terraindock__btn terraindock__btn--view chamfered${veil}`}
      title="View: look around with a cursor, then come back here (V)"
      aria-label="View (V)"
      aria-keyshortcuts="V"
      {...noCallout}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); pressView() }}
    >
      <Eye size={16} strokeWidth={2} aria-hidden />
      <span className="terraindock__word">VIEW</span>
      <Key desktop>V</Key>
    </button>
  )
}

/**
 * A screen fingers can reach, whatever its main pointer: a phone, a tablet, or a laptop with a touch screen as well as
 * its trackpad. With a mouse as the main pointer the thumb buttons give way to the key line (styles.css), but not
 * here, where a finger may still want them. Read once: a device does not grow a touch screen.
 */
export function touchCapable(): boolean {
  try {
    if (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0) return true
    return typeof window !== 'undefined' && !!window.matchMedia?.('(any-pointer: coarse)').matches
  } catch { return false }
}
const TOUCH = touchCapable()

/** MAIN's bottom row (see the file's head). */
export function TerrainDock(): JSX.Element {
  const veil = useRevealClass()
  return (
    <div className={`terraindock${TOUCH ? ' terraindock--touch' : ''}`} role="toolbar" aria-label="Menu, chat, saved chunks, bag and view">
      <span className={`terraindock__plate terraindock__plate--menu chamfered${veil('menu')}`} aria-hidden />
      <span className="terraindock__plate terraindock__plate--chat chamfered" aria-hidden />
      <DockStar />
      <DockBack />
      <DockStop />
      <DockBag />
      <DockView veil={veil('pad.modes')} />
    </div>
  )
}

/**
 * A desktop's keys, printed once in a line under the hotbar, only the ones
 * that do something now (the decluttered layout's desktop): a mouse has no
 * thumb buttons, so this is where the keys are learnt. Shown with a mouse
 * only (styles.css).
 */
export function TerrainKeyLine({ target, card }: { target: boolean; card: boolean }): JSX.Element {
  const compiler = useTerrain((s) => isCompiler(s.inventory.hotbar[s.inventory.slot]))
  const gravity = useWalk((s) => s.gravity)
  const developing = useSurveyHold((s) => s.since !== null && s.offer)
  const keys: Array<[string, string]> = [
    ['WASD', 'MOVE'],
    ['SPACE', 'JUMP'],
    ...(gravity ? [] : [['C', 'DOWN'] as [string, string]]),
    ['Q', 'MINE'],
    ['HOLD F', 'SMASH'],
    ...(compiler ? [] : [['E', 'PLACE'] as [string, string]]),
    ...(developing ? [['⇧', 'DEVELOP'] as [string, string]] : card ? [['G', 'CARD'] as [string, string]] : target ? [['HOLD G', 'SURVEY'] as [string, string]] : []),
    ['Z', 'GRAVITY'],
    ['1-9', 'SLOT'],
    ['I', 'BAG'],
    ['V', 'VIEW'],
    ['T / ESC', 'EXIT'],
  ]
  // The line wraps to the scene's width (a narrow window, the menu's columns open): its height, as --terrain-keys-h on
  // the page, lifts the hotbar over it by exactly that (styles.css), so the two never overlap.
  const line = useRef<HTMLParagraphElement | null>(null)
  useLayoutEffect(() => {
    const el = line.current
    const root = typeof document !== 'undefined' ? document.documentElement : null
    if (!el || !root) return
    const note = (): void => { root.style.setProperty('--terrain-keys-h', `${Math.ceil(el.getBoundingClientRect().height)}px`) }
    note()
    const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(note) : null
    watch?.observe(el)
    return () => { watch?.disconnect(); root.style.removeProperty('--terrain-keys-h') }
  }, [])
  return (
    <p ref={line} className="terrainkeys" aria-label="Keys">
      {keys.map(([k, w]) => <span key={w} className="terrainkeys__item"><kbd className="terrainkeys__key">{k}</kbd>{w}</span>)}
    </p>
  )
}
