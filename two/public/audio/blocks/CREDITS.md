# The block and footstep recordings

Every file here is CC0 1.0 (public domain dedication,
https://creativecommons.org/publicdomain/zero/1.0/): no attribution is
required. The maker is named anyway, with thanks: Kenney (www.kenney.nl).

Each was made with ffmpeg from the sources named below: mixed to mono,
leading silence trimmed, filtered as noted, faded out before its end (no
click), normalised to -1 dBFS and encoded as MP3 (44.1 kHz, LAME VBR
quality 6). About 19 KB together. MP3 for the same reason as the smash's
(public/audio/smash/CREDITS.md): every browser the app runs in decodes it.

- `mine-N`: a glass clink (impactGlass_light) with a glitch from Interface
  Sounds laid under its attack at -16 dB, high-passed at 150 Hz, 0.22 s.
- `place-N`: a soft thud (impactSoft_medium) with a glass ping from Interface
  Sounds 12 ms after it at -9 dB, high-passed at 60 Hz, 0.18 s.
- `step-N`: a concrete footfall (footstep_concrete), band-limited to
  70 Hz to 1.6 kHz so it is soft, 0.12 s.

| File | Source files | Pack | Maker | Source page | Licence |
| --- | --- | --- | --- | --- | --- |
| mine-1.mp3 | impactGlass_light_000.ogg + glitch_001.ogg | Impact Sounds + Interface Sounds | Kenney | https://kenney.nl/assets/impact-sounds , https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| mine-2.mp3 | impactGlass_light_001.ogg + glitch_002.ogg | Impact Sounds + Interface Sounds | Kenney | https://kenney.nl/assets/impact-sounds , https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| mine-3.mp3 | impactGlass_light_002.ogg + glitch_003.ogg | Impact Sounds + Interface Sounds | Kenney | https://kenney.nl/assets/impact-sounds , https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| mine-4.mp3 | impactGlass_light_003.ogg + glitch_004.ogg | Impact Sounds + Interface Sounds | Kenney | https://kenney.nl/assets/impact-sounds , https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| place-1.mp3 | impactSoft_medium_000.ogg + glass_002.ogg | Impact Sounds + Interface Sounds | Kenney | https://kenney.nl/assets/impact-sounds , https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| place-2.mp3 | impactSoft_medium_001.ogg + glass_005.ogg | Impact Sounds + Interface Sounds | Kenney | https://kenney.nl/assets/impact-sounds , https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| place-3.mp3 | impactSoft_medium_002.ogg + glass_006.ogg | Impact Sounds + Interface Sounds | Kenney | https://kenney.nl/assets/impact-sounds , https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| step-1.mp3 | footstep_concrete_000.ogg | Impact Sounds | Kenney | https://kenney.nl/assets/impact-sounds | CC0 1.0 |
| step-2.mp3 | footstep_concrete_003.ogg | Impact Sounds | Kenney | https://kenney.nl/assets/impact-sounds | CC0 1.0 |
| step-3.mp3 | footstep_concrete_004.ogg | Impact Sounds | Kenney | https://kenney.nl/assets/impact-sounds | CC0 1.0 |
| step-4.mp3 | footstep_concrete_002.ogg | Impact Sounds | Kenney | https://kenney.nl/assets/impact-sounds | CC0 1.0 |

The licence of each was read on its source page and in the pack's own
License.txt ("License: (Creative Commons Zero, CC0)") on 2026-12-10.

## The rare blocks (`rare-*`)

The rare-block mining sounds (owner, 2026-12-11) are our own: synthesised
from nothing but sines, seeded noise and a few filters by
`scripts/rare-sfx-render.mjs` (in this repository), with no recording or
sample from anywhere else. They are dedicated to the public domain under
CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), like every
other file here. Running the script again makes the same files.

Each opens with its own glass strike where the mine clink sits (about
1.1 kHz), so it plays in place of `mine-N`, then rings out in A major
pentatonic. Each was rendered at 44.1 kHz mono, faded in and out, normalised
to -1 dBFS (measured again after encoding) and encoded with ffmpeg as MP3
(LAME VBR quality 6). About 95 KB together, all under 1.5 s.

| File | Tier (hours of surveying) | Sound | Source | Licence |
| --- | --- | --- | --- | --- |
| rare-glowcore-1..3.mp3 | Glowcore (1) | the strike and one bright ping, a soft glow under it (three pings: E7, F#7, C#7), 0.6 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |
| rare-voidpearl-1..2.mp3 | Voidpearl (2) | the strike, two round pearl notes rising, a hollow low tone under them, 0.8 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |
| rare-auroric-1..2.mp3 | Auroric (4) | the strike, a three-note arpeggio of slowly wavering glass, a breath of air, 1.0 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |
| rare-chronite-1..2.mp3 | Chronite (8) | the strike, four clockwork ticks closing in, then a golden bell, 1.15 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |
| rare-gibsonite-1.mp3 | Gibsonite (16) | the strike, a crushed run of data up two octaves, resolving into a clean crystal chord, 1.2 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |
| rare-singularity-1.mp3 | Singularity core (32) | the strike, everything drawn inward (a falling sweep), a deep thump, a beat of quiet, then one pure tone, 1.4 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |
| rare-relic-1.mp3 | Relic shard (64) | the strike, an old low gong under a minor glass choir swelling in, 1.45 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |
| rare-genesis-1.mp3 | Genesis shard (128) | the strike, a cascade of six pings up two octaves blooming into a bright A major chord over a warm low A, 1.46 s | synthesised, scripts/rare-sfx-render.mjs | CC0 1.0 |

