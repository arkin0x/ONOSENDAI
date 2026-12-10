/**
 * MenuButton.tsx - the menu button (App), which is the menu's ✕ while the menu is open.
 *
 * Shut, it stands on MAIN's or VIEW's row in the MENU slot (terrain/TerrainDock.tsx and hud/TouchControls.tsx draw the
 * slot's plate), or in its own corner on the HUD plate where there is no row. Open, its lines turn to a ✕:
 *
 * - Where the open menu covers the scene (a phone or a tablet held upright, 1100 wide or less: App's menuCrowded), the
 *   row is hidden under it, and the ✕ stands on its own chamfered plate in the screen's bottom-left corner, as VIEW
 *   drew it before #1130 (be142998), now in MAIN too (owner, 2026-12-05: "should be left corner. must looks the same as
 *   in the other mode"; "view mode has it correct"; styles.css .hamburger-menu--corner).
 * - Wider, the row stays up beside the open menu, and the ✕ stays in the row's MENU slot in the row's own look, in MAIN
 *   and VIEW alike, as on be142998: nothing slides, no slot is left empty and nothing overlaps (review of #1134).
 *
 * Keyboard focus follows its own open and close (hooks/useMenuOpen.ts useMenuFocus): opened by it or M, focus goes to
 * the ✕; closed by a key, focus leaves it for the game; closed by a pointer's click, focus stays on it. Escape closes
 * the menu here too, after any modal and before any chip (hooks/useEscape.ts).
 */

import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { useEscape } from '../hooks/useEscape'
import { menuFocusFollows, useMenuFocus } from '../hooks/useMenuOpen'
import { menuPressOnlyReveals, revealHud, useMenuReveal } from './noHud'

export interface MenuButtonProps {
  /** The menu is on screen (App's showPanels). */
  open: boolean
  /** The menu's own open state (App's panelsOpen), which a spectate can keep off the screen. */
  panelsOpen: boolean
  setPanelsOpen: Dispatch<SetStateAction<boolean>>
  /** The open menu covers the scene, and the row under it (App's menuCrowded): the ✕ goes to its corner plate. */
  covering: boolean
  /** TERRAIN is on (MAIN's row): shut, the row draws its plate. */
  terrainOn: boolean
  /** No HUD hides the screen (hud/noHud.ts): the button draws its own plate, and its first press only brings the HUD back. */
  noHudNow: boolean
  /** HOSAKA's card stands the menu aside: Escape is the card's. */
  offerUp: boolean
  spectating: boolean
  /** App's reveal class for the button (' nc-veiled' or ''). */
  veil: string
  /** Where the button stands, for the target markers on the screen's edge (hooks/useCover useGuard). */
  guard: (el: HTMLElement | null) => void
}

export function MenuButton({ open, panelsOpen, setPanelsOpen, covering, terrainOn, noHudNow, offerUp, spectating, veil, guard }: MenuButtonProps): JSX.Element {
  useEscape('menu', open && !offerUp, () => { menuFocusFollows('key'); setPanelsOpen(false) })
  const focusRef = useMenuFocus(open)
  const ref = useCallback((el: HTMLButtonElement | null) => { guard(el); focusRef(el) }, [guard, focusRef])
  const corner = open && covering
  return (
    <button
      ref={ref}
      // In TERRAIN its plate is the bottom row's (terrain/TerrainDock.tsx), hidden with the rest by No HUD: the button
      // draws the plate itself then, so a reveal shows MENU as it stands on the row (styles.css).
      // Elsewhere it stands on its own, on the HUD plate (styles.css "hud-style-3"); over a row's MENU plate it draws no line.
      className={`hamburger-menu${veil}${corner ? ' hamburger-menu--corner chamfered' : !terrainOn || noHudNow ? ' chamfered' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
      // Hidden by No HUD, the first press only brings the whole HUD back (hud/noHud.ts revealHud); shown, it opens or
      // shuts the menu. Enter or Space
      // on it is a click with no pointer (detail 0): a key's, which hands the keys back to the game as it closes.
      onClick={(e) => {
        if (menuPressOnlyReveals(noHudNow, useMenuReveal.getState().shown)) { revealHud(); return }
        menuFocusFollows(e.detail === 0 ? 'key' : 'click')
        setPanelsOpen((was) => !was)
      }}
      disabled={spectating}
      aria-expanded={open}
      aria-label={spectating ? 'Panels locked while spectating' : panelsOpen ? 'Hide panels' : 'Show panels'}
      aria-keyshortcuts="M"
      title={panelsOpen ? 'Hide panels (M)' : 'Show panels (M)'}
    >
      {/* M opens and shuts it (hooks/useKeyboard.ts), shown with a mouse only (styles.css). */}
      <kbd className="hamburger-key" aria-hidden>M</kbd>
      <span className={`hamburger-icon ${panelsOpen ? 'hamburger-icon--open' : ''}`}>
        <span></span>
        <span></span>
        <span></span>
      </span>
    </button>
  )
}
