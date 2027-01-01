/** speedDigits.ts - a speed as a seat's three digits (lib/ships/hornet/hud.ts, terrain/ShipSpeed.tsx). */

/** The three digits, leading zeros dimmed (at most two). */
export function speedDigits(speed: number): { dim: string; lit: string } {
  const n = String(Math.max(0, Math.min(999, Math.round(Number.isFinite(speed) ? speed : 0)))).padStart(3, '0')
  const lead = Math.min(2, (n.match(/^0*/) ?? [''])[0].length)
  return { dim: n.slice(0, lead), lit: n.slice(lead) }
}
