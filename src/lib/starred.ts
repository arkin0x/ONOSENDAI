/**
 * starred.ts - Starred Places: coordinates you marked to come back to.
 *
 * arkinox, 2026-10-07: whenever the cursor or the view is off your own
 * avatar, an empty star stands where the CHAT chip sits; pressing it adds
 * that spot to your Starred Places, listed under RECENT in the POSITION
 * panel, and tapping one there goes back to it the way a recent place does.
 *
 * Which spot is starred is whatever sits at the center of the screen. When
 * the cursor can be driven (at your head, or in a free view that brought it
 * along), the camera follows the cursor, so the spot is the cursor and the
 * plane it is lined up in. When it cannot (spectating, exploring your own
 * history, flying to a shard or a region, riding hyperspace), the cursor is
 * not what you are looking at, so the spot is the view's focus: the focused
 * place when there is one, otherwise the anchor the scene is drawn around.
 * When that spot is your avatar's own coordinate, plane included, there is
 * nothing to star and the CHAT chip stays.
 *
 * The list is each identity's own (owner ruling, 2026-11-19): a new identity
 * starts with none, and each finds its own again when it signs back in. It is
 * kept in the same private record as your saved chunks and synced with them,
 * so every device signed in as you lists the same places (owner, 2026-12-12:
 * "wednesday: we should sync saved chunks and coordinates";
 * store/useStarred.ts, store/starredChunks.ts).
 */

import type { Plane } from 'cyberspace-core'
import { itemCentre, type Position, type ViewAxes } from './space'
import { shortAxis, type RecentView } from './viewAt'

/**
 * A starred place: a recent place's shape (the canonical "x, y, z" text, how
 * it is shown, the plane it is read on) plus when it was starred and the zoom
 * it was starred at, so going back shows it as it was seen.
 */
export interface StarredPlace extends RecentView {
  /** Milliseconds since the epoch, when the star was pressed. */
  at: number
  /** The zoom when it was starred; going back restores it. */
  scaleExp?: number
  /**
   * The name you gave it, when you gave one: asked for right after the star
   * lights, changeable later from the pencil on its row or from its star in
   * the scene. Shown in place of `label` everywhere the place is shown.
   */
  nickname?: string
}

/** The longest nickname kept, in characters: enough for a name, short enough for a row. */
export const NICKNAME_MAX = 32

/**
 * A nickname as typed, made fit to keep: the ends trimmed, runs of spaces and
 * line breaks made one space, cut to NICKNAME_MAX. Empty means no nickname.
 */
export function cleanNickname(typed: string): string {
  return typed.replace(/\s+/g, ' ').trim().slice(0, NICKNAME_MAX).trim()
}

/** How a place is shown: its nickname when it has one, otherwise the label it was starred under. */
export function placeName(p: Pick<StarredPlace, 'label' | 'nickname'>): string {
  return p.nickname && p.nickname.trim() !== '' ? p.nickname : p.label
}

/**
 * The words written under a place's star in the scene: its name, unless that
 * name is only its shortened axes, which say nothing at a glance and would
 * cover the scene in digits. Those stars stay bare; a tap shows the rest.
 */
export function sceneLabel(p: Pick<StarredPlace, 'label' | 'nickname' | 'input'>): string | null {
  const name = placeName(p)
  return name === axesLabel(p.input) ? null : name
}

/** The shortened axes a place reads as when it has no other name, from its "x, y, z" text. */
export function axesLabel(input: string): string {
  return input.split(/[\s,]+/).filter(Boolean).map((n) => shortAxis(BigInt(n))).join(', ')
}

/** The coordinate a place's "x, y, z" text names, or null when the text is not three whole numbers. */
export function placePosition(input: string): Position | null {
  const parts = input.split(/[\s,]+/).filter(Boolean)
  if (parts.length !== 3 || !parts.every((n) => /^\d+$/.test(n))) return null
  const [x, y, z] = parts.map((n) => BigInt(n))
  return { x, y, z }
}

/**
 * The starred places in view, each with where the scene draws it: only those
 * in the plane being looked at, placed the way a hidden message is (itemCentre
 * against the anchor's aligned origin), and culled past `reach` cells exactly
 * as the messages are.
 */
export function placedStars(
  list: StarredPlace[], origin: Position, plane: Plane, scaleExp: number, axes: ViewAxes, reach: number,
): Array<{ place: StarredPlace; at: [number, number, number] }> {
  const out: Array<{ place: StarredPlace; at: [number, number, number] }> = []
  for (const place of list) {
    if (place.plane !== plane) continue
    const pos = placePosition(place.input)
    if (!pos) continue
    const at = itemCentre(pos, origin, scaleExp, axes)
    if (Math.hypot(...at) <= reach) out.push({ place, at })
  }
  return out
}

/** The spot the star chip would star: a coordinate, its plane, and how to show it. */
export interface StarSpot {
  position: Position
  plane: Plane
  label: string
  /** The canonical text the place is kept under: decimal axes, "x, y, z". */
  input: string
}

/** Where builds before 2026-11-19 kept the list, once per device; now only read, to adopt (legacyPlaces). */
export const STARRED_KEY = 'onosendai:starred-places'

/**
 * The most places kept. Starring past this drops the oldest. The synced record
 * holds the same number (lib/starredChunksRecord.ts MAX_STARRED_PLACES), so
 * the list and the record agree, and that many places beside a full list of
 * saved chunks still fit one event.
 */
export const MAX_STARRED = 150

/** The parts of the scene's state the star reads. */
export interface StarSource {
  position: Position
  headPlane: Plane
  cursor: Position
  plane: Plane
  anchor: Position
  anchorPlane: Plane
  focus: { position: Position; plane: Plane; label: string } | null
  atHead: () => boolean
  canDrive: () => boolean
}

function same(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z
}

/** "x, y, z" in full decimals: the same text the View panel reads back. */
export function placeInput(p: Position): string {
  return `${p.x}, ${p.y}, ${p.z}`
}

/**
 * The spot at the center of the screen when it is not your avatar, or null
 * when it is (see the header for the rule). The label is the focus's own
 * name when the spot is the focused place (a place on Earth typed by name, an
 * avatar you are viewing, a shard), and otherwise the three axes shortened the
 * way RECENT shows typed axes.
 */
export function starSpot(s: StarSource): StarSpot | null {
  const at = spotAt(s)
  if (!at) return null
  const { position, plane } = at
  const named = s.focus && same(s.focus.position, position) && s.focus.plane === plane && s.focus.label.trim() !== ''
  const label = named ? s.focus!.label : axesText(position).label
  return { position: { ...position }, plane, label, input: axesText(position).input }
}

/** A coordinate as a spot to star, wherever it is (your avatar's own gibson included): SAVED's SAVE THIS COORD. */
export function placeSpot(position: Position, plane: Plane): StarSpot {
  const t = axesText(position)
  return { position: { ...position }, plane, label: t.label, input: t.input }
}

/** Where the spot is, or null when it is your avatar: no text made. */
function spotAt(s: StarSource): { position: Position; plane: Plane } | null {
  const drive = s.canDrive()
  const position = drive ? s.cursor : (s.focus?.position ?? s.anchor)
  const plane: Plane = drive ? (s.atHead() ? s.plane : s.anchorPlane) : (s.focus?.plane ?? s.anchorPlane)
  if (same(position, s.position) && plane === s.headPlane) return null
  return { position, plane }
}

/**
 * The shortened and the full text of a place, for the last place asked: the
 * star's selectors run at every change to the scene's store, several times a
 * frame while walking, and writing out three 85-bit axes each time was a
 * steady cost of every frame (owner's phone diag, 2026-11-22). Compared by
 * value: three bigint comparisons, against three long divisions written out.
 */
let lastText: { x: bigint; y: bigint; z: bigint; label: string; input: string } | null = null
function axesText(position: Position): { label: string; input: string } {
  if (!lastText || lastText.x !== position.x || lastText.y !== position.y || lastText.z !== position.z) {
    lastText = { x: position.x, y: position.y, z: position.z, label: [position.x, position.y, position.z].map(shortAxis).join(', '), input: placeInput(position) }
  }
  return lastText
}

/**
 * Which chip stands at the bottom center while the chat is folded: the star
 * when the spot on screen is somewhere other than your avatar, CHAT when it
 * is your avatar. An unfolded chat is left alone either way.
 *
 * Walking, the cursor is your avatar (store/usePortals.ts walkerNow): WALK
 * shows each step before its proof lands, so the cursor runs ahead of the
 * proven head, and that is never the spot being elsewhere. CHAT stays, and
 * MAIN keeps its one star (owner, 2026-12-05: "it looks like a totally
 * different star button while walking ... while walking, the same star button
 * that you see while still should be there"; terrain/TerrainDock.tsx DockStar).
 */
export function bottomChip(s: StarSource & { walking?: boolean }): 'star' | 'chat' {
  return !s.walking && spotAt(s) ? 'star' : 'chat'
}

/** Whether `entry` (by its text and plane, as RECENT matches) is in the list. */
export function isStarred(list: StarredPlace[], entry: Pick<RecentView, 'input' | 'plane'>): boolean {
  return list.some((p) => p.input === entry.input && p.plane === entry.plane)
}

/** The list with `place` at the front, any earlier copy of it gone, MAX_STARRED at most. */
export function addPlace(list: StarredPlace[], place: StarredPlace): StarredPlace[] {
  return [place, ...removePlace(list, place)].slice(0, MAX_STARRED)
}

/** The list without `entry`, matched on its text and plane only (a label is not an identity). */
export function removePlace(list: StarredPlace[], entry: Pick<RecentView, 'input' | 'plane'>): StarredPlace[] {
  return list.filter((p) => p.input !== entry.input || p.plane !== entry.plane)
}

/** When a place was starred, read at a glance: "just now", "5m ago", "3h ago", "2d ago", then the date. */
export function starredWhen(at: number, now: number): string {
  const s = Math.max(0, Math.floor((now - at) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`
  return new Date(at).toLocaleDateString()
}

function valid(p: unknown): p is StarredPlace {
  const r = p as Partial<StarredPlace> | null
  return (
    typeof r?.input === 'string' &&
    typeof r.label === 'string' &&
    (r.plane === 0 || r.plane === 1) &&
    typeof r.at === 'number' &&
    (r.scaleExp === undefined || typeof r.scaleExp === 'number') &&
    (r.nickname === undefined || typeof r.nickname === 'string')
  )
}

/** A list as this app can use it, from whatever was stored. */
export function cleanPlaces(raw: unknown): StarredPlace[] {
  return Array.isArray(raw) ? raw.filter(valid).slice(0, MAX_STARRED) : []
}

/**
 * The device-wide list builds before 2026-11-19 kept in localStorage, for
 * adoption by the identity signed in when it is first read
 * (store/useStarred.ts); undefined when there is none. Never written again.
 */
export function legacyPlaces(): unknown {
  try {
    const raw = localStorage.getItem(STARRED_KEY)
    return raw === null ? undefined : JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
}

/** Two lists as one: `early` (changes made before the stored list was read) first, then the stored places it does not hold. */
export function unionPlaces(stored: StarredPlace[], early: StarredPlace[]): StarredPlace[] {
  const out = [...early]
  for (const p of stored) if (!out.some((q) => q.input === p.input && q.plane === p.plane)) out.push(p)
  return out.slice(0, MAX_STARRED)
}
