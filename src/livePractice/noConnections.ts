/**
 * noConnections.ts - loaded before anything else on the practice page: no
 * socket can be opened from it. Nothing on it tries to (tests and the
 * browser check hold it to that); this is so that nothing ever could, since
 * the avatars it draws are the app's own and share its modules.
 */

let refused = 0
/** How many times something tried. */
export const refusedConnections = (): number => refused

class NoSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  constructor() {
    refused++
    throw new Error('the live state practice opens no connection')
  }
}

;(globalThis as { WebSocket?: unknown }).WebSocket = NoSocket
