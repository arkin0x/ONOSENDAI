/**
 * tries.ts: what a lock hears. Every note played is pushed; once there are as
 * many as the lock asks for, the last that many are tried, off the page.
 *
 * One try at a time, the newest first, so the melody you end on is tried as
 * soon as the one running is done. The windows a fast run skipped are tried
 * after it, newest first, up to KEEP of them: a melody played right and then
 * run past still opens. The same window is never tried twice.
 *
 * Nothing here can say how near a melody was: a try gives a lock or nothing,
 * and `onIdle` says only that all of them are done.
 */

const KEEP = 12

export class Tries<T> {
  private readonly heard: number[] = []
  private queue: number[][] = []
  private readonly done = new Set<string>()
  private running = false
  private closed = false

  /**
   * `test` resolves with what the notes open, or null; `may`, asked before
   * each try, is whether the player stands where the lock answers.
   */
  constructor(
    private readonly count: number,
    private readonly test: (notes: number[]) => Promise<T | null>,
    private readonly on: { opened: (found: T, notes: number[]) => void; idle?: () => void; failed?: (err: unknown) => void },
    private readonly may: () => boolean = () => true,
  ) {}

  /** Whether a try is running or waiting. */
  get busy(): boolean { return this.running || this.queue.length > 0 }

  note(n: number): void {
    if (this.closed) return
    this.heard.push(n)
    if (this.heard.length > this.count) this.heard.shift()
    if (this.heard.length < this.count) return
    this.queue.push([...this.heard])
    if (this.queue.length > KEEP) this.queue.shift()
    void this.run()
  }

  close(): void {
    this.closed = true
    this.queue = []
  }

  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    while (!this.closed && this.queue.length > 0) {
      const notes = this.queue.pop()!
      const id = notes.join(' ')
      if (this.done.has(id)) continue
      if (!this.may()) { this.queue = []; break }
      let found: T | null = null
      try {
        found = await this.test(notes)
        this.done.add(id)
      } catch (err) {
        if (!this.closed) this.on.failed?.(err)
      }
      if (found !== null && !this.closed) {
        this.close()
        this.running = false
        this.on.opened(found, notes)
        return
      }
    }
    this.running = false
    if (!this.closed) this.on.idle?.()
  }
}
