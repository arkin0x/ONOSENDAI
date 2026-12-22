/**
 * badgeArt.ts - the badges' pictograms (owner, 2026-12-19: the flat set, approved), one SVG per rung in
 * src/assets/badges/, named by the rung's id, plugged into each rung's `art` slot (lib/ladder/rungs.ts). Each is a whole
 * badge, its own chamfered frame drawn in, 64 units square: hud/BadgeMedal.tsx draws it as it is, at the medal's size.
 *
 * LOCKED. A rung further on than the goal: by default its own picture at half light in greyscale (a CSS filter,
 * styles.css .badges__art--locked; option B). The other way (option A) is one shared padlock badge, locked.svg; the
 * owner has not ruled, so it is one constant away: LOCKED_LOOK.
 */

import { createElement } from 'react'
import type { BadgeArt } from './rungs'

/** How a locked badge looks: 'dim', its own picture greyed at half light (option B), or 'padlock', locked.svg (option A). */
export const LOCKED_LOOK: 'dim' | 'padlock' = 'dim'

// Files of their own, never inlined into the main bundle as data URIs (`no-inline`): the 24 load only when drawn.
const URLS = import.meta.glob<string>('../../assets/badges/*.svg', { eager: true, query: '?url&no-inline', import: 'default' })

/** A pictogram's URL by its file's name (a rung id, or `locked`), or null when there is none. */
export function badgeArtUrl(name: string): string | null {
  return URLS[`../../assets/badges/${name}.svg`] ?? null
}

/** The padlock badge (option A), or null. */
export const lockedArtUrl = (): string | null => badgeArtUrl('locked')

const made = new Map<string, BadgeArt>()

/** The `art` for the rung `id`: its pictogram as an image, or undefined when there is none (the medal's Award then). */
export function badgeArt(id: string): BadgeArt | undefined {
  const url = badgeArtUrl(id)
  if (!url) return undefined
  const had = made.get(id)
  if (had) return had
  const Art: BadgeArt = ({ size, className }) => createElement('img', { src: url, width: size, height: size, className, alt: '', draggable: false, decoding: 'async' })
  Art.displayName = `BadgeArt(${id})`
  made.set(id, Art)
  return Art
}
