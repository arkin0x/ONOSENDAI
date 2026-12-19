/**
 * badgesOpen.ts - the BADGES panel brought up from outside the menu (the NEXT chip's tap, hud/NextChip.tsx): the menu
 * opened, the panel unfolded if it was folded, and scrolled into view once it is drawn, as openRespawn brings DEREZZ up
 * (hud/SpeakeasyLine.tsx).
 */

import { setMenuOpen } from '../hooks/useMenuOpen'
import { usePanelLayout } from '../store/usePanelLayout'

export function openBadgesPanel(): void {
  setMenuOpen(true)
  const layout = usePanelLayout.getState()
  if (layout.collapsed.badges) layout.toggle('badges')
  if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') return
  // Two frames: the menu mounts its columns on the first.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.querySelector('[data-panel-id="badges"]')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }))
}
