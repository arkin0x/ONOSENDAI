# The sprites' sounds

One loop for each of the 18 sprite kinds, named by the kind's id (`lifeship.mp3` is the Stirring's). Played by
src/lib/sprites/spriteLoops.ts, each fetched the first time a sprite of its kind comes near.

Every recording used here is a Freesound original, and every one is CC0 1.0 (public domain dedication,
https://creativecommons.org/publicdomain/zero/1.0/): no attribution is required, and these files are under this
repository's license like the code (nothing here is excluded in `NOTICE.md`). The makers are named anyway, with thanks.
48 recordings in all. A few quiet layers are our own synthesis: a sine under the Wire jelly's hum, three sines under
the Ray, a short soft tone under each Lamp grid blip.

Each file is one seamless loop, mono, brought to -24 LUFS (so all are as loud to the ear; their peaks run from 0.22 of full scale, the
Lattice's held chord, to 0.61, the Seraph's fire crackles) and encoded as MP3
(LAME VBR quality 4 or 5), with the loop's own last 0.3 s before it and its first 0.3 s after it, so the app loops
from 0.3 s to 0.3 s plus the loop's length whatever delay a browser's MP3 decoder adds. About 1.53 MB together.

## Wire jelly (`wire-jelly`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 415135 | singing bowl - single strike 1 | s-light | CC0 1.0 | https://freesound.org/people/s-light/sounds/415135/ | the hum: a singing bowl struck with a soft mallet, held, at its own pitch and a fifth over it |
| 192351 | stereo bubbles (straw) | Yuval | CC0 1.0 | https://freesound.org/people/Yuval/sounds/192351/ | bubbles after each squeeze (hydrophone) |

## Glyph moth (`glyph-moth`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 482733 | Insect Superfast Wing Flap | kalhan | CC0 1.0 | https://freesound.org/people/kalhan/sounds/482733/ | the wing bursts: a cicada flapping, close-miked |
| 402781 | Butterfly Wings Fluttering 1.wav | FunWithSound | CC0 1.0 | https://freesound.org/people/FunWithSound/sounds/402781/ | the papery air between: painted lady butterflies |

## Fold (`fold`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 417115 | Tibetan bowl_rubbing rim.wav | dersinnsspace | CC0 1.0 | https://freesound.org/people/dersinnsspace/sounds/417115/ | both tones: a Tibetan bowl with its rim rubbed |
| 68224 | paper_double.wav | XTYL33 | CC0 1.0 | https://freesound.org/people/XTYL33/sounds/68224/ | the crease as it shuts and opens: paper being folded |

## Shard school (`shard-school`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 193823 | Wine glass tinkles | jhumbucker | CC0 1.0 | https://freesound.org/people/jhumbucker/sounds/193823/ | the tinkles: wine glass dings |
| 588274 | cristal glass copas cristal | marchelonia | CC0 1.0 | https://freesound.org/people/marchelonia/sounds/588274/ | the tinkles: crystal glass on crystal glass |

## Eel of light (`eel-of-light`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 271640 | sing 1.aif | Rgoldkind | CC0 1.0 | https://freesound.org/people/Rgoldkind/sounds/271640/ | the gliding voice: a musical saw |
| 846440 | Bowed Saw Glissando – Dry, Raw | NikoletB | CC0 1.0 | https://freesound.org/people/NikoletB/sounds/846440/ | a second, lower phrase: a bowed saw glissando |
| 733812 | Hydrophone underwater flow | Salomé_Lubczanski | CC0 1.0 | https://freesound.org/people/Salom%C3%A9_Lubczanski/sounds/733812/ | water moving past (hydrophone in a stream) |

## Branch (`branch`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 412416 | WOODEN WINDCHIMES.wav | Alex_hears_things | CC0 1.0 | https://freesound.org/people/Alex_hears_things/sounds/412416/ | the knocks: bamboo wind chimes |
| 88259 | B.wav | ttptp | CC0 1.0 | https://freesound.org/people/ttptp/sounds/88259/ | the note under each knock: kalimba (B) |
| 88266 | F#.wav | ttptp | CC0 1.0 | https://freesound.org/people/ttptp/sounds/88266/ | kalimba (F sharp) |
| 88260 | C.wav | ttptp | CC0 1.0 | https://freesound.org/people/ttptp/sounds/88260/ | kalimba (C) |

## Lights (`lights`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 349688 | 070916 Machine room transformer hum 1.wav | thaighaudio | CC0 1.0 | https://freesound.org/people/thaighaudio/sounds/349688/ | the warm hum: a studio power transformer, close |
| 86342 | Bonfire CU with hiss.aif | surrey_film | CC0 1.0 | https://freesound.org/people/surrey_film/sounds/86342/ | the ember crackles: a bonfire, close up |

## Lattice (`lattice`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 170671 | Singing bowl, high and loud | eliasheuninck | CC0 1.0 | https://freesound.org/people/eliasheuninck/sounds/170671/ | the chord (root, fifth, octave) and the glints: a high singing bowl |
| 125164 | singing-bowls3.aif | alienistcog | CC0 1.0 | https://freesound.org/people/alienistcog/sounds/125164/ | the steady core: a glass bowl with its rim rubbed |

## Gyre (`gyre`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 420387 | Bullroarer Field recording with zoom h2n | Garuda1982 | CC0 1.0 | https://freesound.org/people/Garuda1982/sounds/420387/ | the circling whoosh: a bullroarer swung round |
| 405761 | metal bowl - spinning - upside down 04.wav | Anthousai | CC0 1.0 | https://freesound.org/people/Anthousai/sounds/405761/ | the metal sheen: a metal bowl spun on a counter |

## Lamp grid (`lamp-grid`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 687948 | Signal Electric Mfg. Co. R-68 Morse Practice Buzzer | scruss | CC0 1.0 | https://freesound.org/people/scruss/sounds/687948/ | the blips: a 1940s Morse practice buzzer |
| 384698 | A relay switch being activated. | bassmosphere | CC0 1.0 | https://freesound.org/people/bassmosphere/sounds/384698/ | the click: a relay from a 1970s pinball machine |
| 740252 | Relay 2 | JoontheFloof | CC0 1.0 | https://freesound.org/people/JoontheFloof/sounds/740252/ | the click: a relay switched |
| 452625 | fluorescent light switch on off electric hum prickly close2 two starts.wav | kyles | CC0 1.0 | https://freesound.org/people/kyles/sounds/452625/ | the start of each frame: a fluorescent light starting |

## Dart (`dart`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 396533 | Wind Whistling Window Frame.wav | pavelvon | CC0 1.0 | https://freesound.org/people/pavelvon/sounds/396533/ | the whistle: wind whistling in a window frame |
| 344356 | Paper Flap | amholma | CC0 1.0 | https://freesound.org/people/amholma/sounds/344356/ | the streamers: paper waved |
| 394181 | ARCHERY flyby 2.wav | saturdaysoundguy | CC0 1.0 | https://freesound.org/people/saturdaysoundguy/sounds/394181/ | air at each pass: an arrow flying by |

## Ray (`ray`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 448975 | flag.wav | GeorgeHopkins | CC0 1.0 | https://freesound.org/people/GeorgeHopkins/sounds/448975/ | the wing: a rug flapped out of a window |
| 651753 | Large bird wing flutter.wav | anebulafont | CC0 1.0 | https://freesound.org/people/anebulafont/sounds/651753/ | the stroke at each beat: satin cloth swept (wing Foley) |
| 733812 | Hydrophone underwater flow | Salomé_Lubczanski | CC0 1.0 | https://freesound.org/people/Salom%C3%A9_Lubczanski/sounds/733812/ | water moving under it (hydrophone in a stream) |

## Seraph (`seraph`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 770108 | Fire - Chimney / Stove | Vrymaa | CC0 1.0 | https://freesound.org/people/Vrymaa/sounds/770108/ | the fire: a wood stove, close; its roar, air, crackles and pops |
| 679405 | Fire close 1.wav | Poulpy2.0 | CC0 1.0 | https://freesound.org/people/Poulpy2.0/sounds/679405/ | more crackles: a fireplace, close |

## Paper crane (`paper-crane`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 344356 | Paper Flap | amholma | CC0 1.0 | https://freesound.org/people/amholma/sounds/344356/ | the wing strokes: paper waved |
| 676456 | Flapping 4 | NearTheAtmoshphere | CC0 1.0 | https://freesound.org/people/NearTheAtmoshphere/sounds/676456/ | the weight of each down stroke: thick paper flapped |
| 68221 | paper2.wav | XTYL33 | CC0 1.0 | https://freesound.org/people/XTYL33/sounds/68221/ | the rustle in the glide: paper folded |

## Knot (`knot`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 708182 | Elastic band c note | mudflea2 | CC0 1.0 | https://freesound.org/people/mudflea2/sounds/708182/ | the pluck: an elastic band over a bowl |
| 343454 | rubber-band-bass.wav | potsunen | CC0 1.0 | https://freesound.org/people/potsunen/sounds/343454/ | the octave over it: a rubber band plucked |
| 689246 | Rubber Band Thud.wav | datsinoil | CC0 1.0 | https://freesound.org/people/datsinoil/sounds/689246/ | the weight under it: a large gymnastic band plucked |

## Corona (`corona`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 102264 | oneSparkler.flac | RytmenPinnen | CC0 1.0 | https://freesound.org/people/RytmenPinnen/sounds/102264/ | the fizz: one sparkler, very close |
| 316682 | sparkler_fuse_nm.wav | Alex_hears_things | CC0 1.0 | https://freesound.org/people/Alex_hears_things/sounds/316682/ | the fizz: a second sparkler |
| 439616 | Finger cymbals.WAV | Luc Henrion | CC0 1.0 | https://freesound.org/people/Luc%20Henrion/sounds/439616/ | the faint ring: finger cymbals |

## Tessel (`tessel`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 249703 | BeerBottleWhoo.wav | Diboz | CC0 1.0 | https://freesound.org/people/Diboz/sounds/249703/ | the hollow hum: breath over a beer bottle |
| 447758 | glass - blowing over glass bottle 14.wav | Anthousai | CC0 1.0 | https://freesound.org/people/Anthousai/sounds/447758/ | the hum: breath over a glass bottle |
| 197867 | domino stone on the table.WAV | Millavsb | CC0 1.0 | https://freesound.org/people/Millavsb/sounds/197867/ | the tiles: domino stones on a table |
| 797581 | Tableware - Handle plates | Vrymaa | CC0 1.0 | https://freesound.org/people/Vrymaa/sounds/797581/ | the tiles: porcelain plates handled |

## Stirring (`lifeship`)

| Freesound | Title | Author | License | URL | Used for |
| --- | --- | --- | --- | --- | --- |
| 347412 | 02_a5.flac | rbnuser | CC0 1.0 | https://freesound.org/people/rbnuser/sounds/347412/ | the notes: a music box, A5 |
| 347411 | 03_b5.flac | rbnuser | CC0 1.0 | https://freesound.org/people/rbnuser/sounds/347411/ | music box, B5 |
| 347418 | 04_c6.flac | rbnuser | CC0 1.0 | https://freesound.org/people/rbnuser/sounds/347418/ | music box, C6 |
| 549897 | bell2.wav | Tairblenn | CC0 1.0 | https://freesound.org/people/Tairblenn/sounds/549897/ | the shimmer on each note: a small metal bell tapped with a teaspoon |

