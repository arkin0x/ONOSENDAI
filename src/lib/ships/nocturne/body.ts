/**
 * body.ts - PLACEHOLDER until NOCTURNE's own model lands: UNDERTOW's body, so the craft rides while its model is built.
 */

import { buildUndertowBody } from '../undertow/body'
import type { HoverBody } from '../hover/craft'

export function buildBody(opts: { lite?: boolean; seat?: boolean } = {}): HoverBody {
  return buildUndertowBody(opts)
}
