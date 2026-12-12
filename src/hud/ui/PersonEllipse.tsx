/**
 * PersonEllipse.tsx - lucide's person-ellipse (a person standing in a ring), GO's icon (owner, 2026-12-11: "while in GO
 * mode the VIEW button was supposed to be GO with an appropriate icon that is not footsteps. probably a person
 * silhouette").
 *
 * The icon is lucide's own (lucide-react 1.88.0, dist/esm/icons/person-ellipse.mjs), built with lucide's own
 * createLucideIcon, so it draws, sizes and strokes as every other lucide icon here and carries the class
 * `lucide-person-ellipse`. The installed lucide-react (1.34) predates it; once the dependency is bumped past 1.88 this
 * file can go and the import come from 'lucide-react' instead.
 *
 * lucide, ISC, © Lucide Icons and Contributors (https://lucide.dev/license).
 */

import { createLucideIcon } from 'lucide-react'

export const PersonEllipse = createLucideIcon('person-ellipse', [
  ['path', { d: 'M12 7v5.077', key: '1t1vqb' }],
  ['path', { d: 'm14 18-.097-.679A13.6 13.6 0 0 0 12 12.077a13.6 13.6 0 0 0-1.903 5.244L10 18', key: 'ah8y92' }],
  ['path', { d: 'M6.43 14.678C3.758 15.396 2 16.616 2 18c0 2.21 4.477 4 10 4s10-1.79 10-4c0-1.384-1.758-2.604-4.43-3.322', key: 'gtuka2' }],
  ['path', { d: 'M8 11s1.932-4 4-4 4 4 4 4', key: '12dubg' }],
  ['circle', { cx: '12', cy: '3', r: '1', fill: 'currentColor', key: '1gx9a2' }],
])
