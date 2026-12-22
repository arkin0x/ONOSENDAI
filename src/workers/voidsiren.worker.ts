/** voidsiren.worker.ts: the Voidsiren's shape worked out off the page's own thread (lib/voidsiren/model.ts), so taking it in hand never stops a step. */
import { voidsirenParts } from '../lib/voidsiren/model'

self.onmessage = () => {
  const parts = voidsirenParts()
  ;(self as unknown as Worker).postMessage(parts, [parts.data.buffer as ArrayBuffer, parts.index.buffer as ArrayBuffer])
}
