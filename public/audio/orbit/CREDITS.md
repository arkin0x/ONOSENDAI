# The parking orbit's sounds

| File | What | Made from |
| --- | --- | --- |
| orbit-beep.mp3 | one soft beep, a docking guidance ping on a C6: played again and again, slowly far from the orbit and faster as you close on it (0.4 s) | Mixkit 2544, 2866 and synthesis (the sine body and its lower octave) |
| orbit-lock.mp3 | the ship locks into its orbit: a clamp closes with a soft thunk, a chime climbs three notes to the beep's own C6, and rings out under wind chimes and a breath of air (1.7 s) | Mixkit 2853, 2854, 2866, 3109, 2014 and synthesis (the thump under the clamp, the chime's partials, the air) |

**These two files are not covered by this repository's license.** They
contain recordings under the
[Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree), not
CC BY-SA 4.0 (`LICENSE`), and are excluded from it (`NOTICE.md`, Third-party
material). They may be used as part of ONOSENDAI, but they may not be
redistributed on their own as sound files, from this repository or from a copy
of it. The synthesized layers in them are our own.

## The Mixkit recordings

Free to use in a project, no attribution required; not to be redistributed on
their own. Each is Mixkit sound effect number _n_, downloaded on 2026-12-31 from
`https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3`. None of them
is in this repository as it came: only cut, slowed, filtered and mixed into the
two files above.

| Number | Title | Used for |
| --- | --- | --- |
| 2544 | Metal button radio ping | the beep's attack (slowed so its ring lands on the C6) |
| 2866 | Digital quick tone | the note of the beep, and of each chime note (its second tone, tuned to the note, the bright octave turned down) |
| 2853 | Safe lock | the clamp closing (slowed and warmed) |
| 2854 | Quick lock sound | the click of the clamp's latch (slowed, softened) |
| 3109 | Relaxing bell chime | the strike on each chime note (tuned to it, only its top kept) |
| 2014 | Wind chimes | the ring over the last note (its tail; the one chime that rubs against the chord notched out) |

## How they are made

`node scripts/orbit-sfx-render.mjs <folder of the recordings> public/audio/orbit`
with the recordings downloaded as `<n>.mp3`. Each sound is rendered at 44.1 kHz
mono, faded out, normalized to a peak of -1 dBFS and encoded as MP3 (LAME VBR
quality 6) with ffmpeg, as the other recordings here are; the noise is seeded,
so a run makes the same files. About 16 KB together.

The beep is one note, a C6 (1046.5 Hz), with a sine an octave under it so a
phone's small speaker has something to hold; its body is gone in 0.2 s and it
is silent by 0.4 s, so it can be played five times a second without smearing.
The lock's chime climbs E5, G5 to that same C6: the beeping resolves when the
ship docks. Both are normalized alike; the game sets how loud each plays, and
the beep is meant to sit under the engine.
