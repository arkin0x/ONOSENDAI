/**
 * controls.ts: every control the tutorial names or points at, in one table (owner, 2026-12-22: "the tutorial has
 * controls/ui that isnt in the app anymore"). The tutorial's words are built from it (tutorial/script.ts and the
 * routes' notes), and __tests__/tutorialControls.test.tsx puts the app's real components on the page and fails when a
 * word, a key or a selector here is no longer theirs. So a button renamed in the app and not here is a red test, never
 * a tutorial that names something nobody can find.
 */

export interface TourControl {
  /** The word on it. */
  word: string
  /** The key printed on it with a mouse. */
  key: string
  /** Where it is on the page. */
  at: string
}

export const CONTROLS = {
  /** VIEW's top bar: press and hold (store/hopHold.ts), or hold its key. */
  hop: { word: 'HOP HERE', key: 'SPACE', at: '.viewhop' },
  /** VIEW's top bar: opens the six arrows. */
  nudge: { word: 'NUDGE', key: 'Z', at: '.nudgebtn' },
  /** The lit button while VIEW stands behind you: back to your own eyes (store/followView.ts). */
  view: { word: 'VIEW', key: 'V', at: '.terraindock__btn--viewing' },
  /** The same slot in a free VIEW, the one the tutorial opens on a place: back behind you. */
  recall: { word: 'RECALL', key: 'X', at: '.touchops__recall' },
  /** The same slot in first person: opens VIEW behind you. */
  go: { word: 'GO', key: 'V', at: '.terraindock__btn--go' },
  survey: { word: 'SURVEY', key: 'G', at: '.terrain-act--survey' },
  place: { word: 'PLACE', key: 'E', at: '.terrain-act--place' },
  /** WALK's pad with a finger: a double tap switches gravity (store/downGravity.ts). */
  down: { word: 'DOWN', key: 'C', at: '.touchpad__key--down' },
  /** Beside the hotbar with a mouse. */
  gravity: { word: 'GRAVITY', key: 'Z', at: '.terrain-gravity' },
  jump: { word: 'JUMP', key: 'Space', at: '.touchpad__key--jump' },
} as const satisfies Record<string, TourControl>

/** Mining has no button: a tap or a click on a block, or its key. */
export const MINE_KEY = 'Q'
/** The cross in the middle of MAIN, where mining and placing aim. */
export const CROSS = '.terrain-crosshair'

/** NUDGE's arrow keys, the six that move the cursor (hud/TouchControls.tsx). */
export const PAD_ARROWS = ['away', 'up', 'toward', 'left', 'right', 'down'].map((c) => `.touchpad--nudge .touchpad__key--${c}`).join(', ')
/** NUDGE's finer-scale key: back down to 2^0. */
export const FINER_KEY = '.touchpad__key--zoomin'

/** The hotbar slot of the ship you sit in: a tap gets you out (terrain/Hotbar.tsx). */
export const SEAT_SLOT = '.terrain-slot.is-seated'

/** The way back to first person, whichever of the two stands there: RECALL in a free VIEW, then VIEW behind you. */
export const VIEW_SLOT = `${CONTROLS.view.at}, ${CONTROLS.recall.at}`

/** Said when HOP HERE is let go early: a tap, or a hold cut short. */
export const KEEP_HOLDING = 'Nearly! Keep holding until the bar is full.'
// Behind you and in first person the app holds a desktop's mouse (hooks/useMouseLock.ts), so there is no pointer to
// click a button with: with a mouse these name the key, which works either way.
/** Said on a hop step while the player stands in MAIN, where there is no HOP HERE: VIEW opens behind you, and a drag lets go of you. */
export const hopFromMainNote = (touch: boolean): string => `${touch ? `Tap ${CONTROLS.go.word}` : `Press ${CONTROLS.go.key}`}, then drag to look round and hold ${CONTROLS.hop.word}.`
/** The same with VIEW behind them already. */
export const HOP_FROM_BEHIND = `Drag to look round, then hold ${CONTROLS.hop.word}.`
/** Said on the workshop step while MAIN holds the mouse: its button needs the pointer (hooks/useMouseLock.ts, Esc frees it). */
export const FREE_MOUSE = 'Press Esc to free your mouse, then OPEN WORKSHOP.'
/** The same on the items step, which only NEXT ends: a player who opened the chest in first person still has the mouse held. */
export const FREE_MOUSE_NEXT = 'Press Esc to free your mouse, then NEXT.'
/** Said on a step that goes back to first person once RECALL has brought the camera behind the player. */
export const viewNextNote = (touch: boolean): string => (touch ? `Now tap ${CONTROLS.view.word}.` : `Now press ${CONTROLS.view.key} for ${CONTROLS.view.word}.`)
/** Said where the player's own eyes are needed (the tools rest behind you) and VIEW stands behind them. */
export const ownEyesNote = (touch: boolean): string => `${touch ? `Tap ${CONTROLS.view.word}` : `Press ${CONTROLS.view.key}`} to see through your own eyes again.`
/** Said on the first chest's steps when a tap beside the chest took the view somewhere else. */
export const backToChestNote = (touch: boolean): string => `${touch ? 'Tap' : 'Click'} ${CONTROLS.recall.word}${touch ? '' : ` (${CONTROLS.recall.key})`} to come back to the chest.`
