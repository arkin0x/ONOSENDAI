/**
 * gate.ts - whether this page is the live state practice: `?live=practice` on
 * a preview build or this machine (lib/blueprint/devGrant.ts previewHost).
 * On the live site it never is, whatever the address says.
 */

import { previewHost } from '../lib/blueprint/devGrant'

export function livePracticeAsked(): boolean {
  try { return new URLSearchParams(location.search).get('live') === 'practice' && previewHost() } catch { return false }
}
