/**
 * AuroraChip.tsx - the Auroras over the room you stand in, in the status row (DECK-0010 §8.8; owner's rulings of
 * 2026-12-15 and 2026-12-16), and the loop that keeps the room read (useAurorasLoop).
 *
 * The chip: a lucide Sparkles in the colour of the Aurora you see, glowing slowly (still under reduced motion), +N
 * for the others standing. Drawn only while at least one is standing that you have not muted, and only where it fits
 * without wrapping the row (InstrumentStack flareChipFits, as the flare chip).
 *
 * Tapped, it opens downward in place (hud/statusPanels.ts, one panel at a time): one row per Aurora standing, the
 * owner's face and name, a swatch of its colour, and
 *   - for someone else's: a switch (off sets it aside for this session) and a mute mark, which opens the row's two
 *     choices: MUTE (this Aurora, private) and BLOCK (its owner, private);
 *   - for yours: COLOUR (the picker) and PICK UP.
 * Those muted one by one in this room stay listed, dimmed, with UNMUTE. No instruction text.
 *
 * The picker: the sky as it will look (the colour capped as it is drawn, black under it), a row of colours, a hue
 * rail, and SET. One change a minute: SET shows the seconds left until then.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownToLine, Ban, Check, EyeOff, Palette, Sparkles, Undo2 } from 'lucide-react'
import { flareChipFits } from './InstrumentStack'
import { setStatusPanel, useStatusPanelOpen } from './statusPanels'
import { useEscape } from '../hooks/useEscape'
import { ModalClose } from './ui/ModalClose'
import { Switch } from './ui/Switch'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { useProfile } from '../hooks/useProfile'
import { shortNpub } from '../lib/nameLabel'
import { useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { useTutorial } from '../store/useTutorial'
import {
  auroraMuted, colorWaitMs, lastColor, muteAurora, ownHere, pickUpAurora, recolourAurora, startAuroras, toggleAurora,
  useAuroras, type RoomAurora,
} from '../store/useAuroras'
import { cappedZenith, linToHex } from '../lib/aurora/auroraSky'

/** Keep the room you stand in read while the app is open. */
export function useAurorasLoop(): void {
  useEffect(() => { startAuroras() }, [])
}

/** The house colours offered first: deep and cool, as a night sky takes them. */
export const AURORA_SWATCHES = ['#3a2fd0', '#1f6fff', '#00b8d4', '#00c853', '#7cff4f', '#ffb020', '#ff4f7b', '#b04fff'] as const

/** `#rrggbb` from a hue, at the saturation and lightness the rail draws. */
export function hueHex(h: number): string {
  const s = 0.85
  const l = 0.5
  const k = (n: number): number => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
}

/** The hue of `#rrggbb`, 0 to 359. */
export function hexHue(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d === 0) return 0
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return Math.round((h * 60 + 360) % 360)
}

/** Seconds left, every second, while `ms` lasts. */
function useCountdown(msAt: () => number): number {
  const [left, setLeft] = useState(msAt)
  useEffect(() => {
    setLeft(msAt())
    const t = setInterval(() => setLeft(msAt()), 500)
    return () => clearInterval(t)
  }, [msAt])
  return left
}

/** The colour picker for your Aurora here. */
function AuroraPicker({ from, onDone }: { from: string; onDone: () => void }): JSX.Element {
  const [color, setColor] = useState(from)
  const [refusal, setRefusal] = useState<string | null>(null)
  const waitFn = useMemo(() => () => colorWaitMs(), [])
  const wait = useCountdown(waitFn)
  const sky = linToHex(cappedZenith(color))
  const secs = Math.ceil(wait / 1000)
  const set = (): void => {
    const why = recolourAurora(color)
    if (why) { setRefusal(why); return }
    onDone()
  }
  return (
    <div className="aurorapick">
      <div className="aurorapick__sky chamfer-clip" style={{ ['--sky' as string]: sky }} aria-label="The sky in this colour" role="img" />
      <div className="aurorapick__swatches" role="radiogroup" aria-label="Colors">
        {AURORA_SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={color === c}
            aria-label={c}
            className={`aurorapick__swatch chamfer-clip${color === c ? ' is-on' : ''}`}
            style={{ ['--swatch' as string]: c }}
            onClick={() => { setColor(c); setRefusal(null) }}
          />
        ))}
      </div>
      <input
        className="aurorapick__hue"
        type="range"
        min={0}
        max={359}
        step={1}
        value={hexHue(color)}
        aria-label="Hue"
        onChange={(e) => { setColor(hueHex(Number(e.target.value))); setRefusal(null) }}
        style={{ ['--swatch' as string]: color }}
      />
      <div className="aurorapick__acts">
        <span className="aurorapick__hex" aria-hidden>{color.toUpperCase()}</span>
        <button type="button" className="aurorapick__set chamfered" disabled={wait > 0 || color === from} onClick={set}>
          {wait > 0 ? <span className="aurorapick__wait">{`0:${String(secs).padStart(2, '0')}`}</span> : <><Check size={13} strokeWidth={2.25} aria-hidden />SET</>}
        </button>
      </div>
      {refusal && <span className="aurorapick__refusal" role="status">{refusal}</span>}
    </div>
  )
}

/** One Aurora in the open list. */
function AuroraRow({ a, me, lookupId, onColor }: { a: RoomAurora; me: string; lookupId: string; onColor: () => void }): JSX.Element {
  const profile = useProfile(a.owner)
  const name = profile?.name || shortNpub(a.owner)
  const off = useAuroras((s) => s.off.has(a.owner))
  const muted = useMutes((s) => auroraMuted(a.owner, lookupId, s.muted))
  const busy = useMutes((s) => s.busy)
  const [asking, setAsking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const mine = a.owner === me
  const act = async (f: () => Promise<string | null>): Promise<void> => {
    setRefusal(null)
    const why = await f()
    if (why) setRefusal(why)
    else setAsking(false)
  }
  const result = (r: { ok: boolean; reason?: string } | { ok: true }): string | null => (r.ok ? null : (r as { reason: string }).reason)
  return (
    <li className={`presence__row auroralist__row${muted ? ' is-muted' : ''}${off ? ' is-off' : ''}`} style={{ ['--aurora' as string]: a.color }}>
      <ProfileTap pubkey={a.owner} title={name}><ProfilePic pubkey={a.owner} size={20} /></ProfileTap>
      <span className="presence__name auroralist__name">{name}</span>
      <span className="auroralist__swatch chamfer-clip" aria-hidden />
      {mine ? (
        <span className="auroralist__acts">
          <button type="button" className="auroralist__act" onClick={onColor} aria-label="Change the colour" title="Colour"><Palette size={14} strokeWidth={2.25} aria-hidden /></button>
          <button type="button" className="auroralist__act" onClick={() => void pickUpAurora(lookupId)} aria-label="Pick it up" title="Pick up"><ArrowDownToLine size={14} strokeWidth={2.25} aria-hidden /></button>
        </span>
      ) : muted ? (
        <span className="auroralist__acts">
          <button
            type="button"
            className="auroralist__act auroralist__act--word"
            disabled={busy}
            onClick={() => void act(async () => result(useMutes.getState().muted.pubkeys.has(a.owner) ? await useMutes.getState().unblock(a.owner) : await useMutes.getState().unmuteAurora(a.owner, lookupId)))}
            title="Remove it from your mute list"
          >
            <Undo2 size={13} strokeWidth={2.25} aria-hidden />UNMUTE
          </button>
        </span>
      ) : (
        <span className="auroralist__acts">
          <Switch className="auroralist__switch" checked={!off} onCheckedChange={() => toggleAurora(a.owner)} aria-label={off ? `Show ${name}'s Aurora` : `Hide ${name}'s Aurora for now`} />
          <button type="button" className={`auroralist__act${asking ? ' is-on' : ''}`} onClick={() => setAsking(!asking)} aria-expanded={asking} aria-label={`Mute ${name}'s Aurora`} title="Mute"><EyeOff size={14} strokeWidth={2.25} aria-hidden /></button>
        </span>
      )}
      {asking && !mine && !muted && (
        <span className="auroralist__ask">
          <button type="button" className="auroralist__choice chamfered" disabled={busy} onClick={() => void act(() => muteAurora(a.owner))} title="This Aurora, on your mute list (private)">
            <EyeOff size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'MUTE'}
          </button>
          <button type="button" className="auroralist__choice auroralist__choice--danger chamfered" disabled={busy} onClick={() => void act(async () => result(await useMutes.getState().block(a.owner)))} title="Everything by them, on your mute list (private)">
            <Ban size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'BLOCK'}
          </button>
        </span>
      )}
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </li>
  )
}

/** An Aurora of this room you muted: left out of the read before it counts (§8.8.8), so only its owner and UNMUTE. */
function MutedRow({ owner, lookupId }: { owner: string; lookupId: string }): JSX.Element {
  const profile = useProfile(owner)
  const name = profile?.name || shortNpub(owner)
  const busy = useMutes((s) => s.busy)
  const [refusal, setRefusal] = useState<string | null>(null)
  const unmute = async (): Promise<void> => {
    setRefusal(null)
    const r = await useMutes.getState().unmuteAurora(owner, lookupId)
    if (!r.ok) setRefusal(r.reason)
  }
  return (
    <li className="presence__row auroralist__row is-muted">
      <ProfileTap pubkey={owner} title={name}><ProfilePic pubkey={owner} size={20} /></ProfileTap>
      <span className="presence__name auroralist__name">{name}</span>
      <span className="auroralist__acts">
        <button type="button" className="auroralist__act auroralist__act--word" disabled={busy} onClick={() => void unmute()} title="Remove it from your mute list">
          <Undo2 size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'UNMUTE'}
        </button>
      </span>
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </li>
  )
}

/** The Auroras over the room you stand in, and the list of them when opened. */
export function AuroraChip(): JSX.Element | null {
  const standing = useAuroras((s) => s.standing)
  const room = useAuroras((s) => s.room)
  const seen = useAuroras((s) => s.seen)
  const sky = useAuroras((s) => s.sky)
  const me = useCyberspace((s) => s.identity.pubkey)
  const muted = useMutes((s) => s.muted)
  const tutorial = useTutorial((s) => s.active)
  useAuroras((s) => s.version)
  const open = useStatusPanelOpen('auroras')
  const [picking, setPicking] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const lookupId = room?.lookupId ?? ''
  const active = standing.filter((a) => a.owner === me || !auroraMuted(a.owner, lookupId, muted))
  const listed = [...standing].sort((a, b) => (a.owner === me ? -1 : b.owner === me ? 1 : a.placed - b.placed || (a.owner < b.owner ? -1 : 1)))
  // Those muted one by one in this room, named by the mute list itself (store/useMutes.ts), not by a read.
  const mutedHere = [...(muted.auroras ?? [])].flatMap((k) => {
    const [owner, lookup] = k.split(':')
    return lookup === lookupId && !muted.pubkeys.has(owner) ? [owner] : []
  })
  const shown = !tutorial && active.length > 0
  const own = ownHere()
  useEscape('chip', open && shown, () => { if (picking) setPicking(false); else setStatusPanel('auroras', false) })
  useEffect(() => { if (!shown && open) setStatusPanel('auroras', false) }, [shown, open])
  useEffect(() => { if (!open || !own) setPicking(false) }, [open, own])
  useLayoutEffect(() => {
    const el = wrap.current
    const row = el?.parentElement
    if (!el || !row) return
    const check = (): void => { el.style.display = flareChipFits(el) ? '' : 'none' }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(check)
    ro.observe(row)
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(check)
    mo?.observe(row, { childList: true })
    return () => { ro.disconnect(); mo?.disconnect() }
  }, [shown, active.length])
  if (!shown) return null
  const lead = active.find((a) => a.owner === seen) ?? active[0]
  const more = active.length - 1
  const tint = sky ?? lead.color
  return (
    <div ref={wrap} className={`statchip-wrap statchip-wrap--aurora${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className={`statchip statchip--aurora chamfered${open ? ' is-open' : ''}`}
        style={{ ['--aurora' as string]: tint }}
        onClick={() => setStatusPanel('auroras', !open)}
        aria-expanded={open}
        aria-label={active.length === 1 ? 'An Aurora over this room. Show it.' : `${active.length} Auroras over this room. Show them.`}
        title={active.length === 1 ? 'Aurora' : `${active.length} Auroras`}
      >
        <span className="aurora-mark"><Sparkles size={14} strokeWidth={2.25} aria-hidden /></span>
        {more > 0 && <span className="statchip__plus">+{more}</span>}
      </button>
      {open && (
        <div className="hyperbar presence is-open hudplate hudpanel chamfered auroralist">
          <div className="presence__droptop">
            <span className="hyperbar__label">{picking ? 'COLOUR' : active.length === 1 ? '1 AURORA' : `${active.length} AURORAS`}</span>
            <span className="presence__dropacts"><ModalClose onClose={() => (picking ? setPicking(false) : setStatusPanel('auroras', false))} title="Close (Esc)" /></span>
          </div>
          {picking && own ? (
            <AuroraPicker from={own.fields.color || lastColor(me)} onDone={() => setPicking(false)} />
          ) : (
            <ul className="presence__list auroralist__list">
              {listed.map((a) => <AuroraRow key={a.owner} a={a} me={me} lookupId={lookupId} onColor={() => setPicking(true)} />)}
              {mutedHere.filter((o) => !standing.some((a) => a.owner === o)).map((o) => <MutedRow key={o} owner={o} lookupId={lookupId} />)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
