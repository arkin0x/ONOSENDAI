/**
 * wildWellsOff.ts: every test file starts with wild gravity wells off by default (lib/wildWells/switch.ts), so a test
 * walks where it was put with no wild well drifting by, as before they were on for everyone. A wild wells test turns
 * them on itself (setWildWellsSwitchForTest, or this global and readWildSwitch). A global, not an import: a setup file
 * must not load the app's modules before a test file's own mocks.
 */
;(globalThis as { __ONOSENDAI_WILD_DEFAULT__?: boolean }).__ONOSENDAI_WILD_DEFAULT__ = false
