/**
 * splitMenu.ts - what a seat's cluster buttons share (owner, 2026-12-28): WEAPON (store/useSeatWeapon.ts) and UTILITY
 * (store/useSeatUtility.ts) each split where they stand when tapped, their holds fading in in their place, and a tap
 * anywhere else folds them back, never while one of their holds is held.
 */

/** The class every split hold carries: a tap on one never folds anything. */
export const SPLIT_HOLD_CLASS = 'terrain-act--split'
/**
 * The class a menu's own button carries (HARDPOINT, UTILITY, and BACK, which they turn into): a tap on it is its own,
 * never the tap elsewhere's (owner, 2026-12-29, round 10: "tapping the BACK button ... should act identical to tapping
 * outside"). Both once on one tap raced: the tap elsewhere folded the menu, the page drew it folded between the two
 * listeners, and BACK, seeing it folded, opened it again.
 */
export const SPLIT_MAIN_CLASS = 'terrain-act--weapon'

/** Whether a tap (pointerdown) on `target` folds an open split back: not on a split hold or a menu's button, and nothing of it held. */
export function tapFolds(target: EventTarget | null, held: boolean): boolean {
  if (held) return false
  const el = target as { closest?: (s: string) => unknown } | null
  return !(el && typeof el.closest === 'function' && (el.closest(`.${SPLIT_HOLD_CLASS}`) || el.closest(`.${SPLIT_MAIN_CLASS}`)))
}

/**
 * A split menu's state: open, or folding (its holds sliding back into its button, FOLD_MS, still drawn but no longer
 * pressable). Every way a menu closes (BACK, Esc, a tap elsewhere, its key let go) folds it through foldSplit, so all
 * of them look the same (owner, 2026-12-29, round 10).
 */
export interface SplitState { open: boolean; folding: boolean }
/** A store holding a SplitState (store/useSeatWeapon.ts useWeaponMenu, store/useSeatUtility.ts useUtilityMenu). */
export interface SplitStore { getState: () => SplitState; setState: (s: Partial<SplitState>) => void }
/** How long a menu's holds take to slide back in, ms (styles.css .terrain-act--split.is-folding runs a little under it). */
export const FOLD_MS = 180

const foldTimers = new Map<SplitStore, ReturnType<typeof setTimeout>>()
const stopFold = (s: SplitStore): void => { const t = foldTimers.get(s); if (t !== undefined) { clearTimeout(t); foldTimers.delete(s) } }

/** Open a menu (at once, a fold under way stopped). */
export function openSplit(s: SplitStore): void {
  stopFold(s)
  const st = s.getState()
  if (!st.open || st.folding) s.setState({ open: true, folding: false })
}

/** Fold a menu: closed at once (nothing of it pressable), its holds drawn sliding back for FOLD_MS. Nothing when it is not open. */
export function foldSplit(s: SplitStore): void {
  if (!s.getState().open) return
  stopFold(s)
  s.setState({ open: false, folding: true })
  foldTimers.set(s, setTimeout(() => { foldTimers.delete(s); if (!s.getState().open) s.setState({ folding: false }) }, FOLD_MS))
}

/** Shut a menu at once, no fold drawn (tests, and a seat left). */
export function shutSplit(s: SplitStore): void {
  stopFold(s)
  const st = s.getState()
  if (st.open || st.folding) s.setState({ open: false, folding: false })
}

/**
 * Where a split menu's holds come out of its button (owner, 2026-12-29, round 9: "when you press HARDPOINT, the
 * hardpoint button will turn into BACK"; its holds "shoot out" beside it): the button stays where it is, turned into BACK, and each hold slides out that way into the slot beside it.
 */
export type SplitWay = 'left' | 'down' | 'up' | 'up-left' | 'up-up'

/** Each hold of a menu and the way it comes out. */
export interface SplitMenu<H extends string = string> { holds: ReadonlyArray<{ hold: H; way: SplitWay }> }

/** HARDPOINT's (store/useSeatWeapon.ts; a kind has LAUNCH or the LASER in that place, never both): LAUNCH or the LASER to the left, FIRE down (owner, 2026-12-29: "that makes more sense with the relative position of those things on the ship"). */
export const HARDPOINT_MENU: SplitMenu<'fire' | 'launch' | 'laser'> = { holds: [{ hold: 'launch', way: 'left' }, { hold: 'laser', way: 'left' }, { hold: 'fire', way: 'down' }] }

/**
 * UTILITY's (store/useSeatUtility.ts; owner, 2026-12-29: "same with UTILITY: it becomes BACK and GATHER shoots out to the
 * left"): GATHER to the left; UTILITY stands at the bottom of the column, over the hotbar, so nothing can go down, and
 * ULTRASURVEY goes up into HARDPOINT's slot (HARDPOINT hidden while it is open) and the WORK PAD up and to the left
 * (coordinator, 2026-12-29). With BACK, a two by two block, as HARDPOINT's is. REPORT above ULTRASURVEY, a slot higher
 * (owner, 2026-12-29, round 11: "Add a REPORT button above ULTRASURVEY").
 */
export const UTILITY_MENU: SplitMenu<'gather' | 'ultrasurvey' | 'workpad' | 'report'> = {
  holds: [{ hold: 'gather', way: 'left' }, { hold: 'ultrasurvey', way: 'up' }, { hold: 'workpad', way: 'up-left' }, { hold: 'report', way: 'up-up' }],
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
