# The swarm pod's recordings

| File | Source | Licence |
| --- | --- | --- |
| pod-warmup.mp3 | "Sci-fi futuristic door open" (Mixkit sound effect 2527), supplied by the owner on 2026-12-17 | Mixkit Sound Effects Free License: free to use in a project, no attribution required; not to be redistributed on its own as a sound file |

**pod-warmup.mp3 is not covered by this repository's licence.** It is under
the [Mixkit Sound Effects Free License](https://mixkit.co/license/#sfxFree),
not CC BY-SA 4.0 (`LICENSE`), and is excluded from it (`NOTICE.md`, Third-party
material). It may be used as part of ONOSENDAI, but it may not be
redistributed on its own as a sound file, from this repository or from a copy
of it.

It plays when the held launch panel's toggle flips on, a second into the
hold: the pod warming up (src/lib/swarm/swarmSound.ts warmUp). Cut from the
source to its sound alone (0.96 s to 2.20 s, the silence before and after
trimmed), mixed to mono, given a 5 ms fade in and an 80 ms fade out,
normalised to -1 dBFS and encoded as MP3 (44.1 kHz, LAME VBR quality 6)
with ffmpeg, as the other recordings here are. 1.24 s, about 12 KB: begun at
1 s it is over by 2.3 s, before the salvo at 3 s.

Everything else the pod sounds (the spin-up's whine, the cover, the toggle's
click, launches, flights and impacts) is synthesised in the browser or one
of the smash recordings (public/audio/smash/CREDITS.md).
