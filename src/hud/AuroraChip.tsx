/**
 * AuroraChip.tsx - the Auroras over the room you stand in and its gravity wells, in the status row (DECK-0010 §8.8,
 * §8.12; owner's rulings of 2026-12-15 and 2026-12-16), and the loop that keeps the room read (useAurorasLoop).
 *
 * Gravity wells share the chip (owner, 2026-12-16: one room chip): it glows while an Aurora or a well is active, and
 * its list has a row per owner with wells here, under the Auroras': each well's cores and strength, and
 *   - for someone else's: a switch (off sets their wells aside for this session) and a mute mark (MUTE their wells
 *     in this room, private; BLOCK them);
 *   - for yours: each well's strength (0.5x, 1x, 2x) and PICK UP.
 * While a well pulls you, landed or not, a red triangle pulses slowly on the chip, and in the list beside each well that
 * does (owner, 2026-12-20 and 2026-12-27; store/wellPull.ts). The chip grows to hold it: the row's last chip, so nothing
 * else moves. In the list its place is kept, so nothing moves as it comes and goes. With gravity off it shows too, as an
 * outline, where a well would pull you if you turned it on (owner, 2026-12-27): the same place and size, so turning
 * gravity on or off changes its look alone.
 *
 * The list (owner, 2026-12-27: "please improve"): each row its name line, then a line per well with its facts, then its
 * actions, every one a bordered chamfered button; on a phone on its side the actions end the facts' line. Every well's
 * triangle in one place: under the row's mark, at the start of its facts line.
 *
 * Wild wells show on the chip too, while one's pull reaches you (owner, 2026-12-26; store/wildWatch.ts useWildHere):
 * counted with the wells, a row each after them, read only (nobody owns one and nothing changes one: owner, "obviously
 * you can't change the options nor pick up wild wells"), with WATCH, which puts it in the CODEX (lib/wildWells/watch.ts).
 *
 * Every well, placed or wild, has TARGET (owner, 2026-12-27: "the well chip overlay needs a TARGET command (placed and
 * wild wells) so you can navigate there in a ship"): the HUD target's marker on it, as SAVED's TARGET puts one on a
 * place, and a ship's pointer heads there; a wild well's follows it round its orbit (hooks/useTargets.ts). Pressed
 * again, off. There is one HUD target: a well's takes a chunk's or a place's off (store/starredChunks.ts).
 *
 * The chip: a lucide Sparkles in the colour of the Aurora you see (and lucide's circle-letter-g beside it while a well is
 * here, hud/ui/CircleLetterG.tsx), glowing slowly (still under reduced motion), +N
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
import { ArrowDownToLine, Ban, Binoculars, Check, Crosshair, EyeOff, Info, Orbit, Palette, Sparkles, TriangleAlert, Undo2 } from 'lucide-react'
import { CircleLetterG } from './ui/CircleLetterG'
import { flareChipFits } from './InstrumentStack'
import { setStatusPanel, useStatusPanelOpen } from './statusPanels'
import { useEscape } from '../hooks/useEscape'
import { ModalClose } from './ui/ModalClose'
import { Switch } from './ui/Switch'
import { ProfilePic, ProfileTap } from './ProfileBadge'
import { useProfile } from '../hooks/useProfile'
import { shortNpub } from '../lib/nameLabel'
import { useCyberspace } from '../store/useCyberspace'
import { useOrbitDocked } from '../store/shipOrbit'
import { useMutes } from '../store/useMutes'
import { useTutorial } from '../store/useTutorial'
import {
  auroraMuted, colorWaitMs, lastColor, muteAurora, ownHere, pickUpAurora, recolourAurora, startAuroras, toggleAurora,
  useAuroras, type RoomAurora,
} from '../store/useAuroras'
import { cappedZenith, linToHex } from '../lib/aurora/auroraSky'
import {
  muteWells, pickUpWell, setWellStrength, startGravityWells, toggleWells, useGravityWells, wellsActive, wellsMuted, type OwnerWells,
} from '../store/useGravityWells'
import { placementKey, wellKey, type Strength, type Well } from '../lib/gravityWell/wellRules'
import { useWellPull } from '../store/wellPull'
import { useWellBuilds, type SandboxWell } from '../store/wellBuilds'
import { wellField } from '../store/wellHold'
import { followWildHere, loadWildWatch, setWildWatch, useWildHere, useWildWatch } from '../store/wildWatch'
import { WELLS_TICK_MS, WellDetails } from '../terrain/BagCodexWells'
import { wildClock } from '../store/wildClock'
import { currentMark, effectWords, isWildId, wildKeysOf, wildSizeWords } from '../lib/wildWells/watch'
import { placedCode, wildCode } from '../lib/wildWells/wellCode'
import type { WildWell } from '../lib/wildWells/wildWells'
import { setWellTarget, useStarredChunks, wellTargeted, type WellTarget } from '../store/starredChunks'

/** Keep the room you stand in read while the app is open. */
export function useAurorasLoop(): void {
  useEffect(() => { startAuroras(); startGravityWells() }, [])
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
      <div className="aurorapick__sky chamfer-clip" style={{ ['--sky' as string]: sky }} aria-label="The sky in this color" role="img" />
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
          <button type="button" className="auroralist__act chamfered" onClick={onColor} aria-label="Change the color" title="Color"><Palette size={14} strokeWidth={2.25} aria-hidden /></button>
          <button type="button" className="auroralist__act chamfered" onClick={() => void pickUpAurora(lookupId)} aria-label="Pick it up" title="Pick up"><ArrowDownToLine size={14} strokeWidth={2.25} aria-hidden /></button>
        </span>
      ) : muted ? (
        <span className="auroralist__acts">
          <button
            type="button"
            className="auroralist__act auroralist__act--word chamfered"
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
          <button type="button" className={`auroralist__act chamfered${asking ? ' is-on' : ''}`} onClick={() => setAsking(!asking)} aria-expanded={asking} aria-label={`Mute ${name}'s Aurora`} title="Mute"><EyeOff size={14} strokeWidth={2.25} aria-hidden /></button>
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

/** How a strength reads: 0.5X, 1X, 2X. */
const strengthWord = (s: Strength): string => `${s}X`

/** A well's pull as a fact, after its cores. */
function PullShown({ s }: { s: Strength | number }): JSX.Element {
  return <span className="welllist__strength-shown">{`${s}X`}</span>
}

/** No wells. */
const NO_KEYS: ReadonlySet<string> = new Set()

/** What the triangle says: a well pulls you (gravity on), or would if gravity were on (gravity off: an outline). */
const pullSaid = (on: boolean): string => (on ? 'Pulling you' : 'Would pull you')

/** The triangle, solid while wells pull you, an outline while they would with gravity on. */
function PullTriangle({ on, size, chip = false }: { on: boolean; size: number; chip?: boolean }): JSX.Element {
  return <TriangleAlert className={`pullmark${on ? '' : ' is-would'}${chip ? ' statchip__pull' : ''}`} size={size} strokeWidth={2} aria-hidden />
}

/** The place of the mark beside a well in the list, and the mark while it pulls you. The place is there always. */
function PullPlace({ pulls, size }: { pulls: boolean; size: number }): JSX.Element {
  const on = useWellPull((s) => s.on)
  return (
    <span className="welllist__pull" role={pulls ? 'img' : undefined} aria-label={pulls ? pullSaid(on) : undefined} title={pulls ? pullSaid(on) : undefined}>
      {pulls && <PullTriangle on={on} size={size} />}
    </span>
  )
}

/** A placed well's mark. */
function PullMark({ w }: { w: Well }): JSX.Element {
  return <PullPlace pulls={useWellPull((s) => s.warned.has(wellKey(w)))} size={18} />
}

/**
 * A placed well's EFFECT, how far its pull reaches (owner, 2026-12-27: "the distance where you start getting pulled toward
 * it"): the same radius the pull uses (lib/wildWells/watch.ts effectWords), in its facts line, as a wild well's details say it.
 */
function PlacedEffect({ cores }: { cores: number }): JSX.Element {
  return <span className="welllist__effect"><span className="codexwatch__label">Effect</span><span className="welllist__effect-value">{effectWords(cores).toUpperCase()}</span></span>
}

/** A placed well as the HUD target: where it stands, known by its placement, which a change of strength keeps. */
const placedTarget = (w: Well): WellTarget => ({ kind: 'placed', id: placementKey(w), event: w.id, at: { ...w.at }, plane: w.plane })

/** TARGET: the well as the HUD target, or off again; bordered and chamfered as every choice in the panel. */
function WellTargetButton({ target, className }: { target: () => WellTarget; className: string }): JSX.Element {
  const id = target().id
  const on = useStarredChunks((s) => wellTargeted(s, id))
  return (
    <button
      type="button"
      className={`auroralist__choice ${className} chamfered${on ? ' is-on' : ''}`}
      aria-pressed={on}
      title="TARGET: the marker on screen with the distance"
      onClick={() => setWellTarget(target(), !on)}
    ><Crosshair size={13} strokeWidth={2.25} aria-hidden />TARGET</button>
  )
}

/** One of your wells: its cores, its strength (a choice of three), TARGET and PICK UP. */
function OwnWell({ w, lookupId }: { w: Well; lookupId: string }): JSX.Element {
  const [refusal, setRefusal] = useState<string | null>(null)
  return (
    <span className="welllist__well">
      <PullMark w={w} />
      <span className="welllist__facts">
        <span className="welllist__size"><span className="wellcode welllist__code">{placedCode(w.id)}</span>{w.cores === 1 ? '1 CORE' : `${w.cores} CORES`}</span>
        <PlacedEffect cores={w.cores} />
      </span>
      <span className="welllist__wellacts">
      <span className="welllist__strengths" role="radiogroup" aria-label="Strength">
        {(['0.5', '1', '2'] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={w.strength === s}
            className={`welllist__strength chamfered${w.strength === s ? ' is-on' : ''}`}
            onClick={() => { if (w.strength === s) return; const why = setWellStrength(lookupId, w.id, s); setRefusal(why) }}
          >{strengthWord(s)}</button>
        ))}
      </span>
      <WellTargetButton target={() => placedTarget(w)} className="welllist__target" />
      <button type="button" className="auroralist__choice welllist__pickup chamfered" onClick={() => void pickUpWell(lookupId, w.id).then((done) => { if (done) setWellTarget(placedTarget(w), false) })} aria-label="Pick it up" title="Pick up"><ArrowDownToLine size={13} strokeWidth={2.25} aria-hidden /><span className="welllist__pickup-word">PICK UP</span></button>
      </span>
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </span>
  )
}

/** One owner's wells in the open list. */
function WellRow({ o, me, lookupId }: { o: OwnerWells; me: string; lookupId: string }): JSX.Element {
  const profile = useProfile(o.owner)
  const name = profile?.name || shortNpub(o.owner)
  const off = useGravityWells((s) => s.off.has(o.owner))
  const muted = useMutes((s) => wellsMuted(o.owner, lookupId, s.muted))
  const busy = useMutes((s) => s.busy)
  const [asking, setAsking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const mine = o.owner === me
  const act = async (f: () => Promise<string | null>): Promise<void> => {
    setRefusal(null)
    const why = await f()
    if (why) setRefusal(why)
    else setAsking(false)
  }
  const result = (r: { ok: boolean; reason?: string } | { ok: true }): string | null => (r.ok ? null : (r as { reason: string }).reason)
  return (
    <li className={`presence__row auroralist__row welllist__row${muted ? ' is-muted' : ''}${off ? ' is-off' : ''}`}>
      <ProfileTap pubkey={o.owner} title={name}><ProfilePic pubkey={o.owner} size={20} /></ProfileTap>
      <span className="presence__name auroralist__name">{name}</span>
      {mine ? null : (
        <span className="auroralist__acts">
          <Switch className="auroralist__switch" checked={!off} onCheckedChange={() => toggleWells(o.owner)} aria-label={off ? `Feel ${name}'s wells` : `Set ${name}'s wells aside for now`} />
          <button type="button" className={`auroralist__act chamfered${asking ? ' is-on' : ''}`} onClick={() => setAsking(!asking)} aria-expanded={asking} aria-label={`Mute ${name}'s wells`} title="Mute"><EyeOff size={14} strokeWidth={2.25} aria-hidden /></button>
        </span>
      )}
      <span className="welllist__wells">
        {o.wells.map((w) => (mine ? <OwnWell key={w.id} w={w} lookupId={lookupId} /> : (
          <span key={w.id} className="welllist__well">
            <PullMark w={w} />
            <span className="welllist__facts">
              <span className="welllist__size"><span className="wellcode welllist__code">{placedCode(w.id)}</span>{w.cores === 1 ? '1 CORE' : `${w.cores} CORES`}</span>
              <PullShown s={w.strength} />
              <PlacedEffect cores={w.cores} />
            </span>
            <span className="welllist__wellacts welllist__wellacts--theirs">
              <WellTargetButton target={() => placedTarget(w)} className="welllist__target" />
            </span>
          </span>
        )))}
      </span>
      {asking && !mine && (
        <span className="auroralist__ask">
          <button type="button" className="auroralist__choice chamfered" disabled={busy} onClick={() => void act(() => muteWells(o.owner))} title="Their wells in this room, on your mute list (private)">
            <EyeOff size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'MUTE'}
          </button>
          <button type="button" className="auroralist__choice auroralist__choice--danger chamfered" disabled={busy} onClick={() => void act(async () => result(await useMutes.getState().block(o.owner)))} title="Everything by them, on your mute list (private)">
            <Ban size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'BLOCK'}
          </button>
        </span>
      )}
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </li>
  )
}

/** Wells of this room you muted: left out of the read before they count (§8.12.8), so only their owner and UNMUTE. */
function MutedWellRow({ owner, lookupId }: { owner: string; lookupId: string }): JSX.Element {
  const profile = useProfile(owner)
  const name = profile?.name || shortNpub(owner)
  const busy = useMutes((s) => s.busy)
  const [refusal, setRefusal] = useState<string | null>(null)
  const unmute = async (): Promise<void> => {
    setRefusal(null)
    const r = await useMutes.getState().unmuteWell(owner, lookupId)
    if (!r.ok) setRefusal(r.reason)
  }
  return (
    <li className="presence__row auroralist__row welllist__row is-muted">
      <ProfileTap pubkey={owner} title={name}><ProfilePic pubkey={owner} size={20} /></ProfileTap>
      <span className="presence__name auroralist__name">{name}</span>
      <span className="auroralist__acts">
        <button type="button" className="auroralist__act auroralist__act--word chamfered" disabled={busy} onClick={() => void unmute()} title="Remove their wells from your mute list">
          <Undo2 size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'UNMUTE'}
        </button>
      </span>
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </li>
  )
}

/**
 * A wild well whose pull reaches you: what it is, read only, and WATCH (store/wildWatch.ts). Nobody owns it, so no
 * face, no switch, no mute, no strength and no pick up.
 */
/**
 * A `?wellbuild=1` sandbox well (store/wellBuilds.ts; preview hosts only), while its pull reaches you: read only, its
 * cores and its mark, as a wild well's row without its actions (nothing of it is shared or kept but on this device).
 */
function SandboxWellRow({ w }: { w: SandboxWell }): JSX.Element {
  const pulls = useWellPull((s) => s.warned.has(w.key))
  return (
    <li className="presence__row auroralist__row welllist__row welllist__row--wild">
      <span className="welllist__wild-mark" aria-hidden><CircleLetterG size={20} strokeWidth={2} /></span>
      <span className="presence__name auroralist__name">{w.wild ? 'SANDBOX WILD WELL' : 'SANDBOX WELL'}</span>
      <span className="welllist__wells">
        <span className="welllist__well">
          <PullPlace pulls={pulls} size={18} />
          <span className="welllist__size">{w.cores === 1 ? '1 CORE' : `${w.cores} CORES`}</span>
        </span>
      </span>
    </li>
  )
}

/** The sandbox wells whose pull reaches you (gravity on or off), the strongest pull first. */
function sandboxHere(wells: readonly SandboxWell[], reach: ReadonlySet<string>): SandboxWell[] {
  const here = wells.filter((w) => reach.has(w.key))
  const pull = (w: SandboxWell): number => { const i = wellField.slotOf(w.key); return i < 0 ? 0 : wellField.pulls[i] }
  return here.length < 2 ? here : here.sort((a, b) => pull(b) - pull(a))
}

function WildWellRow({ w, details, onDetails, inline }: { w: WildWell; details: boolean; onDetails: () => void; inline: boolean }): JSX.Element {
  const keys = wildKeysOf(w)
  // One word for both members, so the store is asked for a string, never a new array.
  const pulling = useWellPull((s) => keys.map((k) => (s.warned.has(k) ? '1' : '0')).join(''))
  const pulls = [...pulling].map((c) => c === '1')
  const me = useCyberspace((s) => s.identity.pubkey)
  // A draft-era watch of this id was of a well that has moved: this one is not watched (lib/wildWells/watch.ts WELL_NAME).
  const watched = useWildWatch((s) => s.owner === me && currentMark(s.record, w.id) !== null)
  const can = isWildId(w.id)
  const cores = w.core === 1 ? '1 CORE' : `${w.core} CORES`
  return (
    <li className="presence__row auroralist__row welllist__row welllist__row--wild">
      <span className="welllist__wild-mark" aria-hidden><CircleLetterG size={20} strokeWidth={2} /></span>
      <span className="presence__name auroralist__name">{`${wildSizeWords(w).toUpperCase()} WILD WELL`}<span className="wellcode wellcode--name">{wildCode(w.id)}</span></span>
      {/* Its facts on one line (a pair's two wells are alike), then its actions: at the line's end where there is room, a
          line of their own where not. Bordered, as every choice in the panel is (owner, 2026-12-27: "I hate buttons
          without borders"). */}
      <span className="welllist__wells">
        <span className="welllist__well">
          {/* Each of its wells' "Pulling you" place where a placed well's is, at the start of its facts line under the
              mark; a pair's two stacked there, in order. */}
          {keys.length === 1 ? <PullPlace pulls={pulls[0]} size={18} /> : (
            <span className="welllist__pulls">{keys.map((k, i) => <PullPlace key={k} pulls={pulls[i]} size={14} />)}</span>
          )}
          <span className="welllist__size">{cores}</span>
          <PullShown s={w.strength} />
          <span className="auroralist__acts welllist__wildacts">
            <button
              type="button"
              className={`auroralist__choice welllist__wildact chamfered${details ? ' is-on' : ''}`}
              aria-expanded={details}
              disabled={!can}
              onClick={onDetails}
            ><Info size={13} strokeWidth={2.25} aria-hidden />DETAILS</button>
            <button
              type="button"
              className={`auroralist__choice welllist__wildact chamfered${watched ? ' is-on' : ''}`}
              aria-pressed={watched}
              disabled={!can}
              onClick={() => void setWildWatch(w.id, !watched)}
            ><Binoculars size={13} strokeWidth={2.25} aria-hidden />{watched ? 'UNWATCH' : 'WATCH'}</button>
            {/* TARGET needs no real id: the well itself is followed, a test copy as well. */}
            <WellTargetButton target={() => ({ kind: 'wild', id: w.id, well: w })} className="welllist__wildact" />
          </span>
        </span>
      </span>
      {details && can && inline && <WildDetails id={w.id} />}
    </li>
  )
}

/** DETAILS: the well as the CODEX's WELLS row shows it (terrain/BagCodexWells.tsx WellDetails), watched or not, worked out again each second while open. */
function WildDetails({ id, card = false }: { id: string; card?: boolean }): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const mark = useWildWatch((s) => (s.owner === me ? currentMark(s.record, id) : null))
  const [now, setNow] = useState(() => wildClock.now())
  useEffect(() => { const t = setInterval(() => setNow(wildClock.now()), WELLS_TICK_MS); return () => clearInterval(t) }, [])
  // Opened at the foot of the list: the list scrolls to show them, never past DETAILS and WATCH; nothing else moves.
  const at = useRef<HTMLSpanElement>(null)
  useEffect(() => { if (!card) showDetails(at.current) }, [card])
  // No TARGET in them: the well's row has it, beside DETAILS.
  if (card) return <div className="hudplate chamfered welllist__card" role="region" aria-label="Wild well details"><WellDetails id={id} mark={mark} now={now} artPx={CARD_ART_PX} target={false} speed="live" /></div>
  return <span ref={at} className="welllist__details"><WellDetails id={id} mark={mark} now={now} target={false} speed="live" /></span>
}

/**
 * A list that snaps to its rows' starts (a phone on its side) ends with room enough under its last row for that row to
 * rise to the top, while the list scrolls at all: every stop is a row's start, never a row cut at the top. And while it
 * scrolls, it is only as tall as the whole rows that fit in it, so no row is cut at its foot either (a shorter phone on
 * its side, 812 by 375: one row whole, the next under the edge). Kept up as the list, its rows or the screen change;
 * nothing cut and nothing under it while it does not scroll, or off.
 */
export function whole(el: HTMLUListElement | null, on: boolean): (() => void) | undefined {
  if (!el || typeof el.getBoundingClientRect !== 'function') return
  const fit = (): void => {
    // The list's height with nothing cut, CSS px: the cut taken off to read it and put back in the same moment, so
    // nothing is drawn between and a cut that stays the same is no change at all.
    const cut = el.style.maxHeight
    if (cut) el.style.maxHeight = ''
    const room = el.clientHeight
    const rows = Array.from(el.children) as HTMLElement[]
    // Where its rows start from: inside its border, as its height is read; scrolled or not.
    const top = el.getBoundingClientRect().top + (el.clientTop || 0) - (el.scrollTop || 0)
    let end = 0
    if (on && el.scrollHeight - (parseFloat(el.style.paddingBottom) || 0) > room + 1) {
      for (const r of rows) {
        const bottom = r.getBoundingClientRect().bottom - top
        if (bottom <= room + 1) end = Math.max(end, Math.min(bottom, room))
      }
    }
    const limit = end > 0 ? `${Math.round(end)}px` : ''
    if (limit) el.style.maxHeight = limit
    const last = el.lastElementChild as HTMLElement | null
    const pad = parseFloat(el.style.paddingBottom) || 0
    const content = el.scrollHeight - pad
    const want = on && last && content > el.clientHeight + 1 ? Math.max(0, el.clientHeight - last.offsetHeight) : 0
    if (Math.abs(want - pad) > 0.5) el.style.paddingBottom = want ? `${want}px` : ''
  }
  fit()
  if (!on) return
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
  ro?.observe(el)
  for (const c of el.children) ro?.observe(c)
  const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { for (const c of el.children) ro?.observe(c); fit() })
  mo?.observe(el, { childList: true })
  // The screen changed (turned, resized): worked out again.
  if (typeof window !== 'undefined') window.addEventListener('resize', fit)
  return () => { ro?.disconnect(); mo?.disconnect(); if (typeof window !== 'undefined') window.removeEventListener('resize', fit); el.style.paddingBottom = ''; el.style.maxHeight = '' }
}

/**
 * The details card's picture on a phone on its side, CSS px: smaller than a row's, so the card ends above the reticle and
 * leaves the width to the one table of facts beside it.
 */
const CARD_ART_PX = 32
/** A phone on its side (as the stylesheet's short landscape): no room under the list, so the details open beside it. */
const SIDEWAYS = '(orientation: landscape) and (max-height: 520px)'
function useSideways(): boolean {
  const query = (): MediaQueryList | null => (typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(SIDEWAYS) : null)
  const [on, setOn] = useState(() => query()?.matches ?? false)
  useEffect(() => {
    const q = query()
    if (!q) return
    const change = (): void => setOn(q.matches)
    change()
    q.addEventListener?.('change', change)
    return () => q.removeEventListener?.('change', change)
  }, [])
  return on
}

/**
 * Details just opened under a row: the list scrolls only as far as it takes to show them whole, and never past the
 * row's buttons, so DETAILS and WATCH stay in view (on a short screen the rest scrolls inside the list).
 */
function showDetails(el: HTMLElement | null): void {
  const row = el?.closest?.('li')
  const list = row?.closest?.('ul')
  const acts = row?.querySelector?.('.auroralist__acts')
  if (!el || !row || !list || !acts || typeof el.getBoundingClientRect !== 'function') return
  const short = el.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom
  const room = acts.getBoundingClientRect().top - list.getBoundingClientRect().top
  const by = Math.min(short, room)
  if (by > 0) list.scrollTop += by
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
        <button type="button" className="auroralist__act auroralist__act--word chamfered" disabled={busy} onClick={() => void unmute()} title="Remove it from your mute list">
          <Undo2 size={13} strokeWidth={2.25} aria-hidden />{busy ? 'SIGNING…' : 'UNMUTE'}
        </button>
      </span>
      {refusal && <span className="auroralist__refusal" role="status">{refusal}</span>}
    </li>
  )
}

const NO_SANDBOX: SandboxWell[] = []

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
  const wellOwners = useGravityWells((s) => s.owners)
  const wellsOff = useGravityWells((s) => s.off)
  const wellRoom = useGravityWells((s) => s.room?.lookupId ?? '')
  useGravityWells((s) => s.version)
  // The wells that reach you now, by the walk itself: what the chip counts, and its warning while there is one.
  // A well just changed or picked up still pulls while it eases out: the triangle says so, the number counts only wells listed.
  // Landed or not, the triangle is on while any well pulls you (wellPull.ts), and the chip grows to hold it.
  // With gravity off the triangle is an outline for the wells that would pull you, and the number counts as it did: only
  // wells that pull you.
  const pulls = useWellPull((s) => (s.on ? s.wells : NO_KEYS))
  const pulled = useWellPull((s) => s.warned.size > 0)
  const pullOn = useWellPull((s) => s.on)
  // Docked in a parking orbit (store/shipOrbit.ts; owner, 2026-12-31): the triangle's place holds the orbit mark instead.
  const docked = useOrbitDocked((s) => s.docked)
  const wild = useWildHere((s) => s.wells)
  // The sandbox's wells (`?wellbuild=1`) while one reaches you: they pull as any well does, so the chip says so too.
  const sandboxWells = useWellBuilds((s) => s.wells)
  const reach = useWellPull((s) => s.wells)
  const warned = useWellPull((s) => s.warned)
  const sandbox = sandboxWells.length === 0 ? NO_SANDBOX : sandboxHere(sandboxWells, new Set([...reach, ...warned]))
  const reaching = wellOwners.reduce((n, o) => n + o.wells.filter((w) => pulls.has(wellKey(w))).length, 0) + wild.filter((w) => wildKeysOf(w).some((k) => pulls.has(k))).length + sandbox.filter((w) => pulls.has(w.key)).length
  useEffect(() => followWildHere(), [])
  useEffect(() => { loadWildWatch() }, [me])
  const open = useStatusPanelOpen('auroras')
  const [picking, setPicking] = useState(false)
  // The wild well whose DETAILS are open, one at a time: under its row, or on a phone on its side in a card beside the panel.
  const [detailsOf, setDetailsOf] = useState<string | null>(null)
  const sideways = useSideways()
  useEffect(() => { if (!open) setDetailsOf(null) }, [open])
  const wrap = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  // On a phone on its side the list scrolls a whole row at a time: room under the last row lets it rise to the top too.
  useLayoutEffect(() => whole(list.current, open && sideways), [open, sideways, picking])
  const lookupId = room?.lookupId ?? ''
  const active = standing.filter((a) => a.owner === me || !auroraMuted(a.owner, lookupId, muted))
  const listed = [...standing].sort((a, b) => (a.owner === me ? -1 : b.owner === me ? 1 : a.placed - b.placed || (a.owner < b.owner ? -1 : 1)))
  // Those muted one by one in this room, named by the mute list itself (store/useMutes.ts), not by a read.
  const mutedHere = [...(muted.auroras ?? [])].flatMap((k) => {
    const [owner, lookup] = k.split(':')
    return lookup === lookupId && !muted.pubkeys.has(owner) ? [owner] : []
  })
  // Gravity wells: owners with wells standing here (muted ones are left out of the read), yours first.
  const wellsListed = [...wellOwners].sort((a, b) => (a.owner === me ? -1 : b.owner === me ? 1 : (a.wells[0]?.placed ?? 0) - (b.wells[0]?.placed ?? 0)))
  // A wild well is never set aside: each one here glows.
  const wellsOn = wellsActive({ owners: wellOwners, off: wellsOff }) + wild.length + sandbox.length
  const wellCount = wellOwners.reduce((n, o) => n + o.wells.length, 0) + wild.length + sandbox.length
  const wellsMutedHere = [...(muted.wells ?? [])].flatMap((k) => {
    const [owner, lookup] = k.split(':')
    return lookup === wellRoom && !muted.pubkeys.has(owner) && !wellOwners.some((o) => o.owner === owner) ? [owner] : []
  })
  const shown = !tutorial && (active.length > 0 || wellCount > 0)
  const own = ownHere()
  useEscape('chip', open && shown, () => { if (picking) setPicking(false); else setStatusPanel('auroras', false) })
  useEffect(() => { if (!shown && open) setStatusPanel('auroras', false) }, [shown, open])
  useEffect(() => { if (!open || !own) setPicking(false) }, [open, own])
  useLayoutEffect(() => {
    const el = wrap.current
    const row = el?.parentElement
    if (!el || !row) return
    // Measured as if pulled (the triangle's room in it), so the chip never goes from the row just as a well starts to pull.
    const check = (): void => {
      el.classList.add('statchip-wrap--measure')
      const fits = flareChipFits(el)
      el.classList.remove('statchip-wrap--measure')
      el.style.display = fits ? '' : 'none'
    }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(check)
    ro.observe(row)
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(check)
    mo?.observe(row, { childList: true })
    return () => { ro.disconnect(); mo?.disconnect() }
  }, [shown, active.length, wellCount > 0 || pulled])
  if (!shown) return null
  const lead = active.find((a) => a.owner === seen) ?? active[0] ?? null
  const things = active.length + wellCount
  // Only what is on you is counted: every Aurora of the room, and the wells that reach you where you stand.
  const more = active.length + reaching - 1
  // A well has no colour: the chip is white for wells alone, and dims while every well here is set aside.
  const tint = sky ?? lead?.color ?? '#ffffff'
  const glowing = active.length > 0 || wellsOn > 0
  const auroraWord = active.length === 0 ? '' : active.length === 1 ? '1 AURORA' : `${active.length} AURORAS`
  const wellWord = wellCount === 0 ? '' : wellCount === 1 ? '1 WELL' : `${wellCount} WELLS`
  const label = [auroraWord, wellWord].filter(Boolean).join(' · ')
  const said = [
    active.length === 0 ? '' : active.length === 1 ? 'an Aurora' : `${active.length} Auroras`,
    wellCount === 0 ? '' : wellCount === 1 ? 'a gravity well' : `${wellCount} gravity wells`,
  ].filter(Boolean).join(' and ')
  return (
    <div ref={wrap} className={`statchip-wrap statchip-wrap--aurora${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className={`statchip statchip--aurora chamfered${open ? ' is-open' : ''}`}
        style={{ ['--aurora' as string]: tint }}
        onClick={() => setStatusPanel('auroras', !open)}
        aria-expanded={open}
        aria-label={`${said[0].toUpperCase()}${said.slice(1)} in this room.${docked ? ' Docked in orbit.' : pulled ? (pullOn ? ' You are being pulled.' : ' A well would pull you.') : ''} Show ${things === 1 ? 'it' : 'them'}.`}
        title={label}
      >
        {/* The Aurora's Sparkles, the well's circle-letter-g (owner, 2026-12-18), each while its kind is here. */}
        {active.length > 0 && <span className={`aurora-mark${glowing ? '' : ' is-still'}`}><Sparkles size={14} strokeWidth={2.25} aria-hidden /></span>}
        {wellCount > 0 && <span className={`aurora-mark well-mark${wellsOn > 0 ? '' : ' is-still'}`}><CircleLetterG size={14} strokeWidth={2.25} aria-hidden /></span>}
        {/* Its room is kept while there could be a number: one coming as you walk never moves the row. */}
        {things > 1 && <span className="statchip__plus" style={more > 0 ? undefined : { visibility: 'hidden' }}>+{Math.max(1, more)}</span>}
        {/* The triangle's own place, the same size: docked in an orbit the cyan orbit mark breathes there instead. */}
        {(wellCount > 0 || pulled || docked) && (
          <span className={`statchip__pullslot${pulled || docked ? ' is-on' : ''}`}>
            {docked ? <Orbit className="orbitmark statchip__pull" size={18} strokeWidth={2} aria-hidden /> : pulled && <PullTriangle on={pullOn} size={18} chip />}
          </span>
        )}
      </button>
      {open && (
        <div className="hyperbar presence is-open hudplate hudpanel chamfered auroralist">
          <div className="presence__droptop">
            <span className="hyperbar__label">{picking ? 'COLOR' : label}</span>
            <span className="presence__dropacts"><ModalClose onClose={() => (picking ? setPicking(false) : setStatusPanel('auroras', false))} title="Close (Esc)" /></span>
          </div>
          {picking && own ? (
            <AuroraPicker from={own.fields.color || lastColor(me)} onDone={() => setPicking(false)} />
          ) : (
            <ul ref={list} className="presence__list auroralist__list">
              {listed.map((a) => <AuroraRow key={a.owner} a={a} me={me} lookupId={lookupId} onColor={() => setPicking(true)} />)}
              {mutedHere.filter((o) => !standing.some((a) => a.owner === o)).map((o) => <MutedRow key={o} owner={o} lookupId={lookupId} />)}
              {wellsListed.map((o) => <WellRow key={`well:${o.owner}`} o={o} me={me} lookupId={wellRoom} />)}
              {wellsMutedHere.map((o) => <MutedWellRow key={`well-muted:${o}`} owner={o} lookupId={wellRoom} />)}
              {sandbox.map((w) => <SandboxWellRow key={`sandbox:${w.key}`} w={w} />)}
              {wild.map((w) => <WildWellRow key={`wild:${w.id}`} w={w} details={detailsOf === w.id} onDetails={() => setDetailsOf(detailsOf === w.id ? null : w.id)} inline={!sideways} />)}
            </ul>
          )}
        </div>
      )}
      {open && !picking && sideways && detailsOf !== null && isWildId(detailsOf) && wild.some((w) => w.id === detailsOf) && <WildDetails key={detailsOf} id={detailsOf} card />}
    </div>
  )
}
