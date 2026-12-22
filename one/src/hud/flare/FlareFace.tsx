/**
 * FlareFace.tsx - a beacon flare's picture for a slot and a bag tile: the
 * stick as it stands in the world (lib/flare/flareModel.ts), dark with a
 * strip up its front and a striker cap in its flare's colour, a white-hot
 * tip, glowing softly; lit (burning or its work running), a small flame on
 * the cap.
 */

import { flareLook } from '../../lib/flare/flareLook'

export function FlareFace({ block, size = 34, lit = false }: { block: number; size?: number; lit?: boolean }): JSX.Element {
  const c = flareLook(block).color
  return (
    <svg className={`flare-face${lit ? ' is-lit' : ''}`} width={size} height={size} viewBox="0 0 32 32" aria-hidden style={{ ['--flare' as string]: c }}>
      <defs>
        <radialGradient id={`flare-glow-${block}`} cx="50%" cy="22%" r="55%">
          <stop offset="0%" stopColor={c} stopOpacity={lit ? 0.55 : 0.28} />
          <stop offset="100%" stopColor={c} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="32" height="32" fill={`url(#flare-glow-${block})`} />
      <path className="flare-face__foot" d="M12 28h8l1.5-1.5H10.5z" fill="#383d47" />
      <rect className="flare-face__body" x="13" y="8.5" width="6" height="18" fill="#171a1f" />
      <rect className="flare-face__strip" x="15.2" y="10.5" width="1.6" height="14" fill={c} />
      <path className="flare-face__collar" d="M12 8.5h8l-1-1.5h-6z" fill="#4a505c" />
      <path className="flare-face__cap" d="M13.5 7h5V4.5l-1-1h-3l-1 1z" fill={c} />
      <rect className="flare-face__tip" x="15.2" y="2.4" width="1.6" height="1.2" fill="#fff" />
      {lit && <path className="flare-face__flame" d="M16 0.3c1.3 1.5 1.7 2.5.9 3.6-.3.4-.85.5-1.3.3-.75-.35-.95-1.2-.5-2 .25-.5.6-1.1.9-1.9z" fill="#fff4d6" />}
    </svg>
  )
}
