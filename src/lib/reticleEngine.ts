/**
 * reticleEngine.ts - which way MAIN's reticle is drawn in this browser (styles.css .terrain-crosshair; review of #1239).
 *
 * Two ways:
 * - the threshold (owner, 2026-12-11: "boost contrast regardless of the underlying color"): backdrop-filter layers cut
 *   by clip paths, pure white or black over a hairline of the other. Rendered and tested here only in Blink (Chromium:
 *   Chrome, Edge, Opera, Brave, Android browsers), over the scene's WebGL canvas;
 * - the blend: white, masked by the cursor's art, mix-blend-mode difference, the colour inversion of what is behind
 *   it. It shipped first, and is what every other engine gets, WebKit (Safari on the Mac, and every browser on an
 *   iPhone or iPad) first of all: WebKit says it knows backdrop-filter, so a CSS @supports cannot tell whether it
 *   really reads a WebGL canvas through a clip path there, and if it did not the aim would go blank on every iPhone.
 *   Gecko (Firefox) gets the blend too until it is checked.
 *
 * The threshold is opted into, never the other way: the page's root gets THRESHOLD_CLASS only when the browser shows
 * it is Blink and shows no sign of WebKit. Blink: `navigator.userAgentData`, which only Chromium has (not Safari, not
 * Firefox, not Chrome on iOS, which is WebKit). WebKit, any one of: `GestureEvent` (Safari's own, Mac and iOS),
 * `webkitConvertPointFromNodeToPage` (old WebKit), the video element's `webkitSetPresentationMode` (Safari's own),
 * `navigator.vendor` starting "Apple" (every browser on iOS), or a user agent of Safari or iOS (iPhone, iPad, iPod,
 * an iPad asking as a Mac with a touch screen, CriOS, FxiOS, EdgiOS). Any doubt gives the blend, which is never blank.
 * Set once, at boot, before the app draws (boot.tsx).
 */

/** The class on the page's root that turns on the threshold reticle (styles.css). */
export const THRESHOLD_CLASS = 'reticle-threshold'

/** What the check reads, so a test can stand in for any browser. */
export interface EngineSigns {
  win: Record<string, unknown>
  nav: { userAgent?: string; vendor?: string; userAgentData?: unknown; maxTouchPoints?: number }
  videoProto?: Record<string, unknown> | null
}

/** Whether the browser shows any sign of WebKit. */
export function looksWebKit({ win, nav, videoProto }: EngineSigns): boolean {
  if ('GestureEvent' in win || 'webkitConvertPointFromNodeToPage' in win) return true
  if (videoProto && 'webkitSetPresentationMode' in videoProto) return true
  if ((nav.vendor ?? '').startsWith('Apple')) return true
  const ua = nav.userAgent ?? ''
  if (/iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/.test(ua)) return true
  // An iPad asks for the desktop site as a Mac, with a touch screen.
  if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return true
  return /AppleWebKit/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg\/|OPR\//.test(ua)
}

/** Whether the threshold reticle is drawn: Blink, and no sign of WebKit. */
export function thresholdReticle(signs: EngineSigns): boolean {
  return !!signs.nav.userAgentData && !looksWebKit(signs)
}

/** The page's own signs. */
function pageSigns(): EngineSigns | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null
  const video = (window as unknown as { HTMLVideoElement?: { prototype: Record<string, unknown> } }).HTMLVideoElement
  return { win: window as unknown as Record<string, unknown>, nav: navigator as unknown as EngineSigns['nav'], videoProto: video?.prototype ?? null }
}

/** Mark the page's root for the threshold reticle where it is drawn; anything that goes wrong leaves the blend. */
export function markReticleEngine(): boolean {
  try {
    const signs = pageSigns()
    const on = !!signs && thresholdReticle(signs)
    document.documentElement.classList.toggle(THRESHOLD_CLASS, on)
    return on
  } catch {
    return false
  }
}
