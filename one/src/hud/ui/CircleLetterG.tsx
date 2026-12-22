/**
 * CircleLetterG.tsx - lucide's circle-letter-g, for the gravity well (owner, 2026-12-18: "lets use circle-letter-g for
 * the gravity well chip instead of the sparkle icon - the aurora uses sparkle").
 *
 * The icon is newer than the repo's lucide-react (1.34.0), and lucide is not upgraded for one icon, so its SVG is
 * inlined here from lucide-static 1.94.0 (icons/circle-letter-g.svg), drawn as lucide-react draws every icon: a
 * 24 x 24 box, currentColor stroke, round caps and joins, with the same size, color and strokeWidth props.
 *
 * Lucide is ISC licensed: Copyright (c) Lucide Contributors (https://lucide.dev).
 */
import type { SVGProps } from 'react'

export interface CircleLetterGProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string
  color?: string
  strokeWidth?: number | string
}

export function CircleLetterG({ size = 24, color = 'currentColor', strokeWidth = 2, className, ...rest }: CircleLetterGProps): JSX.Element {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`lucide lucide-circle-letter-g${className ? ` ${className}` : ''}`}
      {...rest}
    >
      <path d="M12.5 12H15v2.268a.88.88 0 0 1-.263.65A4 4 0 1 1 12 8h2.5" />
      <circle cx="12" cy="12" r="10" />
    </svg>
  )
}
