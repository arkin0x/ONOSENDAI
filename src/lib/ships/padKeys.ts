/**
 * padKeys.ts - a ship's own colours on the shared round touch keys (hud/TouchControls.tsx: JUMP, ACCEL or DOWN, and
 * any ship action key in the same cluster) while you sit in it (owner, 2026-12-31: "the jump and accel buttons can be
 * styled to be hornet yellow while in the hornet, not green. generalize this so we can have the buttons altered by
 * other ships"). A kind with none (shipDef.ts ShipKind padKeys) keeps the controls' own look; on foot, the same.
 */

/** `accent`: the press fill and the face's tint, a #rrggbb; `ring`: the outer ring; `glow`: the soft light round it; `label`: the words and icons. */
export interface PadKeyTheme { accent: string; ring: string; glow: string; label: string }

/** '#ffb400' as '255, 180, 0', for rgba(); null for anything else. */
export function rgbOf(hex: string): string | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

/** The theme as CSS custom properties for the keys' cluster (.walkside[data-ship-keys] in styles.css). */
export function padKeyStyle(t: PadKeyTheme | undefined): Record<string, string> | undefined {
  const rgb = t && rgbOf(t.accent)
  return t && rgb ? { '--ship-key-rgb': rgb, '--ship-key-ring': t.ring, '--ship-key-glow': t.glow, '--ship-key-label': t.label } : undefined
}

/** A theme from one colour: its ring, a soft glow of it, white words (readable on the dark plate). */
export function padKeysFrom(colour: string): PadKeyTheme {
  const rgb = rgbOf(colour) ?? '255, 180, 0'
  return { accent: colour, ring: colour, glow: `rgba(${rgb}, 0.45)`, label: '#fff' }
}
