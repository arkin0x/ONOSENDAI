/**
 * BitReadout.tsx: what the pending move costs, drawn as a shape instead of a
 * number.
 *
 * Every other cost readout in this HUD is a figure you have to take on trust.
 * This one shows the reason: twenty bits of the avatar's coordinate, the same
 * twenty bits of the target's, and their XOR, per axis. The leading run of
 * zeroes is the prefix the two share, the highest set bit is the wall being
 * crossed, and h is that bit's index plus one. Nudge the target one gibson
 * across a power of two and you watch the wall jump up the column while the
 * distance on screen does not change at all.
 *
 * It rides on the scene rather than sitting in a panel, because it is an
 * instrument you read while driving, not a fact you look up. That is also why
 * it survives the hamburger: hiding the panels to see the space should not take
 * away the one readout that explains what the space costs.
 *
 * Columns follow the screen axes, so the first column is the one W and D drive,
 * but each is labelled with its cyberspace letter because turning the world (the
 * arrow keys, the compass's ROT arrows) reshuffles that order. Whether those columns sit side by side or stack is a question of
 * room, so the stylesheet owns it; the markup is the same either way.
 *
 * Its own heading is the button that folds it away, the way tapping the compass
 * is what opens the view menu. A separate chip elsewhere would be one more thing
 * floating on the scene, and it would have to explain which block it belonged to.
 * It is dressed as the same chip as CONTROLS, because it is the same kind of
 * thing: a floating handle that brings an instrument back.
 */

import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { setStatusPanel, usePanelTop, useStatusPanel, useStatusPanelOpen } from './statusPanels'
import { WINDOW_BITS, xorReadout } from '../lib/bits'
import { useCyberspace } from '../store/useCyberspace'
import { useEscape } from '../hooks/useEscape'

/** The row labels, which double as the palette hook for each row's tone. */
type Tone = 'pos' | 'trg' | 'xor'

/** An out-of-frame marker: one cell wide always, lit only when it means something. */
function Slot({ on = false }: { on?: boolean }): JSX.Element {
  return <span className={on ? 'bits__edge bits__edge--set' : 'bits__edge'}>{'…'}</span>
}

/**
 * One line of a column.
 *
 * Both out-of-frame slots are rendered on every row, not just the XOR row, so
 * that lighting one up cannot shift the bits sideways: a column you cannot read
 * straight down is worse than no column. The row label is drawn per column and
 * hidden by CSS wherever the columns sit abreast, which is what lets the same
 * markup stack on a phone, where each column needs its own labels back.
 */
function Row({
  tone,
  bits,
  above = false,
  below = false,
}: {
  tone: Tone
  bits: JSX.Element | string
  above?: boolean
  below?: boolean
}): JSX.Element {
  return (
    <div className={`bits__row--${tone}`}>
      <span className="bits__key">{`${tone} `}</span>
      <Slot on={above} />
      {bits}
      <Slot on={below} />
    </div>
  )
}

/** The WINDOW_BITS-wide binary string as right-padded hex, MSB first. */
function toHex(binary: string): string {
  const width = Math.ceil(binary.length / 4)
  return (parseInt(binary || '0', 2) >>> 0).toString(16).padStart(width, '0')
}

export function BitReadout(): JSX.Element {
  // Open by default: it is the readout that explains what everything else on
  // screen costs, so it has to be seen before anyone would think to dismiss it.
  // Closed by default: screen space in the instrument stack is contested,
  // and the readout is a thing you open when you want it, not a landlord.
  // One panel open at a time (hud/statusPanels.ts): opening the grid closes the CHAIN explorer, who is here, NEARBY...
  const open = useStatusPanelOpen('bits')
  const panelTop = usePanelTop()
  const setOpen = (next: boolean | ((was: boolean) => boolean)): void => {
    setStatusPanel('bits', typeof next === 'function' ? next(useStatusPanel.getState().open === 'bits') : next)
  }
  // Unmounted (XOR BITS turned off, a mode without it), the grid is closed, as it was when it lived here.
  useEffect(() => () => setStatusPanel('bits', false), [])
  // The open grid is a chip on the Escape stack (arkinox, 2026-10-01).
  useEscape('chip', open, () => setOpen(false))
  // The window can be read as binary, where the wall is a shape, or as hex,
  // where it is compact. Tapping the open grid flips between them.
  const [hex, setHex] = useState(false)
  const scaleExp = useCyberspace((s) => s.scaleExp)

  return (
    <div className="bits">
      {/* The HUD plate (styles.css .hudplate), the status row's chip size: the plate is the whole 44px tap area. */}
      <button
        className={`bits__toggle${open ? ' is-open' : ''}`}
        onContextMenu={(e) => e.preventDefault()}
        /* pointerdown, swallowed, which is how the controls chip does it: a tap
           here must not also reach the canvas and toggle the pad. */
        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v) }}
        aria-label={open ? 'Hide XOR readout' : 'Show XOR readout'}
        aria-pressed={open}
      >
        <span className="bits__plate hudplate chamfered">XOR {hex ? 'HEX' : 'BITS'}{open ? ` ${scaleExp}..${scaleExp + WINDOW_BITS - 1}` : ''}</span>
      </button>

      {/* Laid over what is under it (styles.css .hudpanel), capped above the bottom controls: nothing moves as it opens. */}
      {open && (
        <div
          ref={panelTop}
          className="bits__grid hudplate hudpanel chamfered"
          title={hex ? 'Tap for binary' : 'Tap for hex'}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setHex((v) => !v) }}
        >
          <BitColumns hex={hex} scaleExp={scaleExp} />
        </div>
      )}
    </div>
  )
}

/**
 * The opened grid's columns. Only mounted while the readout is open, so the closed chip never follows the cursor at
 * all. At the head and in VIEW: you and the cursor (VIEW's own, wherever it is; store readoutPair, owner item 66,
 * 2026-12-11). In history: the hop into the action shown, so scrubbing the chain reads each crossing's cost off the
 * bits. The store changes many times a frame while flying, so the pair is read as its six coordinates, compared one by
 * one: this draws again only when a coordinate or the axes change, and the columns are worked out only then.
 */
function BitColumns({ hex, scaleExp }: { hex: boolean; scaleExp: number }): JSX.Element {
  const [fx, fy, fz, tx, ty, tz] = useCyberspace(useShallow((s) => {
    const [from, to] = s.readoutPair()
    return [from.x, from.y, from.z, to.x, to.y, to.z]
  }))
  const axes = useCyberspace((s) => s.axes())
  const columns = useMemo(
    () => xorReadout({ x: fx, y: fy, z: fz }, { x: tx, y: ty, z: tz }, axes, scaleExp),
    [fx, fy, fz, tx, ty, tz, axes, scaleExp],
  )
  return (
    <>
      {columns.map((c) => (
        <div className="bits__col" key={c.axis}>
          {/* The heading carries the same two lead-ins as the rows below it,
              empty, so the axis letter sits over its own first bit instead
              of floating a cell to the left of the column. */}
          <div className="bits__head">
            <span className="bits__key">{'    '}</span>
            {!hex && <Slot />}
            {c.axis.toUpperCase()} h={c.height}
          </div>
          {hex ? (
            <>
              <div className="bits__row--pos"><span className="bits__key">{'pos '}</span>{toHex(c.avatar)}</div>
              <div className="bits__row--trg"><span className="bits__key">{'trg '}</span>{toHex(c.cursor)}</div>
              <div className="bits__row--xor"><span className="bits__key">{'xor '}</span>{toHex(c.xor)}</div>
            </>
          ) : (
            <>
              <Row tone="pos" bits={c.avatar} />
              <Row tone="trg" bits={c.cursor} />
              <Row
                tone="xor"
                above={c.hiddenAbove}
                below={c.hiddenBelow}
                bits={
                  <>
                    <span className="bits__matched">{c.matched}</span>
                    <span className="bits__wall">{c.wall}</span>
                    {c.rest}
                  </>
                }
              />
            </>
          )}
        </div>
      ))}
    </>
  )
}
