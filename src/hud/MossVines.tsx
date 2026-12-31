/**
 * MossVines.tsx - Mossweave has you: fine green vines grow round the edge of the GRAVITY button (the owner, after his
 * phone test: "little green vines growing around the edge of the gravity button in a brief animation. the vines stay
 * while youre caught"), and pull back when it lets go. Laid over the button, inside its own shape, under its word:
 * nothing moves and no word is added. The geometry is lib/materials/mossVinePath.ts, for the button's own size; the
 * growing is styles.css (.mossvines), about 0.6 s, and with reduced motion they are simply there.
 *
 * Kept in the button whether or not it has you (walls and ceilings on, lib/materials/mossWalls.ts): `on` only says
 * which way the vines are going, so letting go is seen too.
 */
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { leafPath, vineAround } from '../lib/materials/mossVinePath'

/** The size drawn for before the button has been measured (and where nothing measures: a test). */
const ROUND: [number, number] = [64, 64]
const CHIP: [number, number] = [104, 34]

export function MossVines({ on, round = false }: { on: boolean; round?: boolean }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  const [box, setBox] = useState<[number, number]>(round ? ROUND : CHIP)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = (): void => {
      const w = el.clientWidth, h = el.clientHeight
      if (w > 0 && h > 0) setBox((b) => (b[0] === w && b[1] === h ? b : [w, h]))
    }
    read()
    if (typeof ResizeObserver === 'undefined' || !(el instanceof Element)) return
    const seen = new ResizeObserver(read)
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  const vines = useMemo(() => vineAround(box[0], box[1], round), [box, round])
  return (
    <span ref={ref} className={`mossvines${round ? ' mossvines--round' : ''}${on ? ' is-on' : ''}`} aria-hidden="true">
      <svg viewBox={`0 0 ${box[0]} ${box[1]}`} focusable="false">
        {vines.stems.map((d, i) => <path key={`s${i}`} className="mossvines__stem" d={d} pathLength={1} />)}
        {vines.stems.map((d, i) => <path key={`l${i}`} className="mossvines__stem mossvines__stem--lit" d={d} pathLength={1} />)}
        {vines.leaves.map((l, i) => (
          <g key={`f${i}`} transform={`translate(${l.x.toFixed(2)} ${l.y.toFixed(2)}) rotate(${l.turn.toFixed(1)})`}>
            <path className="mossvines__leaf" d={leafPath(l.size)} style={{ '--at': l.at.toFixed(3) } as CSSProperties} />
          </g>
        ))}
      </svg>
    </span>
  )
}
