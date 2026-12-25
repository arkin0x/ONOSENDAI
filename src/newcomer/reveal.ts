/**
 * reveal.ts: which tour step brings each part of the screen into the
 * newcomer view, in one table (new-user feedback, 2026-11-21: "The interface
 * was complex, with columns on both the left and right. Most elements didn't
 * resonate at first sight").
 *
 * While the tour runs for a newcomer, a part shows once the step named here
 * has come up (newcomer/useNewcomer.ts records the steps seen). Parts named
 * 'never' are not part of the newcomer view at all (movement proof terms,
 * the work behind a move); 'always' parts show from the start.
 *
 * Outside a run (paused, or the player picked "Newcomer view" in Settings),
 * the newcomer view shows everything the tour teaches, so nobody is left
 * without a control the tour would have given them. Outside the newcomer view
 * everything shows, as it always has.
 */

import type { PanelId } from '../store/usePanelLayout'

/** A part of the screen outside the menu that the newcomer view stages. */
export type ScreenPart =
  | 'pad.go' // the old pad's COMMIT (store/modeOrder.ts useTeachingList)
  | 'pad.arrows' // the walk pad and stick, NUDGE and its six arrows
  | 'pad.recall' // RECALL, and STOP
  | 'pad.zoom' // + and - and the 2^ readout, behind NUDGE
  | 'pad.jumps' // the globe, the cube and the region picker, behind NUDGE
  | 'pad.modes' // HOP HERE, and GO in MAIN
  | 'pad.publish' // LOCAL / LIVE (ON THIS DEVICE / ONLINE)
  | 'tools' // MAIN's SURVEY, PLACE and SMASH, and what stands with them
  | 'hotbar' // the nine slots, in MAIN and VIEW
  | 'bag' // BAG, in MAIN's row and VIEW's
  | 'saved' // the star, in MAIN's row and VIEW's
  | 'scan' // SCAN on VIEW's top bar
  | 'gravity' // the GRAVITY button beside the hotbar, with a mouse
  | 'route' // the ROUTE list over the menu button
  | 'compass' // the compass, top right
  | 'chat' // CHAT (and the star and GOAL in its place)
  | 'menu' // the menu button
  | 'proof-labels' // the cantor ops and hX labels in the scene

export type RevealId = ScreenPart | `panel.${PanelId}`

/** A step id from tutorial/script.ts, or always / never. */
export type RevealAt = string

export const REVEAL: Readonly<Record<RevealId, RevealAt>> = {
  // The green box: HOP HERE. GO and RECALL come with it, so a player who leaves VIEW, or moves the cursor, has the way back.
  'pad.go': 'box',
  'pad.modes': 'box',
  'pad.recall': 'box',
  // The blocks steps walk with the tools, before the course, where the player moves the cursor themselves.
  'pad.arrows': 'open-terrain',
  tools: 'open-terrain',
  hotbar: 'open-terrain',
  gravity: 'gravity',
  compass: 'to-course',
  // Your items: the menu opens on ITEMS (with the tour's own panel and Settings, the way out).
  menu: 'inventory',
  bag: 'inventory',
  'panel.items': 'inventory',
  'panel.tutorial': 'inventory',
  'panel.view': 'inventory',
  // The workshop: CREATE is where shards are made.
  'panel.create': 'workshop',
  // Where next?: the basics are done, so the everyday controls come in.
  'pad.zoom': 'to-course',
  'pad.jumps': 'choice',
  'pad.publish': 'choice',
  chat: 'choice',
  saved: 'choice',
  scan: 'choice',
  'panel.identity': 'choice',
  'panel.games': 'choice',
  'panel.controls': 'choice',
  // Each route brings its own panel.
  'panel.hyperspace': 'earth-board',
  'panel.agents': 'agents',
  'panel.targets': 'friend',
  'panel.links': 'straylight',
  // HOSAKA's price comes in with the short trips; a job bought then is kept, resumed or discarded in Cloud compute.
  'panel.cloud': 'earth-pick',
  // Not part of the newcomer view: movement proof terms and expert panels.
  route: 'never',
  'proof-labels': 'never',
  'panel.avatars': 'never',
  'panel.hidden': 'never',
  'panel.discovered': 'never',
  'panel.scale': 'never',
  'panel.position': 'never',
  'panel.viewat': 'never',
  'panel.proof': 'never',
  'panel.chain': 'never',
  'panel.legend': 'never',
  'panel.derezz': 'never',
  'panel.relays': 'never',
}

/**
 * The parts hidden by name on the app's root (App.tsx `data-veil`, styles.css), not by a class of their own: MAIN's and
 * VIEW's buttons, drawn in several places and shared by both.
 */
export const ROOT_PARTS = ['tools', 'hotbar', 'bag', 'saved', 'scan', 'gravity'] as const satisfies readonly ScreenPart[]

/** How the newcomer view stands for the identity on screen. */
export interface RevealState {
  /** The newcomer view is on (plain names, staged parts). */
  newcomer: boolean
  /** A tour run is staging the parts: only those whose step has come up show. */
  staged: boolean
  /** The step ids that have come up in this player's run. */
  seen: ReadonlySet<string>
}

export const SHOW_EVERYTHING: RevealState = { newcomer: false, staged: false, seen: new Set() }

/** Whether a part shows. */
export function revealed(id: RevealId, s: RevealState): boolean {
  if (!s.newcomer) return true
  const at = REVEAL[id]
  if (at === 'always') return true
  if (at === 'never') return false
  return !s.staged || s.seen.has(at)
}

/** The root's `data-veil`: the ROOT_PARTS not reached yet, or undefined when every one shows. */
export function rootVeil(s: RevealState): string | undefined {
  return ROOT_PARTS.filter((id) => !revealed(id, s)).join(' ') || undefined
}
