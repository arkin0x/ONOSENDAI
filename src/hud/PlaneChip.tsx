/**
 * PlaneChip.tsx: D-SPACE | I-SPACE, always under the compass (owner, 2026-11-29:
 * "can we get an I-Space/D-Space toggle persistently under the compass?").
 *
 * Two cells, the plane on show lit. A tap on the dark cell flips the plane, the same
 * as the view menu's button and the P key (hooks/usePlaneToggle). It shows
 * wherever the compass shows and is hidden with it.
 */
import { usePlaneToggle } from '../hooks/usePlaneToggle'

export function PlaneChip({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const { plane, toggle } = usePlaneToggle()
  if (hidden) return null
  const press = (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    toggle()
  }
  return (
    <div className="planechip" role="group" aria-label="Plane">
      {([[0, 'D-SPACE'], [1, 'I-SPACE']] as const).map(([p, label]) => (
        <button
          key={p}
          type="button"
          className={`planechip__cell${plane === p ? ' is-on' : ''}`}
          aria-pressed={plane === p}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={plane === p ? (e) => { e.preventDefault(); e.stopPropagation() } : press}
        >{label}</button>
      ))}
    </div>
  )
}
