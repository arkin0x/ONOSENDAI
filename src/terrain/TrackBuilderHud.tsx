/**
 * TrackBuilderHud.tsx - the track builder's controls (store/trackBuilder.ts; owner, 2027-01-01: "you just pick the
 * piece and you pick whether it's flipped forward or backward, and it defaults to forward, and you just click the
 * pieces together"), on a preview's `?trackbuilder=1` only, in GO.
 *
 * | Part | What |
 * |---|---|
 * | TRACK | a chamfered plate that opens the builder (a new track's kit first); hidden while you ride |
 * | the top plate | the track's name, its pieces and length, whether it closes (near the start), RIDE, and the shared close |
 * | the dock | the groups, the palette (80 px chamfered thumbnails rendered from the real pieces), and FLIP, MIRROR, ROLL (the glass tubes: round the ring, a dial showing how far), UNDO, PLACE, REMOVE, VIEW and the menu |
 * | RECENTER | under the top plate at the right, only while the camera is turned, tilted or zoomed off its default view: back to it |
 * | the sheets | the kit for a new track; the menu (name, new, save, tracks kept on this device, the track as text) |
 *
 * Desktop keys, each printed on its control: 1 to 9 and 0 the palette, Q and E the groups, F flip, M mirror, R roll,
 * Backspace undo, Enter place, Delete remove, V view, C recenter, Escape back. No hint text anywhere: every control is
 * its label, its icon and its key. The scene's drags, pinch and wheel move the camera (scene/trackBuilderCam.ts). While it is up the walking controls and the bar step aside (body.track-building).
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownUp, Check, CircleCheck, ClipboardCopy, Eye, FlipHorizontal2, Link2, LocateFixed, Map as MapIcon, Menu, Plus, Repeat, Save, Spline, Trash2, Undo2, Upload, Flag } from 'lucide-react'
import { trackBuilderOn } from '../lib/track/builder/flag'
import { builderKit, builderKits, GROUPS, KIT_IDS, paletteItem, type GroupId, type KitId } from '../lib/track/builder/kits'
import { FIT, fmtG, stepName, type BuildStep } from '../lib/track/builder/build'
import { READY_MADE, readKept } from '../lib/track/builder/share'
import { fitsHere, paletteKit, trackBuilder, useTrackBuilder } from '../store/trackBuilder'
import { thumbKey, useBuilderThumbs } from '../scene/trackBuilderThumbs'
import { builderRecenter, useBuilderOrbitOff } from '../scene/trackBuilderCam'
import { useShip } from '../store/useShip'
import { ModalClose } from '../hud/ui/ModalClose'
import { rideBuilt } from '../store/trackBuilderRide'
import { placeLap } from './TrackLapHud'
import './trackBuilderHud.css'

const NUM_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']

/** The groups a kit shows (a group with no pieces in it is left out), then CLOSE. */
function groupsOf(kit: KitId): Array<GroupId | 'close'> {
  const items = builderKit(kit).items
  return [...GROUPS.map((g) => g.id).filter((g) => items.some((q) => q.group === g)), 'close']
}

export function TrackBuilderHud(): JSX.Element | null {
  if (!trackBuilderOn()) return null
  return <BuilderHud />
}

function BuilderHud(): JSX.Element | null {
  const open = useTrackBuilder((s) => s.open)
  const sheet = useTrackBuilder((s) => s.sheet)
  const riding = useShip((s) => !!s.seated?.ground)
  useEffect(() => { trackBuilder.restore() }, [])
  useEffect(() => {
    document.body.classList.toggle('track-building', open)
    return () => document.body.classList.remove('track-building')
  }, [open])
  return (
    <>
      {!open && !riding && <EntryPlate />}
      {open && <BuilderPanel />}
      {open && !sheet && <Recenter />}
      {open && sheet === 'kit' && <KitSheet />}
      {open && sheet === 'menu' && <MenuSheet />}
      {open && sheet === 'text' && <TextSheet />}
    </>
  )
}

/** What the TRACK plate must never sit over. */
const KEEP_CLEAR = ['.instruments', '.hudplate', '.compassdock', '.ship-throttle', '.orbsquare.walklook', '.walkside', '.touchpad', '.ship-speed', '.terrain-hotbar', '.chatdock__chip', '.hamburger-menu', '.terraindock']

function EntryPlate(): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const place = (): void => {
      const el = ref.current
      if (!el) return
      const clear: Array<{ l: number; t: number; r: number; b: number }> = []
      for (const q of KEEP_CLEAR) for (const e of document.querySelectorAll(q)) {
        const b = e.getBoundingClientRect()
        if (b.width && b.height && getComputedStyle(e).visibility !== 'hidden') clear.push({ l: b.left, t: b.top, r: b.right, b: b.bottom })
      }
      const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat') || '0') + 12
      const at = placeLap(el.offsetWidth, el.offsetHeight, innerWidth, innerHeight, clear, top)
      el.style.left = `${Math.round(at.left)}px`; el.style.top = `${Math.round(at.top)}px`
      el.classList.add('is-placed')
    }
    place()
    const id = setInterval(place, 1000)
    addEventListener('resize', place)
    return () => { clearInterval(id); removeEventListener('resize', place) }
  }, [])
  return (
    <button ref={ref} type="button" className="tb-entry chamfered" onClick={() => trackBuilder.openBuilder()} aria-label="Track builder" title="Track builder">
      <Spline size={15} strokeWidth={2.25} aria-hidden /> TRACK
    </button>
  )
}

function BuilderPanel(): JSX.Element | null {
  const s = useTrackBuilder()
  const thumbs = useBuilderThumbs()
  const strip = useRef<HTMLDivElement>(null)
  const b = s.build
  // Keep the picked thumbnail in sight as the keys move it.
  useEffect(() => {
    const el = strip.current?.querySelector('.tb-thumb.is-on') as HTMLElement | null
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [s.item, s.group, s.closeAt])
  if (!b || !s.laid) return null
  const pk = paletteKit(s) ?? b.kit
  const kit = builderKit(pk)
  const groups = groupsOf(pk)
  const close = s.close
  const canClose = !!close && !close.closed && close.near && (close.options.length > 0 || !!close.nearest)
  const items = kit.items.filter((q) => q.group === s.group)
  const item = s.item ? paletteItem(b.kit, s.item) : undefined
  const canFlip = s.group !== 'close' && !!item?.flip
  const canMirror = s.group !== 'close' && !!item?.mirror
  const canRoll = s.group !== 'close' && !!item?.roll
  const ringKit = !!kit.ring
  const canPlace = s.group === 'close' ? s.cursor === null && !!close?.options[s.closeAt] : !!item && fitsHere(item, s, s.flip)
  const length = s.laid.course.length
  const status = close?.closed ? 'closed' : close?.near ? (close.options.length ? 'closes' : 'gap') : 'none'
  const closeTiles: Array<{ steps: BuildStep[]; exact: boolean }> = close?.options.length ? close.options.map((o) => ({ steps: o.steps, exact: true })) : close?.nearest ? [{ steps: close.nearest.steps, exact: false }] : []
  return (
    <>
      <div className="tb-top chamfered" role="group" aria-label="Track">
        <div className="tb-top__name">
          <span className="tb-top__title">{b.name}</span>
          <span className="tb-top__stats">{b.steps.length + 1} PIECES · {Math.round(length).toLocaleString('en-US')} g</span>
        </div>
        <span className={`tb-status is-${status}`} role="status" aria-live="polite">
          {status === 'closed' && <><CircleCheck size={13} strokeWidth={2.25} aria-hidden />CLOSED</>}
          {status === 'closes' && <button type="button" className="tb-status__go" onClick={() => trackBuilder.pickGroup('close')}><Link2 size={13} strokeWidth={2.25} aria-hidden />CLOSES</button>}
          {status === 'gap' && <button type="button" className="tb-status__go" onClick={() => trackBuilder.pickGroup('close')}>GAP {fmtG(close!.g)} g</button>}
        </span>
        <button type="button" className="tb-ride chamfered" onClick={() => rideBuilt()} aria-label="Ride" title="Ride">
          <Flag size={14} strokeWidth={2.25} aria-hidden /> RIDE
        </button>
        <ModalClose onClose={() => trackBuilder.closeBuilder()} label="Close the builder" />
      </div>

      <div className="tb-dock" role="group" aria-label="Track pieces" style={ringKit ? ({ '--acts': 8 } as CSSProperties) : undefined}>
        <div className="tb-groups">
          <span className="tb-key tb-key--side" aria-hidden>Q</span>
          {groups.map((g) => {
            const isClose = g === 'close'
            const name = isClose ? 'CLOSE' : GROUPS.find((x) => x.id === g)!.name
            return (
              <button key={g} type="button" className={`tb-group chamfered${s.group === g ? ' is-on' : ''}${isClose ? ' tb-group--close' : ''}`}
                style={isClose && !canClose ? ({ visibility: 'hidden' } as CSSProperties) : undefined}
                onClick={() => trackBuilder.pickGroup(g)} aria-pressed={s.group === g}>
                {isClose && <Link2 size={11} strokeWidth={2.5} aria-hidden />}{name}
              </button>
            )
          })}
          <span className="tb-key tb-key--side" aria-hidden>E</span>
        </div>

        <div className="tb-strip" ref={strip}>
          {s.group !== 'close' && items.map((q, i) => {
            const fits = fitsHere(q, s, false) || (q.flip && fitsHere(q, s, true))
            const src = thumbs[thumbKey(pk, q.id)]
            return (
              <button key={q.id} type="button" className={`tb-thumb chamfered${s.item === q.id ? ' is-on' : ''}`} disabled={!fits}
                onClick={() => trackBuilder.pickItem(q.id)} aria-pressed={s.item === q.id} aria-label={q.name} title={q.name}>
                {src ? <img src={src} alt="" draggable={false} /> : <span className="tb-thumb__wait" aria-hidden />}
                <span className="tb-thumb__name">{q.name}</span>
                {i < NUM_KEYS.length && <span className="tb-key" aria-hidden>{NUM_KEYS[i]}</span>}
              </button>
            )
          })}
          {s.group === 'close' && closeTiles.map((t, i) => {
            const first = t.steps.find((q) => q.id !== FIT)
            const src = first ? thumbs[thumbKey(b.kit, first.id)] : undefined
            const label = t.steps.map((q) => stepName(b.kit, q)).join(' + ')
            return (
              <button key={i} type="button" className={`tb-thumb tb-thumb--close chamfered${s.closeAt === i ? ' is-on' : ''}${t.exact ? '' : ' is-near'}`}
                onClick={() => (t.exact ? trackBuilder.pickClose(i) : undefined)} disabled={!t.exact} aria-pressed={s.closeAt === i} aria-label={label} title={label}>
                {src ? <img src={src} alt="" draggable={false} /> : <Link2 className="tb-thumb__icon" size={30} strokeWidth={1.75} aria-hidden />}
                <span className="tb-thumb__name">{t.exact ? label : `${label} · ${fmtG(close!.nearest!.g)} g`}</span>
                {i < NUM_KEYS.length && t.exact && <span className="tb-key" aria-hidden>{NUM_KEYS[i]}</span>}
              </button>
            )
          })}
        </div>

        <div className="tb-acts">
          <Act icon={<ArrowDownUp size={17} strokeWidth={2.25} />} label="FLIP" keyHint="F" on={s.flip} disabled={!canFlip} onTap={() => trackBuilder.toggleFlip()} />
          <Act icon={<FlipHorizontal2 size={17} strokeWidth={2.25} />} label="MIRROR" keyHint="M" on={s.mirror} disabled={!canMirror} onTap={() => trackBuilder.toggleMirror()} />
          {ringKit && <Act icon={<RollDial deg={canRoll ? s.roll : 0} />} label="ROLL" keyHint="R" on={canRoll && s.roll !== 0} disabled={!canRoll} onTap={() => trackBuilder.stepRoll()} />}
          <Act icon={<Undo2 size={17} strokeWidth={2.25} />} label="UNDO" keyHint="⌫" disabled={!s.history.length && !b.steps.length} onTap={() => trackBuilder.undo()} />
          <Act icon={s.cursor === null ? <Check size={20} strokeWidth={2.5} /> : <Repeat size={19} strokeWidth={2.5} />} label={s.cursor === null ? 'PLACE' : 'REPLACE'} keyHint="↵" primary disabled={!canPlace} onTap={() => trackBuilder.place()} />
          <Act icon={<Trash2 size={17} strokeWidth={2.25} />} label="REMOVE" keyHint="DEL" disabled={s.cursor === null} onTap={() => trackBuilder.removePicked()} />
          <Act icon={s.view === 'follow' ? <MapIcon size={17} strokeWidth={2.25} /> : <Eye size={17} strokeWidth={2.25} />} label={s.view === 'follow' ? 'WHOLE' : 'CLOSE UP'} keyHint="V" onTap={() => trackBuilder.setView(s.view === 'follow' ? 'overview' : 'follow')} />
          <Act icon={<Menu size={17} strokeWidth={2.25} />} label="MENU" onTap={() => trackBuilder.sheet('menu')} />
        </div>
      </div>
    </>
  )
}

/**
 * RECENTER: the camera back to its default view round the same piece, the plate the VIEW camera's RECENTER is
 * (hud/RecentreButton.tsx): the crosshair over the word, its key on a desk. Only while the camera is off that view,
 * fixed in its place, so nothing moves as it comes and goes.
 */
function Recenter(): JSX.Element | null {
  const off = useBuilderOrbitOff((s) => s.off)
  if (!off) return null
  return (
    <button type="button" className="tb-recenter chamfered" aria-label="Recenter" title="Recenter" aria-keyshortcuts="C"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); builderRecenter() }}
      // Enter or Space on the focused button (a press already went on pointerdown).
      onClick={(e) => { if (e.detail === 0) builderRecenter() }}>
      <LocateFixed size={15} strokeWidth={2.25} aria-hidden />
      <span className="tb-recenter__word" aria-hidden>RECENTER</span>
      <span className="tb-key" aria-hidden>C</span>
    </button>
  )
}

/**
 * ROLL's dial: the glass ring seen end on, a lit bead where the floor of the next piece sits round it (at the bottom
 * unrolled, turning to the right by the roll), so how far round it is shows without a number that changes the label.
 */
function RollDial({ deg }: { deg: number }): JSX.Element {
  const a = (deg * Math.PI) / 180, x = 10 + 6.5 * Math.sin(a), y = 10 + 6.5 * Math.cos(a)
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
      <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="2" opacity="0.9" />
      <circle cx="10" cy="10" r="2.2" stroke="currentColor" strokeWidth="1.2" opacity="0.5" />
      <circle cx={x.toFixed(2)} cy={y.toFixed(2)} r="2.6" fill="currentColor" />
    </svg>
  )
}

function Act({ icon, label, keyHint, on, disabled, primary, onTap }: { icon: JSX.Element; label: string; keyHint?: string; on?: boolean; disabled?: boolean; primary?: boolean; onTap: () => void }): JSX.Element {
  return (
    <button type="button" className={`tb-act chamfered${on ? ' is-on' : ''}${primary ? ' tb-act--primary' : ''}`} disabled={disabled} onClick={onTap} aria-label={label} title={label} aria-pressed={on === undefined ? undefined : on}>
      <span className="tb-act__icon" aria-hidden>{icon}</span>
      <span className="tb-act__label">{label}</span>
      {keyHint && <span className="tb-key" aria-hidden>{keyHint}</span>}
    </button>
  )
}

function KitSheet(): JSX.Element {
  const thumbs = useBuilderThumbs()
  const has = useTrackBuilder((s) => !!s.build)
  const kits = builderKits()
  const close = (): void => { if (has) trackBuilder.sheet(null); else trackBuilder.closeBuilder() }
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label="New track" onPointerDown={close}>
      <div className="modal__card tb-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="login__head">
          <h2 className="modal__title">NEW TRACK</h2>
          <ModalClose onClose={close} />
        </div>
        <div className="tb-kits">
          {KIT_IDS.map((id) => {
            const k = kits[id]
            const src = thumbs[thumbKey(id, k.start)]
            return (
              <button key={id} type="button" className="tb-kit chamfered" onClick={() => trackBuilder.newTrack(id)}>
                {src ? <img src={src} alt="" draggable={false} /> : <Spline size={40} strokeWidth={1.5} aria-hidden />}
                <span className="tb-kit__name">{k.name}</span>
                <span className="tb-kit__sub">{id === 'hornet' ? '24 WIDE ROAD' : id === 'hover' ? '48 WIDE CHANNELS' : '40 ACROSS, INSIDE AND OUT'}</span>
              </button>
            )
          })}
        </div>
        <div className="tb-saved" role="list" aria-label="Ready-made tracks">
          {READY_MADE.map((t) => (
            <button key={t.name} type="button" role="listitem" className="tb-saved__row chamfered" onClick={() => trackBuilder.load(t.text)}>
              <span className="tb-saved__name">{t.name}</span>
              <span className="tb-saved__sub">{readySub(t.text)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** A kept track's kit and size, for its row. */
function readySub(text: string): string {
  try { const v = JSON.parse(text) as { pieces?: unknown[]; kit?: string }; return `${v.kit === 'hover' ? 'UNDERTOW' : v.kit === 'glass' ? 'GLASS TUBES' : 'CYBER HORNET'} · ${(v.pieces?.length ?? 0) + 1} PIECES` } catch { return '' }
}

function MenuSheet(): JSX.Element {
  const b = useTrackBuilder((s) => s.build)
  const [name, setName] = useState(b?.name ?? '')
  const [saved, setSaved] = useState(() => readKept().saved)
  const [didSave, setDidSave] = useState(false)
  const close = (): void => { if (b && name !== b.name) trackBuilder.rename(name); trackBuilder.sheet(null) }
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label="Track menu" onPointerDown={close}>
      <div className="modal__card tb-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="login__head">
          <h2 className="modal__title">TRACK</h2>
          <ModalClose onClose={close} />
        </div>
        <label className="tb-field">
          <span>NAME</span>
          <input value={name} maxLength={32} onChange={(e) => setName(e.target.value.toUpperCase())} onBlur={() => trackBuilder.rename(name)} spellCheck={false} autoCapitalize="characters" />
        </label>
        <div className="tb-row">
          <button type="button" className="tb-btn chamfered" onClick={() => trackBuilder.sheet('kit')}><Plus size={13} strokeWidth={2.5} aria-hidden /> NEW TRACK</button>
          <button type="button" className="tb-btn chamfered" onClick={() => { trackBuilder.rename(name); trackBuilder.save(); setSaved(readKept().saved); setDidSave(true) }}>
            {didSave ? <Check size={13} strokeWidth={2.5} aria-hidden /> : <Save size={13} strokeWidth={2.5} aria-hidden />} {didSave ? 'SAVED' : 'SAVE'}
          </button>
        </div>
        <div className="tb-row">
          <button type="button" className="tb-btn chamfered" onClick={() => { trackBuilder.rename(name); trackBuilder.sheet('text') }}><ClipboardCopy size={13} strokeWidth={2.5} aria-hidden /> TEXT</button>
        </div>
        {
          <div className="tb-saved" role="list" aria-label="Tracks on this device">
            {[...READY_MADE, ...saved.filter((t) => !READY_MADE.some((r) => r.name === t.name))].map((t) => {
              return (
                <button key={t.name} type="button" role="listitem" className="tb-saved__row chamfered" onClick={() => trackBuilder.load(t.text)}>
                  <span className="tb-saved__name">{t.name}</span>
                  <span className="tb-saved__sub">{readySub(t.text)}</span>
                </button>
              )
            })}
          </div>
        }
      </div>
    </div>,
    document.body,
  )
}

function TextSheet(): JSX.Element {
  const [text, setText] = useState(() => trackBuilder.text())
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const close = (): void => trackBuilder.sheet(null)
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label="Track text" onPointerDown={close}>
      <div className="modal__card tb-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="login__head">
          <h2 className="modal__title">TRACK TEXT</h2>
          <ModalClose onClose={close} />
        </div>
        <textarea className="tb-text" value={text} onChange={(e) => { setText(e.target.value); setError(null) }} spellCheck={false} rows={8} aria-label="Track text" />
        <p className="tb-error" role="status">{error ?? ''}</p>
        <div className="tb-row">
          <button type="button" className="tb-btn chamfered" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false)) }}>
            {copied ? <Check size={13} strokeWidth={2.5} aria-hidden /> : <ClipboardCopy size={13} strokeWidth={2.5} aria-hidden />} {copied ? 'COPIED' : 'COPY'}
          </button>
          <button type="button" className="tb-btn chamfered" onClick={() => setError(trackBuilder.load(text))}><Upload size={13} strokeWidth={2.5} aria-hidden /> LOAD</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------- keys

/** The builder's keys, heard before anything else while it is up (no sheet open, not typing). */
function onKey(ev: KeyboardEvent): void {
  const s = useTrackBuilder.getState()
  if (!trackBuilderOn() || !s.open || !s.build) return
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return
  const t = ev.target as HTMLElement | null
  if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
  if (s.sheet) return
  const k = ev.key
  const num = NUM_KEYS.indexOf(k)
  let done = true
  if (num >= 0) trackBuilder.pickNth(num)
  else if (k === 'f' || k === 'F') trackBuilder.toggleFlip()
  else if (k === 'm' || k === 'M') trackBuilder.toggleMirror()
  else if (k === 'r' || k === 'R') trackBuilder.stepRoll(ev.shiftKey ? -1 : 1)
  else if (k === 'Backspace') trackBuilder.undo()
  else if (k === 'Enter') trackBuilder.place()
  else if (k === 'Delete') trackBuilder.removePicked()
  else if (k === 'q' || k === 'Q') trackBuilder.stepGroup(-1, groupsOf(paletteKit(s) ?? s.build.kit).filter((g) => g !== 'close' || (s.close?.near && !s.close.closed)))
  else if (k === 'e' || k === 'E') trackBuilder.stepGroup(1, groupsOf(paletteKit(s) ?? s.build.kit).filter((g) => g !== 'close' || (s.close?.near && !s.close.closed)))
  else if (k === 'v' || k === 'V') trackBuilder.setView(s.view === 'follow' ? 'overview' : 'follow')
  else if (k === 'c' || k === 'C') builderRecenter()
  else if (k === 'Escape') { if (s.cursor !== null) trackBuilder.pickStep(null); else trackBuilder.closeBuilder() }
  // The walk's and the ship's keys do nothing while building (the camera is the builder's).
  else if (/^(Key[WASDCZRGX]|Space|Shift(Left|Right)|Tab|Arrow)/.test(ev.code)) done = true
  else done = false
  if (!done) return
  ev.preventDefault()
  ev.stopImmediatePropagation()
}

if (typeof window !== 'undefined' && trackBuilderOn()) window.addEventListener('keydown', onKey, true)
