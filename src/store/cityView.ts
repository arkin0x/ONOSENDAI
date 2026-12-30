/**
 * cityView.ts: the view of the Cyber City (lib/hyperspace/city.ts), the same from every way to open block 500,000: the
 * tutorial's card, the line scrubber and its #, VIEW STATION, the View box and a /C/ link. A port's own framing, a cell
 * of 2 meters (useHyperspace stopScale), makes the city far too small to see.
 *
 * The camera is asked for as the tutorial's is (useTutorialCam): eased to, and the player's the moment they touch the
 * scene. The ask ends with the view, or with a zoom of the player's own, so it never reaches the next place looked at.
 * A tap on the block in the scene does not come here: it keeps the zoom the player has (HyperspacePanel
 * selectStopInScene).
 */

import { CITY_FROM, CITY_HEIGHT, CITY_LABEL, CITY_SCALE_EXP, cityFrameDistance, cityPlace } from '../lib/hyperspace/city'
import { isCityPath } from '../tutorial/gate'
import { lensFov, portraitAcross, sceneAspect } from './portraitFov'
import { useCyberspace } from './useCyberspace'
import { useHyperspace, viewHyperspace } from './useHyperspace'
import { setTutorialZoom, useTutorialCam, type CamDir } from './useTutorialCam'

/** The camera's side in the ask now standing, which is how it is known from anyone else's; null once the view is the player's or gone. */
let framed: CamDir | null = null

/**
 * How far out the camera stands: worked out from the angle the lens will have on this screen, not the one it had last
 * (portraitFov.ts sceneFov), which on a link's first moments is still the wide screen's and left the city tiny on a phone.
 */
export function cityDistance(): number {
  const aspect = sceneAspect()
  return cityFrameDistance(lensFov(portraitAcross(), aspect, false), aspect)
}

function askCamera(): void {
  framed = { ...CITY_FROM }
  setTutorialZoom(cityDistance(), framed)
}

function letCameraGo(): void {
  const mine = framed
  framed = null
  if (mine !== null && useTutorialCam.getState().from === mine) setTutorialZoom(null)
}

/** The city's view is up: hyperspace's own view, on block 500,000. */
export function cityViewUp(): boolean {
  const hs = useHyperspace.getState()
  return hs.viewOwned && hs.viewedStop === CITY_HEIGHT
}

/** VIEW the Cyber City, whole: nothing moves and nothing is spent. */
export function viewCity(label = CITY_LABEL): void {
  const { position, plane } = cityPlace()
  viewHyperspace(position, plane, label, CITY_SCALE_EXP, CITY_HEIGHT)
  askCamera()
}

/** onosendai.tech/city: the city, on arrival and on Back or Forward onto the address. Returns what stops the watching. */
export function startCityRoute(): () => void {
  const open = (): void => { if (isCityPath(window.location.pathname)) viewCity() }
  open()
  window.addEventListener('popstate', open)
  return () => window.removeEventListener('popstate', open)
}

useCyberspace.subscribe((s, prev) => {
  if (framed === null) return
  if (s.scaleExp !== CITY_SCALE_EXP || !cityViewUp() || (s.focus !== prev.focus && s.focus?.label !== prev.focus?.label)) { letCameraGo(); return }
  // Your chain coming in under the view, as it does moments after a /C/ link opens, stands the camera straight on again
  // (scene/Scene.tsx Rig, on a new genesis): asked again.
  if (s.genesisId !== prev.genesisId) askCamera()
})
