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
 * VIEW SPRITE keeps the view on the sprite as it goes, and ROUTE zooms out until its whole route and where it is now
 * fit the screen, the route traced (owner, 2026-12-25; store/spriteFollow.ts). Both follow it until you take the view
 * somewhere else.
 *
 * A TRAVELLER (DECK-0011 §3.8) has its home somewhere it seldom is: VIEW SPRITE goes to where it is as the button is
 * pressed, and how it is made is told in its own words. A sprite that is GONE (§4.3, lib/sprites/gone.ts) has a card
 * too, from the CODEX: what it was, how far it had got, and UNWATCH, the one way its entry ever goes.
 *
 * Every value is lib/sprites spriteDetail's, read again once a second while
 * the card is open (a sprite glides). Rows keep their place and one line
 * each, so nothing moves as the numbers do.
 */

import { PATCH_BITS, TRAIL_SEEN_ID } from '../lib/sprites/constants'
import { trailFollowerById, trailSpecimenOf } from '../lib/sprites/trailFollower'
import { wallHx } from '../lib/sprites/wallDweller'
import { hxLabel } from '../lib/hxWall'
import { formatDistance } from 'sno-core/scale'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Binoculars, ChevronRight, Eye, Route } from 'lucide-react'
import { useEscape } from '../hooks/useEscape'
import { spriteDetailNow, type SpriteDetail } from '../lib/sprites'
import { CURRENTS, T_CLASS_MIN } from '../lib/sprites/constants'
import type { Position } from '../lib/space'
import { worldNow } from '../lib/worldClock'
import { shortHex } from '../lib/time'
import { shortAxis } from '../lib/viewAt'
import { goneTravel } from '../lib/codexSprites'
import { spriteClassName, spriteFamilyName, spriteGroundName, spriteKindName } from '../lib/sprites/detail'
import { goneSprite, type GoneSprite } from '../lib/sprites/gone'
import { roomToWatch, type WatchMark } from '../lib/sprites/watch'
import { dateWords } from './MiningPanel'
import { firstSpriteTravel, showSpriteTravel, unwatchSprite, useSpriteTravel, useSpriteWatch, watchSprite, type SpriteTravel } from '../store/spriteWatch'
import { endSpriteFollow, FOLLOW_STEP_MS, followSprite, showSpriteRoute } from '../store/spriteFollow'
import { useCyberspace } from '../store/useCyberspace'
import { useTerrain } from '../store/useTerrain'
import { CopyValue } from './ui/CopyValue'
import { ModalClose } from './ui/ModalClose'
import { SpriteArt } from './SpriteArt'
import { distanceWords, gibsonsWords, sinceWords, spriteCss, spriteCssOf, spriteSideName, stirColourWords, travelWords } from './spriteLook'
import { closeSpriteCard, useSpriteCard, type StirLook } from './spriteOffer'
import { codexPlace, keepCodexPlace } from '../terrain/codexBack'
import { rarestStirColour, useStirColours } from '../store/stirColours'

/** The one line a newcomer reads first. */
export const SPRITE_INTRO = 'Sprites are the wildlife of cyberspace. Nobody made this one. It grows from the terrain and the Bitcoin chain, and everyone sees it in the same place.'

const num = (n: number): string => n.toLocaleString('en-US')
const place = (p: Position): string => `${shortAxis(p.x)}, ${shortAxis(p.y)}, ${shortAxis(p.z)}`
const planeName = (plane: 0 | 1): string => (plane === 0 ? 'dataspace' : 'ideaspace')
const gibsons = gibsonsWords

/**
 * The zoom a VIEW of a class-n sprite opens at: a resident's region about eight cells across; a traveller close, and a
 * faster one from a little further out, so that it is still in view when the look arrives.
 */
export const spriteViewScale = (n: number): number => (n >= T_CLASS_MIN ? Math.floor((n - T_CLASS_MIN) / 2) : Math.max(0, n - 3))

/** From here on a distance is said in the app's units, not counted in gibsons. */
const FAR_GIBSONS = 1_000_000n

/** How far, in a line: the distance and whether that is in sight, or why there is none. */
export function awayWords(d: SpriteDetail, yourPlane: 0 | 1): string {
  if (d.plane !== yourPlane) return `In ${planeName(d.plane)}, the other plane`
  if (d.now?.outside) return 'Past the edge of cyberspace'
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

/** Its kind in a line: its family, its class, and the name of that. */
const kindWords = (name: string, cls: number, className: string): string => `${name}, class ${cls} ${className.toLowerCase()}`

/**
 * Look at a place of the sprite's, at the zoom its class is drawn at; the card closes, and the bag under it when it was
 * opened from the CODEX, with a way back to it (terrain/codexBack.ts). The sprite itself is followed from there (store/spriteFollow.ts); its home stays put.
 */
function view(d: SpriteDetail, at: Position, home: boolean): void {
  const place = codexPlace()
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  endSpriteFollow()
  const label = `${d.name}${home ? ' home' : ''}`.toUpperCase()
  useCyberspace.getState().viewAt(at, d.plane, label, spriteViewScale(d.cls))
  if (!home) followSprite(d.id, d.plane, label)
  closeSpriteCard()
  keepCodexPlace(place, label)
}

/** ROUTE: the whole route on one screen, traced, the sprite followed; the card closes, and the bag under it. */
function route(d: SpriteDetail): void {
  const place = codexPlace()
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  const label = `${d.name} route`.toUpperCase()
  if (showSpriteRoute(d.id, label)) { closeSpriteCard(); keepCodexPlace(place, label) }
}

/** A Stirring's ROUTE: its run on one screen, traced, the one tapped followed; the card closes, and the bag under it. */
function trailRoute(id: string): void {
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  if (showSpriteRoute(id, 'STIRRING ROUTE')) closeSpriteCard()
}

/** How far ahead VIEW SPRITE aims, ms: one step of the following, which keeps up from there. */
const VIEW_AHEAD_MS = FOLLOW_STEP_MS

/** Where VIEW SPRITE goes, pressed now: where the sprite will be as the view opens, the following taking it on from there. */
export function viewSpriteAt(id: string, shown: Position, nowMs: number = Math.floor(worldNow() * 1000)): Position {
  return spriteDetailNow(id, null, nowMs + VIEW_AHEAD_MS)?.now?.at ?? spriteDetailNow(id, null, nowMs)?.now?.at ?? shown
}

/** A card's WATCH: whether this sprite is watched, its travel since, and whether one more can be (lib/sprites/watch.ts roomToWatch). */
export interface SpriteCardWatch {
  on: boolean
  travel: SpriteTravel | undefined
  room: boolean
  toggle: () => void
}

/** How a resident is made (DECK-0011 §3.2 to §3.5, §5.3), with its own numbers. */
function MadeResident({ d }: { d: SpriteDetail }): JSX.Element | null {
  const s = d.sprite
  if (s.kind !== 'resident') return null
  return (
    <>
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
    </>
  )
}

/** How a traveller is made (§3.8, §5.7): a home that rolls once for each current, and a block that moves the current. */
function MadeTraveller({ d }: { d: SpriteDetail }): JSX.Element {
  const s = d.sprite
  const current = `${d.cls}.${d.lane}`
  return (
    <>
      <p>
        It rides a current, one of {CURRENTS} that run through all of cyberspace. Every cell of cyberspace {gibsons(d.homeSide)} wide rolls once for each current, for all time, to see if a sprite is born there to ride it.
        This one rolled {num(d.ground.roll)} for current {current} and needed less than {num(d.ground.threshold)}: a 1 in {num(d.ground.oneIn)} chance.
      </p>
      <p>
        The ground where it was born has terrain K {d.ground.k}, which is hardness {d.ground.hardness}: {d.ground.name}.
        That gives it {oddsWords(d)} and makes it {spriteSideName(d.side).toLowerCase()}, wherever it goes.
      </p>
      <p>The same roll is its genome, 32 bytes that set its look and the point it was born at.</p>
      <dl className="spritecard__genome">
        <div><dt>Genome</dt><dd><CopyValue className="spritecard__copy" value={d.digest} shown={shortHex(d.digest, 10, 8)} /></dd></div>
        <div><dt>Current</dt><dd title="Its class, and which of the eight currents of that class">{current}</dd></div>
        <div><dt>Lights</dt><dd>{s.lights}</dd></div>
        <div><dt>Size</dt><dd>{s.size} of 255</dd></div>
        <div><dt>Hue</dt><dd>{s.hue} of 255</dd></div>
        <div><dt>Lineage</dt><dd>{s.lineage}</dd></div>
      </dl>
      <p>
        Each Bitcoin block sends the current somewhere new, drawn from that block&apos;s hash, and every sprite on it moves with it. It runs six hours behind the chain, so it never jumps.
      </p>
      <dl className="spritecard__genome">
        <div><dt>Block</dt><dd>{d.step ? num(d.step.block) : 'Not known yet'}</dd></div>
        <div><dt>Hash</dt><dd>{d.step ? <CopyValue className="spritecard__copy" value={d.step.hash} shown={shortHex(d.step.hash, 6, 10)} /> : 'Not known yet'}</dd></div>
        <div><dt>Heading to</dt><dd>{d.step ? place(d.step.at) : 'Not known yet'}</dd></div>
      </dl>
    </>
  )
}

/** A visitor's season in a line (DECK-0011 §3.9). */
export function seasonWords(d: SpriteDetail): string {
  const se = d.season
  if (!se) return ''
  if (se.state === 'before') return `Comes at block ${num(se.from)}`
  if (se.state === 'left') return `Left after block ${num(se.to)}`
  return `Here from block ${num(se.from)} to ${num(se.to)}`
}

/** A landfall swarm's landfall in a line (DECK-0011 §3.10). */
export function landfallWords(d: SpriteDetail): string {
  const l = d.landfall
  if (!l) return ''
  if (l.state === 'before') return `Gathers at block ${num(l.height)}`
  if (l.state === 'left') return `Was at the landfall of block ${num(l.height)}`
  return `At the landfall of block ${num(l.height)}`
}

/** Whether the sprite is in cyberspace now: a visitor out of its season is not, nor a swarm that has left its landfall. */
const isHere = (d: SpriteDetail): boolean =>
  (!d.season || d.season.state === 'here' || d.season.state === null) && (!d.landfall || d.landfall.state === 'here' || d.landfall.state === null)

/** A wall dweller's wall on its card: its hX label, as the first-person hX wall shows it (lib/sprites/wallDweller.ts wallHx). */
export const wallRow = (height: number): string => hxLabel(wallHx(height))

/** How a wall dweller is made (§3.11): a patch of a wall of h7 or more that rolls once, and a block that moves it on the wall. */
function MadeWall({ d }: { d: SpriteDetail }): JSX.Element {
  const s = d.sprite
  const w = d.wall
  return (
    <>
      <p>
        Cyberspace is cut by walls, and those of {hxLabel(PATCH_BITS)} and up stand every {gibsons(d.homeSide)}. Each of those walls is cut into squares {gibsons(d.homeSide)} on a side, and every square rolls once to see if a dweller lives there.
        This one rolled {num(d.ground.roll)} and needed less than {num(d.ground.threshold)}: a 1 in {num(d.ground.oneIn)} chance. It lives on {w ? `an ${wallRow(w.height)} wall` : 'its wall'}; the higher the wall's h, the larger the dweller and the more lights it has.
      </p>
      <p>
        The ground there has terrain K {d.ground.k}, which is hardness {d.ground.hardness}: {d.ground.name}. That makes it {spriteSideName(d.side).toLowerCase()}.
      </p>
      <dl className="spritecard__genome">
        <div><dt>Genome</dt><dd><CopyValue className="spritecard__copy" value={d.digest} shown={shortHex(d.digest, 10, 8)} /></dd></div>
        <div><dt>Wall</dt><dd>{w ? wallRow(w.height) : 'Not known yet'}</dd></div>
        <div><dt>Lights</dt><dd>{s.lights}</dd></div>
        <div><dt>Size</dt><dd>{s.size} of 255</dd></div>
        <div><dt>Hue</dt><dd>{s.hue} of 255</dd></div>
      </dl>
      <p>
        Each Bitcoin block sends it to a new point of its square, drawn from that block&apos;s hash, and it glides there along the wall. It runs six hours behind the chain, so it never jumps.
      </p>
      <dl className="spritecard__genome">
        <div><dt>Block</dt><dd>{d.step ? num(d.step.block) : 'Not known yet'}</dd></div>
        <div><dt>Hash</dt><dd>{d.step ? <CopyValue className="spritecard__copy" value={d.step.hash} shown={shortHex(d.step.hash, 6, 10)} /> : 'Not known yet'}</dd></div>
        <div><dt>Heading to</dt><dd>{d.step ? place(d.step.at) : 'Not known yet'}</dd></div>
      </dl>
    </>
  )
}

/** How a landfall swarm is made (§3.10): one in all of cyberspace, at the newest landfall. */
function MadeSwarm({ d }: { d: SpriteDetail }): JSX.Element {
  const s = d.sprite
  return (
    <>
      <p>
        Every Bitcoin block is a landfall or a port: the last bit of its merkle root says which. A landfall has a place on Earth&apos;s surface, drawn from the block&apos;s hash.
        There is one swarm in all of cyberspace, and it gathers at the newest landfall. When the next landfall comes, it leaves for that one. It runs six hours behind the chain, as every sprite does.
      </p>
      <p>
        Its genome comes from its landfall&apos;s place and block alone. The ground there has terrain K {d.ground.k}, which is hardness {d.ground.hardness}: {d.ground.name}. That makes it {spriteSideName(d.side).toLowerCase()}.
      </p>
      <dl className="spritecard__genome">
        <div><dt>Genome</dt><dd><CopyValue className="spritecard__copy" value={d.digest} shown={shortHex(d.digest, 10, 8)} /></dd></div>
        <div><dt>Landfall</dt><dd>{d.landfall ? num(d.landfall.height) : 'Not known yet'}</dd></div>
        <div><dt>Lights</dt><dd>{s.lights}</dd></div>
        <div><dt>Size</dt><dd>{s.size} of 255</dd></div>
        <div><dt>Hue</dt><dd>{s.hue} of 255</dd></div>
      </dl>
    </>
  )
}

/** How a visitor is made (§3.9): a home that rolls once a season for each slow current, and a block that moves the current. */
function MadeVisitor({ d }: { d: SpriteDetail }): JSX.Element {
  const s = d.sprite
  const se = d.season
  return (
    <>
      <p>
        Visitors come for one season, the 2,016 blocks between two changes of Bitcoin&apos;s difficulty, and then leave. Every season, every cell of cyberspace {gibsons(d.homeSide)} wide rolls once for each of the eight slowest currents to see if a visitor comes there.
        This one rolled {num(d.ground.roll)} on current {d.cls}.{d.lane} and needed less than {num(d.ground.threshold)}: a 1 in {num(d.ground.oneIn)} chance.
      </p>
      <p>
        The ground where it came in has terrain K {d.ground.k}, which is hardness {d.ground.hardness}: {d.ground.name}.
        That gives it {oddsWords(d)} and makes it {spriteSideName(d.side).toLowerCase()}. Every visitor of one season is of the same kind.
      </p>
      <dl className="spritecard__genome">
        <div><dt>Genome</dt><dd><CopyValue className="spritecard__copy" value={d.digest} shown={shortHex(d.digest, 10, 8)} /></dd></div>
        <div><dt>Season</dt><dd>{se ? `${num(se.from)} to ${num(se.to)}` : 'Not known yet'}</dd></div>
        <div><dt>Current</dt><dd title="Its class, and which of the eight currents of that class">{d.cls}.{d.lane}</dd></div>
        <div><dt>Lights</dt><dd>{s.lights}</dd></div>
        <div><dt>Size</dt><dd>{s.size} of 255</dd></div>
        <div><dt>Hue</dt><dd>{s.hue} of 255</dd></div>
      </dl>
      <p>
        Each Bitcoin block sends its current somewhere new, drawn from that block&apos;s hash, and it moves with it. It runs six hours behind the chain, so it never jumps.
      </p>
      <dl className="spritecard__genome">
        <div><dt>Block</dt><dd>{d.step ? num(d.step.block) : 'Not known yet'}</dd></div>
        <div><dt>Hash</dt><dd>{d.step ? <CopyValue className="spritecard__copy" value={d.step.hash} shown={shortHex(d.step.hash, 6, 10)} /> : 'Not known yet'}</dd></div>
        <div><dt>Heading to</dt><dd>{d.step ? place(d.step.at) : 'Not known yet'}</dd></div>
      </dl>
    </>
  )
}

/** What a gone sprite's card opens with. */
export const GONE_INTRO = 'This sprite is gone. The rules that decide where sprites live changed in December 2026, and its home is empty now. What you kept of it stays here.'

/** The card of a sprite that is no longer there: what it was, and what this device had of it. No VIEW: there is nothing to look at. */
export function GoneSpriteCardView({ sprite: g, mark, onClose, onUnwatch }: { sprite: GoneSprite; mark: WatchMark | undefined; onClose: () => void; onUnwatch: () => void }): JSX.Element {
  const name = spriteKindName(g)
  const got = mark ? goneTravel(mark) : null
  return (
    <div className="modal modal--top" role="dialog" aria-modal="true" aria-label={`Sprite, gone: ${name}`} onPointerDown={onClose}>
      <div className="modal__card spritecard is-gone chamfered" style={{ '--sprite': spriteCss(g.side, g.hardness, g.hue) } as CSSProperties} onPointerDown={(e) => e.stopPropagation()}>
        <div className="spritecard__scroll">
          <div className="spritecard__head">
            <span className="spritecard__pic"><SpriteArt sprite={g} /></span>
            <div className="spritecard__titles">
              <span className="spritecard__badge">SPRITE, GONE</span>
              <h2 className="spritecard__name">{name}</h2>
            </div>
            <ModalClose onClose={onClose} />
          </div>
          <p className="spritecard__intro">{GONE_INTRO}</p>
          <dl className="spritecard__rows">
            <div><dt>Kind</dt><dd>{kindWords(name, g.n, spriteClassName(g.n))}</dd></div>
            <div><dt>Lights</dt><dd>{g.lights}, size {g.size} of 255</dd></div>
            <div><dt>Color</dt><dd><span className="spritedot" aria-hidden />{spriteSideName(g.side)}, from {spriteGroundName(g.hardness)}</dd></div>
            {mark && <div><dt>Traveled</dt><dd>{got === null ? 'Not known' : distanceWords(got)}</dd></div>}
            {mark && <div><dt>Watched</dt><dd>Since {dateWords(Math.floor(mark.at / 1000))}</dd></div>}
            <div><dt>Id</dt><dd><CopyValue className="spritecard__copy" value={g.id} shown={shortHex(g.id, 8, 10)} /></dd></div>
          </dl>
          {mark && (
            <div className="spritecard__acts">
              <button type="button" className="spritecard__view spritecard__watch chamfered is-on" aria-pressed onClick={onUnwatch}>
                <Binoculars size={13} strokeWidth={2.25} aria-hidden />UNWATCH
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * A Stirring's card: the kind's, since one has no id of its own (lib/sprites/trailFollower.ts). It names the kind and
 * its family as the other cards do, says what it is, and why someone else may not see the same ones, in a player's words.
 */
export function TrailCardView({ stir, onClose, onRoute }: { stir: StirLook; onClose: () => void; onRoute?: () => void }): JSX.Element {
  // A Stirring has no id: the card is the kind's, drawn in the colour of the one tapped.
  const s = trailSpecimenOf(stir.colour)
  const name = spriteKindName(s)
  return (
    <div className="modal modal--top" role="dialog" aria-modal="true" aria-label={`Sprite: ${name}`} onPointerDown={onClose}>
      <div className="modal__card spritecard chamfered" style={{ '--sprite': spriteCssOf(s) } as CSSProperties} onPointerDown={(e) => e.stopPropagation()}>
        <div className="spritecard__scroll">
          <div className="spritecard__head">
            <span className="spritecard__pic"><SpriteArt sprite={s} /></span>
            <div className="spritecard__titles">
              <span className="spritecard__badge">SPRITE</span>
              <h2 className="spritecard__name">{name}</h2>
            </div>
            <ModalClose onClose={onClose} />
          </div>
          <p className="spritecard__intro">
            A Stirring is a small swarm of lights that crawls along a route, one gibson after another lighting up and dimming, and back. Its colour is its own: white is the most common, and rarer colours turn up less often. Stirrings appear where several other people have travelled in the last day, though not on every such route; now and then one follows your own trail.
          </p>
          {stir.own ? <p className="spritecard__intro">This one follows your own trail.</p> : null}
          <dl className="spritecard__rows">
            <div><dt>Kind</dt><dd>{name}</dd></div>
            <div><dt>Color</dt><dd>{stirColourWords(stir.colour)}</dd></div>
            <div><dt>Family</dt><dd>{spriteFamilyName(s.family)}</dd></div>
            <div><dt>Where</dt><dd>{stir.own ? 'Your own trail' : 'Routes several people travel'}</dd></div>
            <div><dt>Stays</dt><dd>A day after the hops</dd></div>
          </dl>
          {/* ROUTE, as on every sprite card: the run the one tapped crawls along, traced, and where it is now. */}
          <div className="spritecard__acts">
            <button type="button" className="spritecard__view spritecard__route spritecard__route--alone chamfered" disabled={!onRoute} onClick={onRoute}><Route size={13} strokeWidth={2.25} aria-hidden />ROUTE</button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function SpriteCardView({ detail: d, yourPlane, onClose, onView, onRoute, watch }: { detail: SpriteDetail; yourPlane: 0 | 1; onClose: () => void; onView: (at: Position, home: boolean) => void; onRoute?: () => void; watch?: SpriteCardWatch }): JSX.Element {
  const colour = spriteCss(d.side, d.ground.hardness, d.sprite.hue)
  return (
    <div className="modal modal--top" role="dialog" aria-modal="true" aria-label={`Sprite: ${d.name}`} onPointerDown={onClose}>
      <div className="modal__card spritecard chamfered" style={{ '--sprite': colour } as CSSProperties} onPointerDown={(e) => e.stopPropagation()}>
        <div className="spritecard__scroll">
          <div className="spritecard__head">
            <span className="spritecard__pic"><SpriteArt sprite={d.sprite} /></span>
            <div className="spritecard__titles">
              <span className="spritecard__badge">SPRITE</span>
              <h2 className="spritecard__name">{d.name}</h2>
            </div>
            <ModalClose onClose={onClose} />
          </div>
          <p className="spritecard__intro">{SPRITE_INTRO}</p>

          <dl className="spritecard__rows">
            <div><dt>Kind</dt><dd>{d.landfall || d.wall ? d.name : kindWords(d.name, d.cls, d.className)}</dd></div>
            {d.landfall
              ? <div><dt>Landfall</dt><dd>{landfallWords(d)}</dd></div>
              : d.wall
              ? <div><dt>Wall</dt><dd title="It never leaves its wall">{wallRow(d.wall.height)}</dd></div>
              : <div><dt>Range</dt><dd title="It roams this far and never leaves">{gibsons(d.range)} wide, {d.rangeWords}</dd></div>}
            <div><dt>Lights</dt><dd>{d.lights}, size {d.size} of 255</dd></div>
            <div><dt>Color</dt><dd><span className="spritedot" aria-hidden />{spriteSideName(d.side)}, from {d.ground.name}</dd></div>
            <div><dt>{d.landfall ? 'Where' : 'Home'}</dt><dd title={d.landfall ? `Its landfall, in ${planeName(d.plane)}` : d.kind === 'traveller' ? `Where it was born, in ${planeName(d.plane)}. It is seldom there` : `The middle of its home in ${planeName(d.plane)}`}>{place(d.homePoint)}</dd></div>
            {d.season && <div><dt>Season</dt><dd>{seasonWords(d)}</dd></div>}
            {/* A swarm never moves on its landfall: its LANDFALL row names its block and whether it is there, so no NOW or BLOCK. */}
            {!d.landfall && <div><dt>Now</dt><dd>{!isHere(d) ? 'Not in cyberspace' : d.now ? (d.now.outside ? 'Past the edge of cyberspace' : place(d.now.at)) : 'Not known yet'}</dd></div>}
            <div><dt>Distance</dt><dd>{d.landfall?.state === 'left' ? 'Gone to a newer landfall' : d.landfall?.state === 'before' ? 'Not here yet' : isHere(d) ? awayWords(d, yourPlane) : 'Not in cyberspace'}</dd></div>
            {!d.landfall && <div><dt>Block</dt><dd>{d.now ? `${d.now.state === 'hold' ? 'Resting' : 'Gliding'}, following block ${num(d.now.block)}` : 'Not known yet'}</dd></div>}
            <div><dt>Id</dt><dd><CopyValue className="spritecard__copy" value={d.id} shown={shortHex(d.id, 8, 10)} /></dd></div>
          </dl>
          {/* Pairs of half-width buttons, as every card's (owner taste, 2026-11-15): the two VIEWs, then ROUTE and WATCH. */}
          <div className="spritecard__acts">
            <button type="button" className="spritecard__view chamfered" onClick={() => onView(d.homePoint, true)}><Eye size={13} strokeWidth={2.25} aria-hidden />{d.landfall ? 'VIEW LANDFALL' : 'VIEW HOME'}</button>
            <button type="button" className="spritecard__view chamfered" disabled={!d.now || d.now.outside || !isHere(d)} onClick={() => { if (d.now) onView(d.now.at, false) }}><Eye size={13} strokeWidth={2.25} aria-hidden />VIEW SPRITE</button>
            <button type="button" className="spritecard__view spritecard__route chamfered" disabled={!onRoute || !d.now || d.now.outside || !isHere(d)} onClick={onRoute}><Route size={13} strokeWidth={2.25} aria-hidden />ROUTE</button>
            {/* WATCH, and beside it what watching shows: its place is kept either way, so nothing moves. */}
            {watch && !d.landfall && !d.wall && (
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
            {d.landfall ? <MadeSwarm d={d} /> : d.wall ? <MadeWall d={d} /> : d.season ? <MadeVisitor d={d} /> : d.kind === 'traveller' ? <MadeTraveller d={d} /> : <MadeResident d={d} />}
          </details>
        </div>
      </div>
    </div>
  )
}

/** How often an open card asks again whether the Stirring tapped is still drawn, ms: as often as the scene asks for the hops. */
export const STIR_RECHECK_MS = 2000

/**
 * Whether the Stirring `id` is still drawn (lib/sprites/trailFollower.ts trailFollowerById), asked again every
 * STIR_RECHECK_MS while the card is open: its leg dropped, or its route no longer stirring once the day turns, dims ROUTE.
 */
function useTrailDrawn(id: string | undefined): boolean {
  const [drawn, setDrawn] = useState(() => id !== undefined && trailFollowerById(id) !== null)
  useEffect(() => {
    if (id === undefined) { setDrawn(false); return }
    const check = (): void => setDrawn(trailFollowerById(id) !== null)
    check()
    const t = setInterval(check, STIR_RECHECK_MS)
    return () => clearInterval(t)
  }, [id])
  return drawn
}

function SpriteCard({ id }: { id: string }): JSX.Element | null {
  useEscape('modal', id === TRAIL_SEEN_ID, closeSpriteCard)
  const stir = useSpriteCard((c) => c.stir)
  const owner = useCyberspace((c) => c.identity.pubkey)
  useStirColours((c) => c.version)
  // From a tap, the one tapped; from the CODEX, the rarest colour you have seen one in (white when none).
  const drawn = useTrailDrawn(id === TRAIL_SEEN_ID ? stir?.id : undefined)
  if (id === TRAIL_SEEN_ID) {
    // ROUTE for the one tapped, while it is still drawn; from the CODEX there is no one Stirring to show.
    const tapped = stir?.id !== undefined && drawn ? stir.id : null
    return <TrailCardView stir={stir ?? { colour: rarestStirColour(owner), own: false }} onClose={closeSpriteCard} onRoute={tapped ? () => trailRoute(tapped) : undefined} />
  }
  return <ResidentCard id={id} />
}

function ResidentCard({ id }: { id: string }): JSX.Element | null {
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
  // While it is open a watched sprite's travel is kept fresh, its own sprite's distance worked out first. The card
  // marks nothing as seen: the click on the light did (store/spriteWatch.ts), or the list it was opened from had it.
  useEffect(() => showSpriteTravel(), [])
  useEffect(() => { firstSpriteTravel('card', [id]); return () => firstSpriteTravel('card', []) }, [id])
  const me = useCyberspace((s) => s.identity.pubkey)
  const mark = useSpriteWatch((s) => (s.owner === me ? s.record.watched[id] : undefined))
  // Logged out there is nowhere to keep a watch: the button is dimmed, as when the list is full.
  const room = useSpriteWatch((s) => me !== '' && s.owner === me && roomToWatch(s.record))
  const travel = useSpriteTravel((s) => s.byId[id])
  // An id that names no sprite now (from the CODEX): what is left of it, or nothing to show.
  const gone = detail ? null : goneSprite(id)
  useEffect(() => { if (!detail && !gone) closeSpriteCard() }, [detail, gone])
  if (!detail) return gone && <GoneSpriteCardView sprite={gone} mark={mark} onClose={closeSpriteCard} onUnwatch={() => { unwatchSprite(id); closeSpriteCard() }} />
  const watch: SpriteCardWatch = {
    on: mark !== undefined,
    // Before the first reading of its path, the mark's own block stands.
    travel: travel ?? (mark ? { gibsons: null, block: mark.block } : undefined),
    room,
    toggle: () => { if (mark) unwatchSprite(id); else watchSprite(id, detail.now ? { block: detail.now.block, units: detail.now.units } : null) },
  }
  return <SpriteCardView detail={detail} yourPlane={plane} onClose={closeSpriteCard} onView={(at, home) => view(detail, home ? at : viewSpriteAt(id, at), home)} onRoute={() => route(detail)} watch={watch} />
}

export function SpriteModal(): JSX.Element | null {
  const id = useSpriteCard((s) => s.id)
  return id ? <SpriteCard id={id} /> : null
}
