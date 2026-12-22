/**
 * dotLooks.ts: how a terrain dot looks while its K is still being worked out (owner, 2026-12-22: "what if we showed
 * white dots for every gibson until its terrain color was calculated and then we fade the white to its proper color
 * [...] white may be too strong. try a small white, partly transparent white, and a purple version").
 *
 * Three to choose from, by the address (`?dots=white`, `soft`, `purple`), read once as the page loads. With one of them
 * the dots follow you (FollowDots.tsx); without, they are the ones there always were (ShaderPointField.tsx). Once he has
 * chosen, delete the other lines of the table.
 */

export interface DotLook {
  /** The waiting dot's colour, 0..1, as the terrain's own colours are given to the shader. */
  colour: readonly [number, number, number]
  /** Its opacity, 0..1. */
  alpha: number
  /** Its diameter in CSS pixels (an ordinary terrain dot's is about 1 to 1.5). */
  px: number
  /** Its diameter at the cursor (a terrain dot's is 7.5). */
  nearPx: number
}

export const DOT_LOOKS: Readonly<Record<string, DotLook>> = {
  white: { colour: [1, 1, 1], alpha: 1, px: 0.95, nearPx: 2.2 },
  soft: { colour: [0.86, 0.94, 1], alpha: 0.38, px: 1.3, nearPx: 3.2 },
  purple: { colour: [0.42, 0.2, 1], alpha: 0.75, px: 1.3, nearPx: 3.2 },
}

/** The look an address asks for, or null for the dots as they were. */
export function dotLookAsked(search: string): DotLook | null {
  const name = new URLSearchParams(search).get('dots')
  return name !== null && Object.hasOwn(DOT_LOOKS, name) ? DOT_LOOKS[name] : null
}

/** This page's. */
export const DOT_LOOK: DotLook | null = (() => {
  try { return typeof location === 'undefined' ? null : dotLookAsked(location.search) } catch { return null }
})()
