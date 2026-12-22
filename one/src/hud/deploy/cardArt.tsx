/**
 * cardArt.tsx - the deploy cards' small animations, one SVG component a card,
 * drawn from the approved design's SVGs (owner, 2026-11-30: "a small cheap
 * (size wise) animated gif or animated svg that visually demonstrates what
 * the setting does"). Each one's motion is in cardArt.css under
 * .dcart--<name>, its class names prefixed dc-; under reduced motion each
 * holds a still frame that still says what the card does. Decorative: the
 * card's own name and value say it in words. Nothing here is fetched.
 * FADE START, TRIGGER ZONE and FADE END draw their spheres in the rings'
 * own blue and red (lib/palette FADE_START, FADE_END), as the scene does.
 */

import type { ComponentType } from 'react'
import { FADE_END, FADE_START } from '../../lib/palette'

function ArtBag(): JSX.Element {
  return <svg className="dcart dcart--bag" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><clipPath id="dc-bag-k"><path d="M42 34 C30 40 17 55 19 70 C21 82 33 87 48 87 C63 87 75 82 77 70 C79 55 66 40 54 34 Z" /></clipPath><g clipPath="url(#dc-bag-k)"><rect className="dc-f" x="14" y="52" width="68" height="36" fill="#52e39f" fillOpacity=".35" stroke="none" /></g><g stroke="#00e5ff" strokeWidth="2"><path d="M42 34 C30 40 17 55 19 70 C21 82 33 87 48 87 C63 87 75 82 77 70 C79 55 66 40 54 34 Z" /><path d="M42 34 L37 23 Q42 27 44.5 22 Q48 27 51.5 22 Q54 27 59 23 L54 34" /><path d="M39 34 H57" strokeWidth="3.2" /><path d="M55 35 q6 4 7 10 M53 35 q2 6 0 11" stroke="#ffffff" strokeWidth="1.5" /><path d="M43 40 Q35 52 33 66 M53 40 Q61 52 63 66" stroke="#5b7d8f" strokeWidth="1.2" /></g></svg>
}

function ArtContents(): JSX.Element {
  return <svg className="dcart dcart--contents" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><g transform="translate(9.6 22) scale(.8)" stroke="#00e5ff" strokeWidth="2.5"><path d="M42 34 C30 40 17 55 19 70 C21 82 33 87 48 87 C63 87 75 82 77 70 C79 55 66 40 54 34 Z" /><path d="M42 34 L37 23 Q42 27 44.5 22 Q48 27 51.5 22 Q54 27 59 23 L54 34" /><path d="M39 34 H57" strokeWidth="4.0" /><path d="M55 35 q6 4 7 10 M53 35 q2 6 0 11" stroke="#ffffff" strokeWidth="1.875" /><path d="M43 40 Q35 52 33 66 M53 40 Q61 52 63 66" stroke="#5b7d8f" strokeWidth="1.5" /></g><g className="dc-u dc-u1" stroke="#52e39f" strokeWidth="2"><rect x="22" y="14" width="12" height="12" /></g><g className="dc-u dc-u2" stroke="#ffffff" strokeWidth="2"><rect x="41" y="14" width="14" height="10" /><path d="M41 14 l7 6 7 -6" /></g><g className="dc-u dc-u3" stroke="#ffb020" strokeWidth="2"><circle cx="68" cy="25" r="4" /><path d="M68 21 V9 M68 10 h4 M68 14 h3" /></g></svg>
}

function ArtEarth(): JSX.Element {
  return <svg className="dcart dcart--earth" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M-10 96 A70 70 0 0 1 106 96" stroke="#00e5ff" /><path d="M48 66 V78" stroke="#5b7d8f" strokeDasharray="2 3" /><g className="dc-m"><path d="M40 40 H56 V64 H40 Z" stroke="#52e39f" strokeWidth="2" /><path d="M44 46 H52" stroke="#52e39f" /></g></svg>
}

function ArtFadeEnd(): JSX.Element {
  return <svg className="dcart dcart--fade-end" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M42 44 h5 l6 -5 v18 l-6 -5 h-5 Z" stroke="#ffffff" strokeWidth="2" /><circle cx="48" cy="48" r="16" stroke={FADE_START} strokeOpacity=".7" strokeWidth="1.5" fill={FADE_START} fillOpacity=".1" /><circle className="dc-out" cx="48" cy="48" r="36" stroke={FADE_END} strokeWidth="2" strokeDasharray="3 4" /><path className="dc-wv" d="M60 40 a10 10 0 0 1 0 16 M66 34 a18 18 0 0 1 0 28" stroke="#00e5ff" /></svg>
}

function ArtFadeStart(): JSX.Element {
  return <svg className="dcart dcart--fade-start" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M42 44 h5 l6 -5 v18 l-6 -5 h-5 Z" stroke="#ffffff" strokeWidth="2" /><circle className="dc-in" cx="48" cy="48" r="18" stroke={FADE_START} strokeWidth="2" fill={FADE_START} fillOpacity=".14" /><circle cx="48" cy="48" r="40" stroke={FADE_END} strokeOpacity=".55" strokeDasharray="3 4" /></svg>
}

function ArtHeight(): JSX.Element {
  return <svg className="dcart dcart--height" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect className="dc-r dc-r1" x="40" y="40" width="16" height="16" stroke="#00e5ff" /><rect className="dc-r dc-r2" x="32" y="32" width="32" height="32" stroke="#00e5ff" /><rect className="dc-r dc-r3" x="16" y="16" width="64" height="64" stroke="#00e5ff" /><rect className="dc-fill" x="16" y="16" width="64" height="64" fill="#00e5ff" stroke="none" /><circle cx="48" cy="48" r="3" fill="#52e39f" stroke="none" /><circle className="dc-ping" cx="48" cy="48" r="3" stroke="#52e39f" /></svg>
}

function ArtHeighthint(): JSX.Element {
  return <svg className="dcart dcart--heighthint" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><g transform="translate(-2 18) scale(.8)" stroke="#00e5ff" strokeWidth="2.5"><path d="M42 34 C30 40 17 55 19 70 C21 82 33 87 48 87 C63 87 75 82 77 70 C79 55 66 40 54 34 Z" /><path d="M42 34 L37 23 Q42 27 44.5 22 Q48 27 51.5 22 Q54 27 59 23 L54 34" /><path d="M39 34 H57" strokeWidth="4.0" /><path d="M55 35 q6 4 7 10 M53 35 q2 6 0 11" stroke="#ffffff" strokeWidth="1.875" /><path d="M43 40 Q35 52 33 66 M53 40 Q61 52 63 66" stroke="#5b7d8f" strokeWidth="1.5" /></g><g className="dc-tg"><path d="M44 45 Q50 30 52 23" stroke="#ffffff" strokeWidth="1.2" /><path d="M58 14 H84 V32 H58 L52 23 Z" stroke="#ffffff" strokeWidth="2" /><text x="70" y="27" fontFamily="monospace" fontSize="11" fontWeight="700" fill="#ffffff" stroke="none" textAnchor="middle">H</text></g></svg>
}

function ArtLivelink(): JSX.Element {
  return <svg className="dcart dcart--livelink" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect className="dc-a" x="10" y="34" width="26" height="26" stroke="#00e5ff" strokeWidth="2" /><rect className="dc-b" x="60" y="34" width="26" height="26" stroke="#00e5ff" strokeWidth="2" /><path d="M38 47 H58" stroke="#5b7d8f" strokeDasharray="3 3" className="dc-ln" /></svg>
}

function ArtModel(): JSX.Element {
  return <svg className="dcart dcart--model" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><g className="dc-k dc-k1"><path d="M28 70 V40 H68 V70" stroke="#52e39f" strokeWidth="2" /><path d="M28 70 H68" stroke="#52e39f" /></g><g className="dc-k dc-k2"><path d="M36 74 V22 H60 V74" stroke="#52e39f" strokeWidth="2" /><circle cx="55" cy="50" r="2" fill="#52e39f" stroke="none" /></g><g className="dc-k dc-k3"><path d="M20 74 V30 L48 16 L76 30 V74" stroke="#52e39f" strokeWidth="2" /><path d="M38 74 V48 H58 V74" stroke="#52e39f" /></g><path d="M12 76 H84" stroke="#5b7d8f" /></svg>
}

function ArtMoney(): JSX.Element {
  return <svg className="dcart dcart--money" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><g transform="translate(9.6 24) scale(.8)" stroke="#00e5ff" strokeWidth="2.5"><path d="M42 34 C30 40 17 55 19 70 C21 82 33 87 48 87 C63 87 75 82 77 70 C79 55 66 40 54 34 Z" /><path d="M42 34 L37 23 Q42 27 44.5 22 Q48 27 51.5 22 Q54 27 59 23 L54 34" /><path d="M39 34 H57" strokeWidth="4.0" /><path d="M55 35 q6 4 7 10 M53 35 q2 6 0 11" stroke="#ffffff" strokeWidth="1.875" /><path d="M43 40 Q35 52 33 66 M53 40 Q61 52 63 66" stroke="#5b7d8f" strokeWidth="1.5" /></g><g className="dc-c" stroke="#ffb020"><circle cx="48" cy="24" r="13" strokeWidth="2" /><path d="M44.5 17 V31 M44.5 17.5 H50 a3.2 3.2 0 0 1 0 6.4 H44.5 M44.5 23.9 H51 a3.4 3.4 0 0 1 0 6.8 H44.5 M46.5 14.5 v3 M49.5 14.5 v3 M46.5 30.7 v3 M49.5 30.7 v3" strokeWidth="1.7" /></g><path className="dc-gl" d="M66 8 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 Z" fill="#ffffff" stroke="none" /></svg>
}

function ArtPlayStart(): JSX.Element {
  return <svg className="dcart dcart--play-start" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><circle cx="48" cy="48" r="20" stroke="#00e5ff" strokeWidth="2" /><path d="M43 39 L58 48 L43 57 Z" stroke="#ffffff" strokeWidth="2" /><circle className="dc-r" cx="48" cy="48" r="20" stroke="#00e5ff" /></svg>
}

function ArtPortal(): JSX.Element {
  return <svg className="dcart dcart--portal" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect x="12" y="30" width="22" height="36" stroke="#ff4fc3" strokeWidth="2" /><rect className="dc-glow" x="15" y="33" width="16" height="30" fill="#00e5ff" stroke="none" /><path className="dc-beam" d="M34 48 H74" stroke="#00e5ff" strokeWidth="2" strokeDasharray="6 5" /><g stroke="#ffffff" strokeWidth="2"><circle cx="80" cy="48" r="7" /><path d="M80 36 V42 M80 54 V60 M68 48 H74 M86 48 H92" /></g></svg>
}

function ArtPortalname(): JSX.Element {
  return <svg className="dcart dcart--portalname" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect x="34" y="40" width="28" height="40" stroke="#ff4fc3" strokeWidth="2" /><path d="M22 18 H74 V32 H22 Z" stroke="#00e5ff" /><rect className="dc-t" x="27" y="23" width="0" height="4" fill="#ffffff" stroke="none" /><path className="dc-caret" d="M28 21 V29" stroke="#ffffff" /></svg>
}

function ArtRepeat(): JSX.Element {
  return <svg className="dcart dcart--repeat" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M24 40 A24 24 0 0 1 72 40" stroke="#00e5ff" strokeWidth="2" /><path d="M72 56 A24 24 0 0 1 24 56" stroke="#00e5ff" strokeWidth="2" /><path d="M66 34 L72 40 L78 34 M30 62 L24 56 L18 62" stroke="#00e5ff" strokeWidth="2" /><circle className="dc-dot" cx="24" cy="48" r="4" fill="#ffffff" stroke="none" /></svg>
}

function ArtRiddle(): JSX.Element {
  return <svg className="dcart dcart--riddle" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M14 18 H82 V64 H46 L32 78 V64 H14 Z" stroke="#00e5ff" strokeWidth="2" /><rect className="dc-l1" x="22" y="28" width="44" height="3" fill="#ffffff" stroke="none" /><rect className="dc-l2" x="22" y="38" width="52" height="3" fill="#ffffff" stroke="none" /><rect className="dc-l3" x="22" y="48" width="28" height="3" fill="#ffffff" stroke="none" /></svg>
}

function ArtRoomIn(): JSX.Element {
  return <svg className="dcart dcart--room-in" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><g stroke="#ff3b4e"><path d="M48,28 L74,41.0 L48,54 L22,41.0 Z" /><path d="M22,41.0 L48,54 L48,80 L22,67.0 Z" /><path d="M74,41.0 L48,54 L48,80 L74,67.0 Z" /></g><g className="dc-i"><path d="M44 0 h8 v8 h-8 Z" stroke="#52e39f" strokeWidth="2" /></g><g className="dc-lk" stroke="#ff3b4e" strokeWidth="2"><rect x="72" y="14" width="13" height="10" /><path d="M75 14 v-3.5 a3.5 3.5 0 0 1 7 0 V14" /></g></svg>
}

function ArtRoomOut(): JSX.Element {
  return <svg className="dcart dcart--room-out" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><g stroke="#ff3b4e"><path d="M38,32 L60,43.0 L38,54 L16,43.0 Z" /><path d="M16,43.0 L38,54 L38,76 L16,65.0 Z" /><path d="M60,43.0 L38,54 L38,76 L60,65.0 Z" /></g><g className="dc-i"><path d="M74 62 h8 v8 h-8 Z" stroke="#52e39f" strokeWidth="2" /></g><path d="M64 71 H92" stroke="#5b7d8f" /><path className="dc-u" d="M58 50 H70 M66 46 L70 50 L66 54" stroke="#ffffff" strokeWidth="2" /></svg>
}

function ArtRoomsize(): JSX.Element {
  return <svg className="dcart dcart--roomsize" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><g className="dc-cu"><g stroke="#ff3b4e"><path d="M54,22 L80,35.0 L54,48 L28,35.0 Z" /><path d="M28,35.0 L54,48 L54,74 L28,61.0 Z" /><path d="M80,35.0 L54,48 L54,74 L80,61.0 Z" /></g></g><path d="M37 65.5 V53.5 L45 57.5 V69.5" stroke="#52e39f" strokeWidth="2" /></svg>
}

function ArtScale(): JSX.Element {
  return <svg className="dcart dcart--scale" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M14 82 H82" stroke="#5b7d8f" /><path d="M14 78v8M30 78v8M46 78v8M62 78v8M78 78v8" stroke="#5b7d8f" /><g className="dc-obj"><g stroke="#52e39f"><path d="M48,37 L65,45.5 L48,54 L31,45.5 Z" /><path d="M31,45.5 L48,54 L48,71 L31,62.5 Z" /><path d="M65,45.5 L48,54 L48,71 L65,62.5 Z" /></g></g></svg>
}

function ArtSectorhint(): JSX.Element {
  return <svg className="dcart dcart--sectorhint" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><circle cx="14.0" cy="14.0" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="14.0" cy="25.3" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="14.0" cy="36.6" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="14.0" cy="47.900000000000006" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="14.0" cy="59.2" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="14.0" cy="70.5" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="14.0" cy="81.80000000000001" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="25.3" cy="14.0" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="25.3" cy="25.3" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="25.3" cy="36.6" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="25.3" cy="47.900000000000006" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="25.3" cy="59.2" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="25.3" cy="70.5" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="25.3" cy="81.80000000000001" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="36.6" cy="14.0" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="36.6" cy="25.3" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="36.6" cy="36.6" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="36.6" cy="47.900000000000006" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="36.6" cy="59.2" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="36.6" cy="70.5" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="36.6" cy="81.80000000000001" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="47.900000000000006" cy="14.0" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="47.900000000000006" cy="25.3" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="47.900000000000006" cy="36.6" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="47.900000000000006" cy="47.900000000000006" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="47.900000000000006" cy="59.2" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="47.900000000000006" cy="70.5" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="47.900000000000006" cy="81.80000000000001" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="59.2" cy="14.0" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="59.2" cy="25.3" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="59.2" cy="36.6" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="59.2" cy="47.900000000000006" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="59.2" cy="59.2" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="59.2" cy="70.5" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="59.2" cy="81.80000000000001" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="70.5" cy="14.0" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="70.5" cy="25.3" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="70.5" cy="36.6" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="70.5" cy="47.900000000000006" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="70.5" cy="59.2" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="70.5" cy="70.5" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="70.5" cy="81.80000000000001" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="81.80000000000001" cy="14.0" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="81.80000000000001" cy="25.3" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="81.80000000000001" cy="36.6" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="81.80000000000001" cy="47.900000000000006" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="81.80000000000001" cy="59.2" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="81.80000000000001" cy="70.5" r="1.2" fill="#5b7d8f" stroke="none" /><circle cx="81.80000000000001" cy="81.80000000000001" r="1.2" fill="#5b7d8f" stroke="none" /><rect className="dc-z" x="12" y="12" width="72" height="72" stroke="#00e5ff" strokeWidth="2" /></svg>
}

function ArtSpin(): JSX.Element {
  return <svg className="dcart dcart--spin" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><circle cx="48" cy="48" r="34" stroke="#5b7d8f" /><path d="M48 10 V18" stroke="#ffffff" strokeWidth="2" /><text x="48" y="9" fontFamily="monospace" fontSize="8" fill="#ffffff" stroke="none" textAnchor="middle">N</text><g className="dc-s"><path d="M48 26 L58 62 L48 54 L38 62 Z" stroke="#52e39f" strokeWidth="2" /></g></svg>
}

function ArtStep(): JSX.Element {
  return <svg className="dcart dcart--step" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><circle cx="18" cy="18" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="18" cy="30" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="18" cy="42" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="18" cy="54" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="18" cy="66" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="18" cy="78" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="30" cy="18" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="30" cy="30" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="30" cy="42" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="30" cy="54" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="30" cy="66" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="30" cy="78" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="42" cy="18" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="42" cy="30" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="42" cy="42" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="42" cy="54" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="42" cy="66" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="42" cy="78" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="54" cy="18" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="54" cy="30" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="54" cy="42" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="54" cy="54" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="54" cy="66" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="54" cy="78" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="66" cy="18" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="66" cy="30" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="66" cy="42" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="66" cy="54" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="66" cy="66" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="66" cy="78" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="78" cy="18" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="78" cy="30" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="78" cy="42" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="78" cy="54" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="78" cy="66" r="0.9" fill="#5b7d8f" stroke="none" /><circle cx="78" cy="78" r="0.9" fill="#5b7d8f" stroke="none" /><rect className="dc-big" x="12" y="36" width="24" height="24" stroke="#52e39f" strokeWidth="2" /><rect className="dc-small" x="18" y="66" width="12" height="12" stroke="#00e5ff" strokeWidth="2" /></svg>
}

function ArtTrigger(): JSX.Element {
  return <svg className="dcart dcart--trigger" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M42 44 h5 l6 -5 v18 l-6 -5 h-5 Z" stroke="#ffffff" strokeWidth="2" /><circle className="dc-z" cx="48" cy="48" r="24" stroke={FADE_START} strokeWidth="2" /><g className="dc-p" stroke="#ffffff"><circle cx="8" cy="80" r="3" /></g></svg>
}

function ArtTurn(): JSX.Element {
  return <svg className="dcart dcart--turn" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><circle cx="48" cy="48" r="30" stroke="#5b7d8f" strokeDasharray="2 4" /><g className="dc-l"><path d="M40 28 H52 V56 H64 V68 H40 Z" stroke="#52e39f" strokeWidth="2" /></g><path className="dc-arc" d="M78 48 A30 30 0 0 1 48 78" stroke="#00e5ff" strokeWidth="2" /><path d="M52 74 L48 78 L52 82" stroke="#00e5ff" strokeWidth="2" className="dc-arc" /></svg>
}

function ArtWalkAll(): JSX.Element {
  return <svg className="dcart dcart--walk-all" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect x="54" y="24" width="10" height="50" stroke="#52e39f" strokeWidth="2" /><path d="M8 72 H88" stroke="#5b7d8f" /><g className="dc-w" stroke="#ffffff" strokeWidth="2"><circle cx="20" cy="40" r="4" /><path d="M20 44 V58 M20 58 L15 70 M20 58 L25 70 M14 50 H26" /></g><path className="dc-hit" d="M50 40 l-6 -4 M50 48 h-7 M50 56 l-6 4" stroke="#ffb020" strokeWidth="2" /></svg>
}

function ArtWalkOff(): JSX.Element {
  return <svg className="dcart dcart--walk-off" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path d="M56 24 V74" stroke="#52e39f" strokeDasharray="3 4" /><path d="M8 72 H88" stroke="#5b7d8f" /><g className="dc-w" stroke="#ffffff" strokeWidth="2"><circle cx="20" cy="40" r="4" /><path d="M20 44 V58 M20 58 L15 70 M20 58 L25 70 M14 50 H26" /></g></svg>
}

function ArtWalkOpaque(): JSX.Element {
  return <svg className="dcart dcart--walk-opaque" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect x="40" y="24" width="8" height="50" stroke="#52e39f" strokeWidth="2" fill="#52e39f" fillOpacity=".35" /><rect x="66" y="24" width="8" height="50" stroke="#00e5ff" strokeDasharray="2 3" /><path d="M8 72 H88" stroke="#5b7d8f" /><g className="dc-w" stroke="#ffffff" strokeWidth="2"><circle cx="20" cy="40" r="4" /><path d="M20 44 V58 M20 58 L15 70 M20 58 L25 70 M14 50 H26" /></g></svg>
}

function ArtWalkonly(): JSX.Element {
  return <svg className="dcart dcart--walkonly" viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true" focusable="false"><path className="dc-eye" d="M14 48 Q48 20 82 48 Q48 76 14 48 Z" stroke="#ffffff" strokeWidth="2" /><circle cx="48" cy="48" r="8" stroke="#00e5ff" strokeWidth="2" /><g className="dc-n dc-n1" fill="#00e5ff" stroke="#00e5ff" strokeWidth="1.6"><ellipse cx="60" cy="22" rx="3.4" ry="2.5" transform="rotate(-20 60 22)" stroke="none" /><ellipse cx="72" cy="19" rx="3.4" ry="2.5" transform="rotate(-20 72 19)" stroke="none" /><path d="M63 21.5 V9 L75 6 V18.5" fill="none" /><path d="M63 9 L75 6" strokeWidth="3" /></g><g className="dc-n dc-n2" fill="#00e5ff" stroke="#00e5ff" strokeWidth="1.6"><ellipse cx="24" cy="24" rx="3" ry="2.2" transform="rotate(-20 24 24)" stroke="none" /><path d="M26.8 23.5 V12 q1 4 6 6" fill="none" /></g><g className="dc-n dc-n3" fill="#00e5ff" stroke="#00e5ff" strokeWidth="1.6"><ellipse cx="62" cy="84" rx="3.4" ry="2.5" transform="rotate(-20 62 84)" stroke="none" /><path d="M65 83.5 V71 q1 4 6 6" fill="none" /></g></svg>
}

/** Every card animation, by name. */
export const CARD_ART = {
  'bag': ArtBag,
  'contents': ArtContents,
  'earth': ArtEarth,
  'fade-end': ArtFadeEnd,
  'fade-start': ArtFadeStart,
  'height': ArtHeight,
  'heighthint': ArtHeighthint,
  'livelink': ArtLivelink,
  'model': ArtModel,
  'money': ArtMoney,
  'play-start': ArtPlayStart,
  'portal': ArtPortal,
  'portalname': ArtPortalname,
  'repeat': ArtRepeat,
  'riddle': ArtRiddle,
  'room-in': ArtRoomIn,
  'room-out': ArtRoomOut,
  'roomsize': ArtRoomsize,
  'scale': ArtScale,
  'sectorhint': ArtSectorhint,
  'spin': ArtSpin,
  'step': ArtStep,
  'trigger': ArtTrigger,
  'turn': ArtTurn,
  'walk-all': ArtWalkAll,
  'walk-off': ArtWalkOff,
  'walk-opaque': ArtWalkOpaque,
  'walkonly': ArtWalkonly,
} satisfies Record<string, ComponentType>

/** A card animation's name. */
export type ArtName = keyof typeof CARD_ART
