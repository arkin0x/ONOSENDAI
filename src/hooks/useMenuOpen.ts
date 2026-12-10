/**
 * useMenuOpen.ts - whether the menu (the panels the hamburger shows and
 * hides) is open, kept across a refresh (arkinox, 2026-11-09: "Settings menu
 * panel reopens when I had it closed on refresh. it should stay closed").
 *
 * The folds of the panels inside it were already kept (usePanelLayout); the
 * menu itself was not, so on a desktop, where it starts open, a menu closed
 * with the hamburger came back open on every load. Now the last open or
 * closed is read before the first render, so there is no flash, and written
 * whenever it changes, by the hamburger, Escape or anything that folds it.
 *
 * Nothing saved (a first visit, or storage that is missing or throws) is the
 * old default the caller passes: open on a desktop, closed on a phone. The
 * first render writes nothing, so a visitor who never touches the menu keeps
 * getting that default as the window changes size.
 */

import { create } from 'zustand'
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'

export const MENU_OPEN_KEY = 'onosendai:menu-open'

/** The menu as it was last left, or `fallback` when nothing usable is saved. */
export function loadMenuOpen(fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(MENU_OPEN_KEY)
    if (raw === 'open') return true
    if (raw === 'closed') return false
  } catch {
    /* private mode, or no storage: the default */
  }
  return fallback
}

export function saveMenuOpen(open: boolean): void {
  try {
    localStorage.setItem(MENU_OPEN_KEY, open ? 'open' : 'closed')
  } catch {
    /* private mode, or storage full: it lasts this page */
  }
}

/**
 * A setter the mounted menu lends out, so something outside React (the
 * first-arrival tutorial) can open or close it: the tutorial starts with it
 * shut to cut clutter, then opens it to teach the inventory (tutorial feedback
 * 2026-11-11, items 2 and 16). Null when no menu is mounted.
 */
let external: Dispatch<SetStateAction<boolean>> | null = null

/** Open or close the menu from outside React; nothing happens with no menu mounted. */
export function setMenuOpen(open: boolean): void {
  external?.(open)
}

/**
 * Whether the mounted menu is open, mirrored for code outside React (the
 * tutorial's build steps read it), and whether the hamburger can open it now
 * (App: not while spectating, nor in the newcomer view before the tour shows
 * the menu), which M follows.
 */
export const useMenuIsOpen = create<{ open: boolean; toggleable: boolean }>(() => ({ open: false, toggleable: true }))

/**
 * M: the menu open or shut, as the hamburger does (owner, 2026-11-24).
 * Opening it lets go of a captured mouse (TERRAIN's and WALK's look on a
 * desktop), so the menu can be used at once; the lock's own watch
 * (hooks/useMouseLock.ts) would let go within a beat anyway, and nothing here captures it again:
 * the next click on the scene does. Nothing happens with no menu mounted.
 */
export function toggleMenuOpen(): void {
  if (!external || !useMenuIsOpen.getState().toggleable) return
  // A dialog over everything keeps the keys: the menu behind it stays as it is.
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return
  const opening = !useMenuIsOpen.getState().open
  if (opening) {
    try { if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock() } catch { /* nothing captured */ }
  }
  menuFocusFollows('key')
  external((open) => !open)
}

/** What opened or closed the menu: a pointer's click on the menu button, or a key (M, Escape, or Enter or Space on the
 * focused button, which the browser turns into a click with no pointer: `detail` 0). */
export type MenuFocusCause = 'click' | 'key'

/**
 * What the next open or close of the menu's own controls was (the menu button, M, Escape): keyboard focus follows it
 * then (useMenuFocus). Anything else that opens or folds the menu (the tutorial, a PLACE, a hidden thing opening)
 * leaves it null, and focus where it is, so a modal's field never loses it.
 */
let focusFollows: MenuFocusCause | null = null

/** The open or close about to happen is the menu's own control's, by `cause`: focus follows it (useMenuFocus). */
export function menuFocusFollows(cause: MenuFocusCause): void {
  focusFollows = cause
}

/**
 * Keyboard focus across the menu's open and close (reviews of #1130 and #1134). The menu button is the ✕ while the
 * menu is open (hud/MenuButton.tsx), so: opened by the button or M, focus goes to it. Closed by a key (M, Escape, or
 * Enter or Space on the focused ✕), focus leaves it and the keys go back to the game, so the next Enter is HOP HERE
 * and never opens the menu again (held, it no longer opens and shuts it over and over). Closed by a pointer's click,
 * focus stays on the button, where the click put it. Returns the ref the button takes.
 */
export function useMenuFocus(open: boolean): (el: HTMLElement | null) => void {
  const el = useRef<HTMLElement | null>(null)
  const seen = useRef(open)
  useEffect(() => {
    if (seen.current === open) return
    seen.current = open
    const cause = focusFollows
    focusFollows = null
    const node = el.current
    if (!cause || !node) return
    if (open || cause === 'click') node.focus()
    else node.blur()
  }, [open])
  return useCallback((node: HTMLElement | null) => { el.current = node }, [])
}

/** useState for the menu's open state, starting where it was last left and saving every change. */
export function useMenuOpen(defaultOpen: boolean): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [open, setOpen] = useState(() => loadMenuOpen(defaultOpen))
  const saved = useRef(open)
  useEffect(() => {
    if (open === saved.current) return
    saved.current = open
    saveMenuOpen(open)
  }, [open])
  useEffect(() => { useMenuIsOpen.setState({ open }) }, [open])
  // Lend the setter while this menu is mounted, so the tutorial can drive it.
  useEffect(() => { external = setOpen; return () => { if (external === setOpen) external = null } }, [])
  return [open, setOpen]
}
