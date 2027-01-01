# The parking orbit's sounds

| File | What | Made from |
| --- | --- | --- |
| orbit-beep.mp3 | one soft beep, a docking guidance ping on a C6: played again and again, slowly far from the orbit and faster as you close on it (0.4 s) | Mixkit 2544, 2866 and synthesis (the sine body and its lower octave) |
| orbit-lock.mp3 | the ship locks into its orbit: a clamp closes with a soft thunk, a chime climbs three notes to the beep's own C6, and rings out under wind chimes and a breath of air (1.7 s) | Mixkit 2853, 2854, 2866, 3109, 2014 and synthesis (the thump under the clamp, the chime's partials, the air) |
| orbit-bed.mp3 | the bed under a docked ship, while its engine is silent: soft, deep, warm brown noise that breathes slowly, so the orbit feels like it is carrying you. A loop: 25 s, of which 0.5 s to 24.5 s repeats exactly | Freesound 680662, 861757, 866070 (each CC0 1.0) and synthesis (a little brown noise under them, the slow swell) |

**The beep and the lock are not covered by this repository's license.** They
contain recordings under the
[Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree), not
CC BY-SA 4.0 (`LICENSE`), and are excluded from it (`NOTICE.md`, Third-party
material). They may be used as part of ONOSENDAI, but they may not be
redistributed on their own as sound files, from this repository or from a copy
of it. The synthesized layers in them are our own. The bed has no Mixkit
recording in it: its recordings are all CC0 1.0 (below), so it is not excluded.

## The Mixkit recordings

Free to use in a project, no attribution required; not to be redistributed on
their own. Each is Mixkit sound effect number _n_, downloaded on 2026-12-31 from
`https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3`. None of them
is in this repository as it came: only cut, slowed, filtered and mixed into the
beep and the lock.

| Number | Title | Used for |
| --- | --- | --- |
| 2544 | Metal button radio ping | the beep's attack (slowed so its ring lands on the C6) |
| 2866 | Digital quick tone | the note of the beep, and of each chime note (its second tone, tuned to the note, the bright octave turned down) |
| 2853 | Safe lock | the clamp closing (slowed and warmed) |
| 2854 | Quick lock sound | the click of the clamp's latch (slowed, softened) |
| 3109 | Relaxing bell chime | the strike on each chime note (tuned to it, only its top kept) |
| 2014 | Wind chimes | the ring over the last note (its tail; the one chime that rubs against the chord notched out) |

## The Freesound recordings (the bed)

Each is [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public
domain dedication: no attribution required, no restriction), downloaded on
2026-12-31 from Freesound as its original WAV file, not the preview. Listed
here anyway, with thanks. None is in this repository as it came.

| Freesound id | Title | By | Used for |
| --- | --- | --- | --- |
| [680662](https://freesound.org/s/680662/) | Airplane Interior Ambience | wesleywestmusic | the steady warm body (24 s of the cabin's air, its engine whines at 587, 1128, 1692 and 2820 Hz notched out) |
| [861757](https://freesound.org/s/861757/) | Wind - Low Frequency, Warm and Strong | bassimat | the deep moving wind, twice: played 2.5 times faster, so its buffeting comes up to 70 to 320 Hz where a phone can play it, and as recorded under 90 Hz for depth (both evened out, so no gust leaps out) |
| [866070](https://freesound.org/s/866070/) | Distant waves breaking on the shore | apintofmild | the air and a movement that is not ours (distant surf, evened out, kept between 160 Hz and 1.5 kHz, quiet) |

## How they are made

`node scripts/orbit-sfx-render.mjs <folder of the recordings> public/audio/orbit`
with the recordings downloaded as `<n>.mp3`. Each sound is rendered at 44.1 kHz
mono, faded out, normalized to a peak of -1 dBFS and encoded as MP3 (LAME VBR
quality 6) with ffmpeg, as the other recordings here are; the noise is seeded,
so a run makes the same files. About 16 KB together (the beep and the lock).

The beep is one note, a C6 (1046.5 Hz), with a sine an octave under it so a
phone's small speaker has something to hold; its body is gone in 0.2 s and it
is silent by 0.4 s, so it can be played five times a second without smearing.
The lock's chime climbs E5, G5 to that same C6: the beeping resolves when the
ship docks. Both are normalized alike; the game sets how loud each plays, and
the beep is meant to sit under the engine.

The bed is rendered by the same script (`--only=orbit-bed` renders it alone),
with the three Freesound originals in the folder as `fs<id>.wav`. Each recording
is cut to the same 24 s and its end crossfaded into its start; they are mixed
with a little seeded brown noise, high-passed at 30 Hz (nothing subsonic),
low-passed near 700 Hz, and the whole swells in level and brightness on a 12 s
period and, less, an 8 s one. Both divide the 24 s, so the loop comes round
exactly. The file is that loop with half a second of the same sound before and
after it: **the game loops it from 0.5 s to 24.5 s**, and an MP3 decoder's
padding never lands in the loop. Mono, 44.1 kHz, peak -3 dBFS, about -16 LUFS,
185 KB. It is encoded at LAME VBR quality 2, not 6: at 6 the encoder's noise
left a small step where the loop's ends meet.
