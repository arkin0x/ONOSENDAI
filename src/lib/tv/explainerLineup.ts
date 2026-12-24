/**
 * explainerLineup.ts: the short cyberspace explainers Cyberspace TV rolls
 * between shots (arkinox, 2026-10-23: "I want to add cyberspace explainers
 * right into the lineup of cyberspace TV"). Data only: adding one is a new
 * entry here, nothing else (lib/tv/explainer has how they play).
 *
 * Each is public broadcast media, as the music is, not anything found in
 * the world, so it is hosted in the clear: on Blossom, by its hash, where
 * the file's sha256 is its name and is checked before it plays, so a
 * server can neither swap it nor break it unseen (a wrong file is skipped).
 *
 * An entry:
 *   id        stable, versioned: `<n>-<name>`, for /tv?explainer=<id>
 *   title     what its tag under the PIP says, short (shown only while the PIP is on)
 *   duration  its length, seconds: the guard that ends it if it never does
 *   files     the same video, in the order to try: each a link, its type
 *             with codecs (the first this browser plays is used), and its
 *             sha256 if the link does not end in it. A file with no hash is
 *             never played. A second link to the same file on another
 *             server is a mirror (not cdn.nostrcheck.me, which serves a
 *             re-encoded file under the original hash: it would be skipped).
 *   captions  a WebVTT file's link, optional, painted on the tube
 *   portraitFiles  optional: a tall cut of the same spot, in the same form as
 *             files, tried first where TV is upright (the upright stream, or
 *             the site in a window taller than wide); the wide files after it
 *   holdMusic optional: true for a spot with its own music, so TV's music
 *             stops while it plays instead of ducking under it
 *
 * For example:
 *   {
 *     id: '1-what-is-cyberspace',
 *     title: 'WHAT IS CYBERSPACE?',
 *     duration: 48,
 *     files: [
 *       { url: 'https://blossom.band/<sha256>.webm', type: 'video/webm; codecs="vp9, opus"' },
 *       { url: 'https://blossom.band/<sha256>.mp4', type: 'video/mp4; codecs="avc1.4d401f, mp4a.40.2"' },
 *     ],
 *     captions: 'https://blossom.band/<sha256>.vtt',
 *   },
 */

import type { Explainer } from './explainer'

/** Every explainer, in the order they take turns. */
export const EXPLAINERS: Explainer[] = [
  // arkinox's first (2026-10-23), uploaded by him to nostr.build: not
  // hash-addressed, so the hash is pinned here. Captions from his words,
  // none over his own onosendai.tech -> WORKSHOP card (33.0 to 38.2 s).
  {
    id: '1-welcome-to-cyberspace',
    title: 'Welcome to Cyberspace',
    duration: 48.566,
    files: [
      { url: 'https://v.nostr.build/7fhEpkDbBuEd3QK5JXrCG5.mp4', type: 'video/mp4; codecs="avc1.640028, mp4a.40.2"', sha256: '0d47e296ef366848ac7d14ee4ab67a318fbdd18ab63db64bb88bbfafec289eb6' },
    ],
    captions: '/explainers/welcome-to-cyberspace.vtt',
  },
  // arkinox's second (2026-10-24), uploaded by him to nostr.build: not
  // hash-addressed, so the hash is pinned here. Captions from his words.
  {
    id: '2-your-key-is-your-identity',
    title: 'Your Key Is Your Identity',
    duration: 52.133,
    files: [
      { url: 'https://v.nostr.build/E5soFc2c5mWSFkqErhMllf.mp4', type: 'video/mp4; codecs="avc1.640028, mp4a.40.2"', sha256: '6f20d14254baf4a182d2303701c852ab5451cc5beb858aaeef61ac03c9a3cf3d' },
    ],
    captions: '/explainers/your-key-is-your-identity.vtt',
  },
  // The Compiler commercial (2026-12-02 final cut; owner rulings 2026-11-27:
  // explainer rotation, TV music paused while it plays, synthetic announcer).
  // DRAFT: the links are placeholders until arkinox uploads both files to
  // Blossom himself; the hashes and length are the real files'. The spot
  // carries its own jingle (holdMusic) and a tall cut for upright TV.
  {
    id: '3-compiler-commercial',
    title: 'COMPILER!',
    duration: 33.4,
    holdMusic: true,
    files: [
      { url: 'https://blossom.invalid/19ea82d49711c39bff8a970136d02fcf214bd7d7e330dd1674411e4673ec2838.mp4', type: 'video/mp4; codecs="avc1.640028, mp4a.40.2"', sha256: '19ea82d49711c39bff8a970136d02fcf214bd7d7e330dd1674411e4673ec2838' },
    ],
    portraitFiles: [
      { url: 'https://blossom.invalid/58da4f4cec2f87657a6a42a4eafa407c490825787cb65d56086113c86705bee6.mp4', type: 'video/mp4; codecs="avc1.640028, mp4a.40.2"', sha256: '58da4f4cec2f87657a6a42a4eafa407c490825787cb65d56086113c86705bee6' },
    ],
    captions: '/explainers/compiler-commercial.vtt',
  },
]
