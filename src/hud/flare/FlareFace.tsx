/**
 * FlareFace.tsx - a beacon flare's picture for a slot and a bag tile: the
 * canister as it stands in the world (lib/flare/flareModel.ts), dark with a
 * band and a cap in its flare's colour, glowing softly; lit (burning or its
 * work running), a small flame over the cap.
 */

import { flareLook } from '../../lib/flare/flareLook'

export function FlareFace({ block, size = 34, lit = false }: { block: number; size?: number; lit?: boolean }): JSX.Element {
  const c = flareLook(block).color
  return (
    <svg className={`flare-face${lit ? ' is-lit' : ''}`} width={size} height={size} viewBox="0 0 32 32" aria-hidden style={{ ['--flare' as string]: c }}>
      <defs>
        <radialGradient id={`flare-glow-${block}`} cx="50%" cy="30%" r="55%">
          <stop offset="0%" stopColor={c} stopOpacity={lit ? 0.55 : 0.28} />
          <stop offset="100%" stopColor={c} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="32" height="32" fill={`url(#flare-glow-${block})`} />
      <rect x="8" y="26" width="16" height="4" fill="#383d47" />
      <rect x="12" y="10" width="8" height="16" fill="#171a1f" />
      <rect x="12" y="18" width="8" height="4" fill={c} />
      <rect x="12" y="10" width="8" height="4" fill={c} />
      {lit && <path className="flare-face__flame" d="M16 1.5c2.6 3 3.4 5 1.8 7.2-.6.8-1.7 1-2.6.6-1.5-.7-1.9-2.4-1-4 .5-1 1.2-2.2 1.8-3.8z" fill="#fff4d6" />}
    </svg>
  )
}
