/**
 * open.ts - what main.tsx loads for `?live=practice`: the practice page where
 * previews are (gate.ts), and the app itself everywhere else, so on the live
 * site the address does nothing at all.
 */

import { livePracticeAsked } from './gate'

export const opened: Promise<unknown> = livePracticeAsked() ? import('./PracticePage') : import('../boot')
