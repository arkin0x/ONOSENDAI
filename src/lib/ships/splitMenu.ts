/**
 * splitMenu.ts - what a seat's cluster buttons share (owner, 2026-12-28): WEAPON (store/useSeatWeapon.ts) and UTILITY
 * (store/useSeatUtility.ts) each split where they stand when tapped, their holds fading in in their place, and a tap
 * anywhere else folds them back, never while one of their holds is held.
 */

/** The class every split hold carries: a tap on one never folds anything. */
export const SPLIT_HOLD_CLASS = 'terrain-act--split'

/** Whether a tap (pointerdown) on `target` folds an open split back: not on a split hold, and nothing of it held. */
export function tapFolds(target: EventTarget | null, held: boolean): boolean {
  if (held) return false
  const el = target as { closest?: (s: string) => unknown } | null
  return !(el && typeof el.closest === 'function' && el.closest(`.${SPLIT_HOLD_CLASS}`))
}

/**
 * Where a split menu's holds come out of its button (owner, 2026-12-29, round 9: "when you press HARDPOINT, the
 * hardpoint button will turn into BACK"; its holds "shoot out" beside it): the button stays where it is, turned into BACK, and each hold slides out that way into the slot beside it.
 */
export type SplitWay = 'left' | 'down' | 'up' | 'up-left'

/** Each hold of a menu and the way it comes out. */
export interface SplitMenu<H extends string = string> { holds: ReadonlyArray<{ hold: H; way: SplitWay }> }

/** HARDPOINT's (store/useSeatWeapon.ts): LAUNCH to the left, FIRE down (owner, 2026-12-29: "that makes more sense with the relative position of those things on the ship"). */
export const HARDPOINT_MENU: SplitMenu<'fire' | 'launch'> = { holds: [{ hold: 'launch', way: 'left' }, { hold: 'fire', way: 'down' }] }

/**
 * UTILITY's (store/useSeatUtility.ts; owner, 2026-12-29: "same with UTILITY: it becomes BACK and GATHER shoots out to the
 * left"): GATHER to the left; UTILITY stands at the bottom of the column, over the hotbar, so nothing can go down, and
 * ULTRASURVEY goes up into HARDPOINT's slot (HARDPOINT hidden while it is open) and the WORK PAD up and to the left
 * (coordinator, 2026-12-29). With BACK, a two by two block, as HARDPOINT's is.
 */
export const UTILITY_MENU: SplitMenu<'gather' | 'ultrasurvey' | 'workpad'> = {
  holds: [{ hold: 'gather', way: 'left' }, { hold: 'ultrasurvey', way: 'up' }, { hold: 'workpad', way: 'up-left' }],
}

/** The way `hold` comes out of `menu`, or null when it has none. */
export function splitWay<H extends string>(menu: SplitMenu<H>, hold: H): SplitWay | null {
  return menu.holds.find((h) => h.hold === hold)?.way ?? null
}

/**
 * A ship's seat buttons in its own colours (shipDef.ts ShipKind seatButtons; owner, 2026-12-29: "the weapon and utility
 * buttons and sub-buttons should be completely themed (color wise) with the ship ... text and icons remain white.
 * darken the button bg to make it readable"): `main` the cluster buttons' line (HARDPOINT, BACK; UTILITY), `sub` their
 * holds' (FIRE, LAUNCH), `bg` the plate behind them all. As CSS custom properties for the cluster's own element.
 */
export interface SeatButtonTheme { main: string; sub: string; bg: string }

export function seatButtonStyle(t: SeatButtonTheme | undefined): Record<string, string> | undefined {
  return t ? { '--seat-main': t.main, '--seat-sub': t.sub, '--seat-bg': t.bg } : undefined
}

/**
 * Every seat menu's way to fold (store/useSeatWeapon.ts HARDPOINT's, store/useSeatUtility.ts UTILITY's), each true
 * when it was open, for Esc (store/useSeatWeapon.ts escapeSeatMenu): registered here, so neither store imports the other.
 */
const folds: Array<() => boolean> = []
export function onSeatMenuEscape(fold: () => boolean): void { folds.push(fold) }
/** Esc: every open seat menu folds. True when one did. */
export function foldSeatMenus(): boolean {
  let any = false
  for (const f of folds) any = f() || any
  return any
}
