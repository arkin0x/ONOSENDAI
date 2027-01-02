// First, before anything compiles a material: the scene fogs by straight-line distance (scene/radialFog.ts).
import './scene/radialFog'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import { installTapGuard } from './lib/tapGuard'
import { armVirtualCursor } from './hooks/virtualCursor'
import { markReticleEngine } from './lib/reticleEngine'
import { isBroadcast, markBroadcastPage } from './lib/tv/broadcast'
import { TvStandby } from './hud/TvStandby'
import { CrashNote } from './hud/CrashNote'
import { preflightPage } from './lib/preflight'
import { hydrateWorkshop } from './store/useWorkshop'
import { expectWorkshopRead, workshopRead } from './store/workshopStorage'
import { chainReadyToDraw } from './store/useCyberspace'
import { hydrateHidden } from './store/hiddenStorage'
import { wireLocalObjects } from './store/localObjects'
import { diagWanted } from './lib/diagGate'
import { markBoot } from './lib/bootMarks'
import { firstDrawWait } from './lib/bootSequence'
import { isWorkshopPath } from './lib/workshopRoute'
import { hudFlags } from './lib/hudFlags'
import { applyNewcomerFlag } from './newcomer/flag'
import { loadNewcomer } from './newcomer/useNewcomer'
import { applyTutorialFlag, applyTutorialRoute, landedPath, noteLanding } from './tutorial/gate'
import { takeArrivalMode } from './store/arrivalMode'
import { inject } from '@vercel/analytics'
import { startAnalytics } from './lib/analytics'
import { ringFor, setFieldRing } from './terrain/fieldRing'
import { startFarTerrain } from './terrain/farTerrain'
import { startAhead } from './terrain/ahead'
import { touchScreen } from './scene/renderBudget'
import { takeCyberspaceLinkRoute } from './lib/cyberspaceLink'

// A captured mouse's presses, moves and wheel are heard first, so the triangle over a card can send them on (hooks/virtualCursor.ts).
armVirtualCursor(window)
// MAIN's reticle as the threshold where that is known to draw (Blink); the blend everywhere else, WebKit first (lib/reticleEngine.ts).
markReticleEngine()
// A tap on a modal's backdrop only closes it (lib/tapGuard.ts).
installTapGuard(window)
// How many chunks round you your field draws in full: by device: more with a mouse, a touch screen as before (terrain/fieldRing.ts).
setFieldRing(ringFor(touchScreen()))
// How far terrain is drawn as its simplified copy (terrain/farTerrain.ts): ?far=N, the device's kept choice, or its default.
startFarTerrain(touchScreen())
// Real blocks further ahead than aside (terrain/ahead.ts); ?chunks=old as before.
startAhead()
// /link?u=web+cyberspace:<hex>, a link the browser or the installed app handed over (lib/cyberspaceLink.ts):
// the address becomes /C/<hex> in place, before anything reads it, so the app opens exactly as on the /C/ link.
takeCyberspaceLinkRoute()
// The first-arrival tutorial (tutorial/gate.ts): where the page landed,
// ?tutorial=1 or =0 setting this device's switch, and /tutorial turning it on
// and asking for a run (the address goes back to /), before anything draws.
// /tutorial wins over a ?tutorial=0 on the same address: visiting it means on.
noteLanding(location.pathname)
applyTutorialFlag()
applyTutorialRoute()
// ?newcomer=1: this tab plays a newcomer, the tour asked for (newcomer/flag.ts); =0 ends it.
// The newcomer store read its record as the app's modules loaded: read it again for the tab's newcomer, or the stored one again after =0.
if (applyNewcomerFlag() !== null) loadNewcomer()
// ?mode=view or ?mode=region: taken off the address now, applied once the app can (store/arrivalMode.ts).
takeArrivalMode()
// /tv?broadcast=1, the 24/7 stream: no pointer on the page (lib/tv/broadcast.ts).
markBroadcastPage()
// Vercel Web Analytics: page views as coarse routes only, never on the stream (lib/analytics.ts).
startAnalytics({ prod: import.meta.env.PROD, broadcast: isBroadcast, landed: landedPath(), inject })
// Your own objects placed by reference are drawn from your workshop first (store/localObjects.ts).
wireLocalObjects()

/**
 * What the first draw waits for, and what it does not (arkinox, 2026-11-22:
 * "its like 8 seconds til something is painted besides a black screen").
 * index.html has painted the wordmark long before this runs; the first render
 * takes its place.
 *
 * Waited for, because the world draws them: the saved chain (store/useCyberspace.ts
 * chainReadyToDraw: nothing is drawn as the chain until the chain is here) and
 * the record of what you hid, with its door secrets and closed doors
 * (store/hiddenStorage.ts), so no door or hide of yours is drawn wrong first.
 *
 * Not waited for: the workshop's shards (store/workshopStorage.ts). Only the
 * workshop, the bench and a hide being placed read them, all after a tap, and
 * OPEN WORKSHOP waits for the read (useWorkshop openWorkshop). Its read starts
 * when something needs it (workshopStorage needWorkshop: a hotbar slot holding
 * one of your shards, the bag's SHARDS, a picker), or in a quiet moment once
 * the load is over (WORKSHOP_IDLE_AFTER_MS), never in the first seconds where
 * the chain and the relays' catch-up are: on the owner's phone its pages took
 * 0.6 to 1 s of every 5 s there, with the bench closed (2026-12-06). Until it
 * lands, changes are kept and written once it has (workshopStorage `pending`).
 * On /workshop (lib/workshopRoute.ts), which opens it at once, it is waited
 * for as before.
 *
 * A database that does not answer cannot hold the page: past HYDRATE_WAIT_MS
 * the app draws anyway, and each store fills in when its read lands, with any
 * change made meanwhile kept. That wait counts from the start of the page
 * (lib/bootSequence.ts firstDrawWait), so it is never added on top of the kv
 * step's own wait for the same database: it leaves at least
 * CHAIN_DRAW_WAIT_MS for a store that answers.
 */
const HYDRATE_WAIT_MS = 10_000
/**
 * The chain's own part of that wait. A long chain's first read can take far
 * longer (2026-11-30: about a minute for the owner's 20,000 moves, before
 * they were kept compact), and past this the app draws with the chip saying
 * LOADING SAVED CHAIN (store/useCyberspace.ts chainLoad), so the page is never
 * black, nor the chip blank, while it comes.
 */
const CHAIN_DRAW_WAIT_MS = 1_000
/**
 * When nothing has asked for the workshop's shards, they are read this long
 * after the first draw, in the first quiet moment the browser offers (or
 * WORKSHOP_IDLE_WAIT_MS later at the latest): whatever reads them without
 * asking still finds them, only later.
 */
const WORKSHOP_IDLE_AFTER_MS = 45_000
const WORKSHOP_IDLE_WAIT_MS = 15_000

// The boot step, whoever started the read.
void workshopRead().then(() => markBoot('workshop'))
function readWorkshop(): Promise<unknown> {
  return hydrateWorkshop()
}

/** The workshop's read in a quiet moment (WORKSHOP_IDLE_AFTER_MS), unless something asked for it first. */
function readWorkshopWhenQuiet(): void {
  setTimeout(() => {
    const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
    if (typeof idle === 'function') idle(() => void readWorkshop(), { timeout: WORKSHOP_IDLE_WAIT_MS })
    else void readWorkshop()
  }, WORKSHOP_IDLE_AFTER_MS)
}

let drawn = false
function draw(): void {
  if (drawn) return
  drawn = true
  markBoot('draw')
  // From here index.html's preflight never puts its "could not start" page in place of the app.
  preflightPage().__onosendaiDrawn = true
  // From here a tap can ask for the library before its read starts: it starts the read then (workshopStorage workshopReading).
  if (!isWorkshopPath(location.pathname)) expectWorkshopRead()
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      {/* The stream never goes black: it stands by and reloads (hud/TvStandby, lib/tv/standby).
          Anywhere else a render that throws past every inner boundary shows
          its error and RELOAD instead of a black page: a 3D view that cannot
          start on an old iPad, say (README "Browsers"). No CLOSE: it would
          draw the same app again. */}
      {isBroadcast() ? <TvStandby><App /></TvStandby> : <CrashNote where="the app" closable={false}><App /></CrashNote>}
    </React.StrictMode>,
  )
  // The frame after the first render is the one on screen.
  requestAnimationFrame(() => requestAnimationFrame(() => markBoot('painted')))
  if (!isWorkshopPath(location.pathname)) readWorkshopWhenQuiet()
}
/** How long the app waits for the capture's chunk before drawing without it. */
const DIAG_WAIT_MS = 3_000

function boot(): void {
  markBoot('app')
  setTimeout(draw, firstDrawWait(performance.now(), HYDRATE_WAIT_MS, CHAIN_DRAW_WAIT_MS))
  void Promise.allSettled([
    hydrateHidden().finally(() => markBoot('hidden')),
    Promise.race([chainReadyToDraw().finally(() => markBoot('chain')), new Promise<void>((resolve) => setTimeout(resolve, CHAIN_DRAW_WAIT_MS))]),
    ...(isWorkshopPath(location.pathname) ? [readWorkshop()] : []),
  ]).then(draw, draw)
}

/**
 * ?diag=1: the capture for a machine we cannot reach (lib/diag.ts), in before
 * the first render so it sees the contexts made. Otherwise it is never fetched.
 */
let tabStore: Storage | null = null
try { tabStore = sessionStorage } catch { /* refused: on for this load only */ }
// ?nochip=1 and ?nosyncwarn=1 (lib/hudFlags.ts), latched before the first render. The
// rewrites above take out only their own params; the tab's storage covers later ones.
hudFlags()
if (diagWanted(location.search, tabStore)) {
  // A chunk that stalls cannot hold the first render: the capture starts late, and says so.
  let booted = false
  const once = (): void => { if (booted) return; booted = true; boot() }
  setTimeout(once, DIAG_WAIT_MS)
  void import('./lib/diag').then((m) => m.startDiag()).catch((e) => console.warn('[diag]', e)).finally(once)
} else boot()
