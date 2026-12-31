/**
 * cityRoute.ts: onosendai.tech/city, the short link (launch, 2026-12-30): the Cyber City on arrival, and on Back or
 * Forward onto the address (store/cityView.ts). The tutorial never starts by itself there; it is offered
 * (tutorial/toast.ts).
 */

import { isCityPath } from '../tutorial/gate'
import { viewCity } from './cityView'
import { useTutorial } from './useTutorial'

/** Returns what stops the watching. */
export function startCityRoute(): () => void {
  const here = (): boolean => isCityPath(window.location.pathname)
  const open = (): void => { if (here()) viewCity() }
  open()
  window.addEventListener('popstate', open)
  // Once a run is going the address is the app's own, so a reload picks the run up (it resumes at / only) and is not
  // sent back to the city.
  const off = useTutorial.subscribe((s, prev) => {
    if (s.active && !prev.active && here()) try { window.history.replaceState(window.history.state, '', '/') } catch { /* no history here */ }
  })
  return () => { window.removeEventListener('popstate', open); off() }
}
