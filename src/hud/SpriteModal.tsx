/**
 * SpriteModal.tsx - a sprite's card: what a tap on a sprite, then its chip or
 * Y, opens (owner, 2026-12-19: "a simple modal showing the sprite's details,
 * kind, terrain derivation, home, etc etc", and "right now people are going
 * to be freaked out seeing sprites for the first time so i want the chip so
 * they can tap and read about it").
 *
 * This is where a newcomer learns what a sprite is, so the card opens with
 * one plain line (DECK-0011's abstract: the wildlife of cyberspace, from the
 * terrain and the chain, no author). Then a few labelled rows: its kind, its
 * range, its lights, its colour, its home, where it is now, how far from
 * you, the block it is following, its id (tap to copy); VIEW HOME and VIEW
 * SPRITE look at either place. How it is made, with the real numbers, is
 * folded away under them.
 *
 * WATCH (owner, 2026-12-19: "WATCH sounds good. proceed") is how a sprite is
 * bookmarked: under the two VIEWs, with how far it has travelled since
 * beside it once it is watched, and the block it was following then
 * (store/spriteWatch.ts; this device's own record, never published). The
 * readout's place is kept whether or not it is watched, so WATCH moves
 * nothing. Watched sprites are listed in the CODEX, under SPRITES.
 *
 * Every value is lib/sprites spriteDetail's, read again once a second while
 * the card is open (a sprite glides). Rows keep their place and one line
 * each, so nothing moves as the numbers do.
 */

import { formatDistance } from 'sno-core/scale'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Binoculars, ChevronRight, Eye } from 'lucide-react'
import { useEscape } from '../hooks/useEscape'
import { spriteDetailNow, type SpriteDetail } from '../lib/sprites'
import type { Position } from '../lib/space'
import { shortHex } from '../lib/time'
import { shortAxis } from '../lib/viewAt'
import { MAX_WATCHED } from '../lib/sprites/watch'
import { firstSpriteTravel, noteSpritesSeen, showSpriteTravel, unwatchSprite, useSpriteTravel, useSpriteWatch, watchSprite, type SpriteTravel } from '../store/spriteWatch'
import { useCyberspace } from '../store/useCyberspace'
import { useTerrain } from '../store/useTerrain'
import { CopyValue } from './ui/CopyValue'
import { ModalClose } from './ui/ModalClose'
import { gibsonsWords, sinceWords, spriteCss, spriteSideName, travelWords } from './spriteLook'
import { closeSpriteCard, useSpriteCard } from './spriteOffer'

/** The one line a newcomer reads first. */
export const SPRITE_INTRO = 'Sprites are the wildlife of cyberspace. Nobody made this one. It grows from the terrain and the Bitcoin chain, and everyone sees it in the same place.'

const num = (n: number): string => n.toLocaleString('en-US')
const place = (p: Position): string => `${shortAxis(p.x)}, ${shortAxis(p.y)}, ${shortAxis(p.z)}`
const planeName = (plane: 0 | 1): string => (plane === 0 ? 'dataspace' : 'ideaspace')
const gibsons = gibsonsWords

/** The zoom a VIEW of a class-n sprite opens at: its region about eight cells across, where its class is drawn. */
export const spriteViewScale = (n: number): number => Math.max(0, n - 3)

/** From here on a distance is said in the app's units, not counted in gibsons. */
const FAR_GIBSONS = 1_000_000n

/** How far, in a line: the distance and whether that is in sight, or why there is none. */
export function awayWords(d: SpriteDetail, yourPlane: 0 | 1): string {
  if (d.plane !== yourPlane) return `In ${planeName(d.plane)}, the other plane`
  if (!d.away) return 'Not known yet'
  // A sprite opened from the CODEX can be most of cyberspace away: past a million gibsons the count would not fit the
  // row, so it is said as every other distance in the app is (sno-core formatDistance: "1.2 km").
  const far = d.away.gibsons >= FAR_GIBSONS ? formatDistance(d.away.gibsons).replace(/^\d{4,}(?=[.\s])/, (n) => Number(n).toLocaleString('en-US')) : gibsons(d.away.gibsons)
  return `${far} from you${d.away.inSight ? ', in sight' : ''}`
}

/** The ground's effect on the odds, in words. */
function oddsWords(d: SpriteDetail): string {
  const m = d.ground.multiplier
  return m === 1 ? 'the plain odds' : `${m === 2 ? 'twice' : `${m} times`} the plain odds`
}

/** Look at a place of the sprite's, at the zoom its class is drawn at; the card closes, and the bag under it when it was opened from the CODEX. */
function view(d: SpriteDetail, at: Position, home: boolean): void {
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  useCyberspace.getState().viewAt(at, d.plane, `${d.name}${home ? ' home' : ''}`.toUpperCase(), spriteViewScale(d.cls))
  closeSpriteCard()
}

/** A card's WATCH: whether this sprite is watched, its travel since, and whether one more can be (lib/sprites/watch.ts MAX_WATCHED). */
export interface SpriteCardWatch {
  on: boolean
  travel: SpriteTravel | undefined
  room: boolean
  toggle: () => void
}

export function SpriteCardView({ detail: d, yourPlane, onClose, onView, watch }: { detail: SpriteDetail; yourPlane: 0 | 1; onClose: () => void; onView: (at: Position, home: boolean) => void; watch?: SpriteCardWatch }): JSX.Element {
  const s = d.sprite
  const colour = spriteCss(d.side, d.ground.hardness, s.hue)
  return (
    <div className="modal modal--top" role="dialog" aria-modal="true" aria-label={`Sprite: ${d.name}`} onPointerDown={onClose}>
      <div className="modal__card spritecard chamfered" style={{ '--sprite': colour } as CSSProperties} onPointerDown={(e) => e.stopPropagation()}>
        <div className="spritecard__scroll">
          <div className="spritecard__head">
            <span className="spritedot spritedot--big" aria-hidden />
            <div className="spritecard__titles">
              <span className="spritecard__badge">SPRITE</span>
              <h2 className="spritecard__name">{d.name}</h2>
            </div>
            <ModalClose onClose={onClose} />
          </div>
          <p className="spritecard__intro">{SPRITE_INTRO}</p>

          <dl className="spritecard__rows">
            <div><dt>Kind</dt><dd>{d.name}, class {d.cls} {d.className.toLowerCase()}</dd></div>
            <div><dt>Range</dt><dd title="It roams this far and never leaves">{gibsons(d.range)} wide, {d.rangeWords}</dd></div>
            <div><dt>Lights</dt><dd>{d.lights}, size {d.size} of 255</dd></div>
            <div><dt>Color</dt><dd><span className="spritedot" aria-hidden />{spriteSideName(d.side)}, from {d.ground.name}</dd></div>
            <div><dt>Home</dt><dd title={`The middle of its home in ${planeName(d.plane)}`}>{place(d.middle)}</dd></div>
            <div><dt>Now</dt><dd>{d.now ? place(d.now.at) : 'Not known yet'}</dd></div>
            <div><dt>Distance</dt><dd>{awayWords(d, yourPlane)}</dd></div>
            <div><dt>Block</dt><dd>{d.now ? `${d.now.state === 'hold' ? 'Resting' : 'Gliding'}, following block ${num(d.now.block)}` : 'Not known yet'}</dd></div>
            <div><dt>Id</dt><dd><CopyValue className="spritecard__copy" value={d.id} shown={shortHex(d.id, 8, 10)} /></dd></div>
          </dl>
          {/* Two answers, a pair of half-width buttons as every card's (owner taste, 2026-11-15). */}
          <div className="spritecard__acts">
            <button type="button" className="spritecard__view chamfered" onClick={() => onView(d.middle, true)}><Eye size={13} strokeWidth={2.25} aria-hidden />VIEW HOME</button>
            <button type="button" className="spritecard__view chamfered" disabled={!d.now} onClick={() => { if (d.now) onView(d.now.at, false) }}><Eye size={13} strokeWidth={2.25} aria-hidden />VIEW SPRITE</button>
            {/* WATCH, and beside it what watching shows: its place is kept either way, so nothing moves. */}
            {watch && (
              <>
                <button type="button" className={`spritecard__view spritecard__watch chamfered${watch.on ? ' is-on' : ''}`} aria-pressed={watch.on} disabled={!watch.on && !watch.room} onClick={watch.toggle}>
                  <Binoculars size={13} strokeWidth={2.25} aria-hidden />{watch.on ? 'UNWATCH' : 'WATCH'}
                </button>
                <div className="spritecard__travel">
                  {watch.on && (
                    <>
                      <span className="spritecard__travel-label">Traveled</span>
                      <span className="spritecard__travel-value">{travelWords(watch.travel)}</span>
                      <span className="spritecard__travel-since">since {sinceWords(watch.travel)}</span>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          <details className="spritecard__made">
            <summary><ChevronRight className="spritecard__chev" size={13} strokeWidth={2.5} aria-hidden />HOW IT IS MADE</summary>
            <p>
              Its home is a region of cyberspace {gibsons(d.range)} wide. Every region that size rolls once, for all time, to see if a sprite lives there.
              This one rolled {num(d.ground.roll)} and needed less than {num(d.ground.threshold)}: a 1 in {num(d.ground.oneIn)} chance.
            </p>
            <p>
              The ground at the middle of its home has terrain K {d.ground.k}, which is hardness {d.ground.hardness}: {d.ground.name}.
              That gives it {oddsWords(d)} and makes it {spriteSideName(d.side).toLowerCase()}.
            </p>
            <p>The same roll is its genome, 32 bytes that set its look and its habits.</p>
            <dl className="spritecard__genome">
              <div><dt>Genome</dt><dd><CopyValue className="spritecard__copy" value={d.digest} shown={shortHex(d.digest, 10, 8)} /></dd></div>
              <div><dt>Lights</dt><dd>{s.lights}</dd></div>
              <div><dt>Size</dt><dd>{s.size} of 255</dd></div>
              <div><dt>Hue</dt><dd>{s.hue} of 255</dd></div>
              <div><dt>Reach</dt><dd title="How far each block can send it, of 255">{s.reachQ} of 255</dd></div>
              <div><dt>Seeks</dt><dd title="The ground it drifts toward">hardness {s.pref}</dd></div>
              <div><dt>Season</dt><dd title="Its home drifts round a loop once every 2,016 blocks: sway, start and turns per axis">{s.amp.join(' ')} / {s.phase.join(' ')} / {s.freq.join(' ')}</dd></div>
              <div><dt>Lineage</dt><dd>{s.lineage}</dd></div>
            </dl>
            <p>
              Each Bitcoin block throws it a new target near its home, drawn from that block&apos;s hash, and it glides there. It runs six hours behind the chain, so it never jumps.
            </p>
            <dl className="spritecard__genome">
              <div><dt>Block</dt><dd>{d.step ? num(d.step.block) : 'Not known yet'}</dd></div>
              <div><dt>Hash</dt><dd>{d.step ? <CopyValue className="spritecard__copy" value={d.step.hash} shown={shortHex(d.step.hash, 6, 10)} /> : 'Not known yet'}</dd></div>
              <div><dt>Target</dt><dd>{d.step ? place(d.step.at) : 'Not known yet'}</dd></div>
              <div><dt>Home now</dt><dd>{d.home ? place(d.home.at) : 'Not known yet'}</dd></div>
            </dl>
          </details>
        </div>
      </div>
    </div>
  )
}

function SpriteCard({ id }: { id: string }): JSX.Element | null {
  const position = useCyberspace((s) => s.position)
  const plane = useCyberspace((s) => s.headPlane)
  // A sprite glides: read again once a second while the card is open.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const detail = useMemo(() => spriteDetailNow(id, { position, plane }), [id, position.x, position.y, position.z, plane, tick])
  useEscape('modal', true, closeSpriteCard)
  // A card opened is a sprite seen; and while it is open a watched sprite's travel is kept fresh.
  useEffect(() => { noteSpritesSeen([id]) }, [id])
  // Its own sprite's distance is worked out first.
  useEffect(() => showSpriteTravel(), [])
  useEffect(() => { firstSpriteTravel('card', [id]); return () => firstSpriteTravel('card', []) }, [id])
  const me = useCyberspace((s) => s.identity.pubkey)
  const mark = useSpriteWatch((s) => (s.owner === me ? s.record.watched[id] : undefined))
  // Logged out there is nowhere to keep a watch: the button is dimmed, as when the list is full.
  const room = useSpriteWatch((s) => me !== '' && s.owner === me && Object.keys(s.record.watched).length < MAX_WATCHED)
  const travel = useSpriteTravel((s) => s.byId[id])
  // An id that names no sprite (never from a tap): nothing to show.
  useEffect(() => { if (!detail) closeSpriteCard() }, [detail])
  if (!detail) return null
  const watch: SpriteCardWatch = {
    on: mark !== undefined,
    // Before the first reading of its path, the mark's own block stands.
    travel: travel ?? (mark ? { gibsons: null, block: mark.block } : undefined),
    room,
    toggle: () => { if (mark) unwatchSprite(id); else watchSprite(id, detail.now ? { block: detail.now.block, units: detail.now.units } : null) },
  }
  return <SpriteCardView detail={detail} yourPlane={plane} onClose={closeSpriteCard} onView={(at, home) => view(detail, at, home)} watch={watch} />
}

export function SpriteModal(): JSX.Element | null {
  const id = useSpriteCard((s) => s.id)
  return id ? <SpriteCard id={id} /> : null
}
