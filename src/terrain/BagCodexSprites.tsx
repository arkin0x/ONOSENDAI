/**
 * BagCodexSprites.tsx - the CODEX's SPRITES section (owner, 2026-12-19: "We need sprites section in the codex. keep
 * the codex moving"; and of WATCH: "is there a way to visualize how far a sprite has traveled since you bookmarked
 * it?"). The lists are lib/codexSprites.ts, the record store/spriteWatch.ts: this device's own, per identity, never
 * published, so nothing here is pinned and there is no pin line.
 *
 * - WATCHING: each sprite you WATCH, a row: its picture, its kind, how far it has travelled since you began and the
 *   block it was following then. The distance is the engine's own (lib/sprites/watch.ts), kept fresh while the
 *   section is open.
 * - KINDS: every kind of sprite there is in a family of two kinds or more (none yet: no section), each its own entry: once you have seen one of it, its picture, its name and
 *   the day you first saw one; until then a dark silhouette with no name, as any CODEX entry not yet found. A seen one
 *   tapped opens the card of the first you saw (lib/codexSprites.ts kindTiles).
 * - DRIFTERS, NEBULA FLOCKS, CORE SPRITES, VISITORS: every sprite you have seen, the CODEX's own tiles: its picture (its
 *   lights, in its colour), its name and the day you first saw it. A watched one carries the binoculars.
 *
 * GONE: one that the rules of 2026-12-21 left without a home (DECK-0011 §4.3) keeps its place in both lists, after the
 * others, dim and marked GONE: a row with how far it had got and the day you began to watch, a tile with the day you
 * first saw it.
 *
 * A row or a tile tapped opens the sprite's card (hud/SpriteModal.tsx), over the bag. A family with none seen is its
 * heading and its count alone, as LANDFALLS before a first landfall.
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { heightWords } from '../lib/codex'
import { goneTravel, kindTiles, spriteGroups, watchRows, type KindTile, type SpriteTile, type WatchRow } from '../lib/codexSprites'
import { spriteClassName, spriteKindName, spriteRangeWords } from '../lib/sprites/detail'
import { useCyberspace } from '../store/useCyberspace'
import { firstSpriteTravel, loadSprites, showSpriteTravel, useSpriteTravel, useSpriteWatch, type SpriteTravel } from '../store/spriteWatch'
import { dateWords } from '../hud/MiningPanel'
import { KindSilhouette, SpriteArt } from '../hud/SpriteArt'
import { distanceWords, sinceWords, travelWords } from '../hud/spriteLook'
import { openSpriteCard } from '../hud/spriteOffer'
import { TRAIL_SEEN_ID } from '../lib/sprites/constants'
import { stirColourOf } from '../lib/sprites/stirring'
import { trailSpecimenOf } from '../lib/sprites/trailFollower'
import { rarestStirColour, useStirColours } from '../store/stirColours'
import { codexList } from './codexBack'

/** The first letter a capital: a row's value begins its line. */
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

export function CodexSprites(): JSX.Element {
  const me = useCyberspace((s) => s.identity.pubkey)
  const owner = useSpriteWatch((s) => s.owner)
  const record = useSpriteWatch((s) => s.record)
  const travel = useSpriteTravel((s) => s.byId)
  // The record as stored (another tab may have watched since), and the distances kept fresh while this is open.
  useEffect(() => { loadSprites() }, [me])
  useEffect(() => showSpriteTravel(), [])
  const mine = owner === me ? record : null
  const rows = useMemo(() => (mine ? watchRows(mine) : []), [mine])
  // The rows in view have their distances worked out first (the list's own order where the browser cannot say).
  const list = useRef<HTMLUListElement | null>(null)
  const rowIds = rows.map((r) => r.id).join(',')
  useEffect(() => {
    const ids = rowIds ? rowIds.split(',') : []
    const el = list.current
    if (!el || typeof IntersectionObserver === 'undefined') { firstSpriteTravel('codex', ids); return () => firstSpriteTravel('codex', []) }
    const inView = new Set<string>()
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) { const id = (e.target as HTMLElement).dataset.sprite; if (!id) continue; if (e.isIntersecting) inView.add(id); else inView.delete(id) }
      firstSpriteTravel('codex', ids.filter((id) => inView.has(id)))
    })
    for (const li of Array.from(el.children)) seen.observe(li)
    return () => { seen.disconnect(); firstSpriteTravel('codex', []) }
  }, [rowIds])
  const groups = useMemo(() => spriteGroups(mine ?? { watched: {}, seen: {} }), [mine])
  const kinds = useMemo(() => kindTiles(mine ?? { seen: {} }), [mine])
  const kindsFound = kinds.filter((k) => k.count > 0).length
  return (
    <div className="codex__scroll codex__scroll--sprites" ref={codexList}>
      <section className="codex__group" aria-label="WATCHING">
        <h3 className="bagsection codex__head">
          <span className="bagsection__word">WATCHING</span>
          <span className="bagsection__rule" aria-hidden="true" />
          <span className="codex__count">{heightWords(rows.length)}</span>
        </h3>
        {rows.length > 0 && (
          <ul className="codexwatch" ref={list}>
            {rows.map((r) => <WatchingRow key={r.id} row={r} travel={travel[r.id]} />)}
          </ul>
        )}
      </section>
      {kinds.length > 0 && <section className="codex__group" aria-label="KINDS">
        <h3 className="bagsection codex__head">
          <span className="bagsection__word">KINDS</span>
          <span className="bagsection__rule" aria-hidden="true" />
          <span className="codex__count">{`${kindsFound} / ${kinds.length}`}</span>
        </h3>
        <ul className="codex__grid">
          {kinds.map((k) => <KindTileView key={k.kind.id} tile={k} />)}
        </ul>
      </section>}
      {groups.map((g) => (
        <section key={g.family} className="codex__group" aria-label={g.word}>
          <h3 className="bagsection codex__head">
            <span className="bagsection__word">{g.word}</span>
            <span className="bagsection__rule" aria-hidden="true" />
            <span className="codex__count">{heightWords(g.tiles.length)}</span>
          </h3>
          {g.tiles.length > 0 && (
            <SpriteGrid tiles={g.tiles} />
          )}
        </section>
      ))}
    </div>
  )
}

/** Tiles made at a time. Nothing seen is ever dropped, so a family can run to thousands: the rest are made as you scroll to them. */
const TILES_AT_ONCE = 120

function SpriteGrid({ tiles }: { tiles: readonly SpriteTile[] }): JSX.Element {
  const [shown, setShown] = useState(TILES_AT_ONCE)
  const end = useRef<HTMLLIElement | null>(null)
  const more = shown < tiles.length && typeof IntersectionObserver !== 'undefined'
  useEffect(() => {
    if (!more || !end.current) return
    const near = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setShown((n) => n + TILES_AT_ONCE) }, { rootMargin: '1200px 0px' })
    near.observe(end.current)
    return () => near.disconnect()
  }, [more, shown])
  return (
    <ul className="codex__grid">
      {(more ? tiles.slice(0, shown) : tiles).map((t) => <SpriteTileView key={t.id} tile={t} />)}
      {more && <li ref={end} aria-hidden="true" />}
    </ul>
  )
}

function WatchingRow({ row, travel }: { row: WatchRow; travel: SpriteTravel | undefined }): JSX.Element {
  const s = row.sprite
  const gone = row.gone
  const got = gone ? goneTravel(row.mark) : null
  return (
    <li className={`codexwatch__row${gone ? ' is-gone' : ''}`} data-sprite={row.id}>
      <button type="button" className="codexwatch__hit" onClick={(ev) => { ev?.currentTarget?.blur?.(); openSpriteCard(row.id) }}>
        <SpriteArt sprite={s} watched />
        <span className="codexwatch__words">
          <span className="codexwatch__name">{spriteKindName(s)}</span>
          <span className="codexwatch__kind">Class {s.n} {spriteClassName(s.n).toLowerCase()}, {spriteRangeWords(s.n)}</span>
          <span className="codexwatch__facts">
            <span className="codexwatch__fact"><span className="codexwatch__label">Traveled</span><span className="codexwatch__value">{gone ? (got === null ? 'Not known' : distanceWords(got)) : travelWords(travel)}</span></span>
            <span className="codexwatch__fact"><span className="codexwatch__label">Since</span><span className="codexwatch__value">{gone ? dateWords(Math.floor(row.mark.at / 1000)) ?? '' : capital(sinceWords(travel ?? row.mark))}</span></span>
          </span>
        </span>
      </button>
    </li>
  )
}

/** A kind's entry: lit once one of it is seen, a silhouette before. */
function KindTileView({ tile }: { tile: KindTile }): JSX.Element {
  if (!tile.sprite || !tile.id) {
    return (
      <li className="codex__tile codex__tile--kind is-dark" aria-label="Not seen yet">
        <span className="codex__hit">
          <KindSilhouette kindId={tile.kind.id} />
          <span className="codex__name codex__name--dark" aria-hidden />
          <span className="codex__first" />
        </span>
      </li>
    )
  }
  const id = tile.id
  return (
    <li className="codex__tile codex__tile--kind">
      <button type="button" className="codex__hit" onClick={(ev) => { ev?.currentTarget?.blur?.(); openSpriteCard(id) }}>
        <TileArt sprite={tile.sprite} />
        <span className="codex__name">{tile.kind.name}</span>
        <span className="codex__first">{tile.first === null ? '' : dateWords(tile.first) ?? ''}</span>
      </button>
    </li>
  )
}

/**
 * A tile's picture. The Stirring's is the kind's (they have no ids), drawn in the rarest colour you have seen one in,
 * white when none (store/stirColours.ts).
 */
function TileArt({ sprite, watched = false }: { sprite: Parameters<typeof SpriteArt>[0]['sprite']; watched?: boolean }): JSX.Element {
  const owner = useCyberspace((c) => c.identity.pubkey)
  useStirColours((c) => c.version)
  const s = sprite.kind === 'trail' && sprite.id === TRAIL_SEEN_ID ? trailSpecimenOf(rarestStirColour(owner)) : sprite
  return <SpriteArt key={s.kind === 'trail' ? stirColourOf(s.digest[30]).id : s.id} sprite={s} watched={watched} />
}

/** Drawn again only when what it shows changed. */
const SpriteTileView = memo(SpriteTileOf, (a, b) => a.tile.id === b.tile.id && a.tile.first === b.tile.first && a.tile.watched === b.tile.watched)

function SpriteTileOf({ tile }: { tile: SpriteTile }): JSX.Element {
  return (
    <li className={`codex__tile${tile.watched ? ' is-pinned' : ''}${tile.gone ? ' is-gone' : ''}`}>
      <button type="button" className="codex__hit" onClick={(ev) => { ev?.currentTarget?.blur?.(); openSpriteCard(tile.id) }}>
        <TileArt sprite={tile.sprite} watched={tile.watched} />
        <span className="codex__name">{tile.name}</span>
        <span className="codex__first">{dateWords(tile.first) ?? ''}</span>
      </button>
    </li>
  )
}
