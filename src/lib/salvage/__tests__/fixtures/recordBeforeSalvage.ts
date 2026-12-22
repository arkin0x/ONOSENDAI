// @ts-nocheck
/* eslint-disable */
/**
 * The inventory record's code as it shipped before Salvage (v2 at 4078dd09), frozen: an app somebody has not reloaded
 * still merges, folds and writes the record with exactly this. Bundled by esbuild from src/lib/inventoryRecord.ts of
 * that commit; never to be edited to make a test pass.
 */
// <define:import.meta.env>
var define_import_meta_env_default = {};

// src/lib/inventoryRecord.ts
import { deflateSync as deflateSync3, inflateSync as inflateSync3, strFromU8 as strFromU83, strToU8 as strToU83 } from "fflate";

// src/lib/hidesRecord.ts
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { v2 as nip44 } from "nostr-tools/nip44";
var HIDES_D_PREFIX = "onosendai/hides/";
var MAX_SHARDS = 16;
var HIDES_D_TAGS = Array.from({ length: MAX_SHARDS }, (_, i) => `${HIDES_D_PREFIX}${i}`);
var TOMBSTONE_MAX_AGE_S = 400 * 86400;
function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// src/lib/miningRecord.ts
import { deflateSync as deflateSync2, inflateSync as inflateSync2, strFromU8 as strFromU82, strToU8 as strToU82 } from "fflate";

// src/lib/terrain/generate.ts
import { sha256 } from "@noble/hashes/sha2.js";
import { deriveRegionN } from "cyberspace-core";

// src/lib/terrain/coords.ts
var CHUNK_BITS = 5;
var SPREAD = (() => {
  const t = new Uint32Array(256);
  for (let v = 0; v < 256; v++) {
    let s = 0;
    for (let i = 0; i < 8; i++) s |= (v >> i & 1) << 3 * i;
    t[v] = s;
  }
  return t;
})();
var bx = new Uint8Array(11);
var by = new Uint8Array(11);
var bz = new Uint8Array(11);
var bits = new Uint8Array(264);
var MASK = ~((1n << BigInt(CHUNK_BITS)) - 1n);
var AXIS_MAX = (1n << 85n) - 1n;

// src/lib/terrain/generate.ts
var enc = new TextEncoder();
var TERRAIN_DOMAIN = enc.encode("CYBERSPACE_TERRAIN_K_V2");
var SURVEY_DOMAIN = enc.encode("CYBERSPACE_BLOCKS_SURVEY_V1");
var AXIS_MASK = (1n << 85n) - 1n;
var B = {
  GRIDSTONE: 1,
  UMBERSLATE: 2,
  DRIFTSILT: 3,
  MOSSVEIL: 4,
  RUSTBAND: 5,
  FROSTSHALE: 6,
  CINDERROCK: 7,
  PRISMITE: 8,
  BASALTINE: 9,
  RIMEGLASS: 10,
  TIDEWATER: 11,
  MAGMAFLOW: 12,
  LUMENWOOD: 13,
  CANOPY: 14,
  FERROVEIN: 40,
  COBALTINE: 41,
  GLOWCORE: 42,
  GIBSONITE: 43,
  RELIC: 192,
  VOIDPEARL: 193,
  AURORIC: 194,
  CHRONITE: 195,
  SINGULARITY: 196,
  GENESIS: 197
};
var { GRIDSTONE: G, UMBERSLATE: U, DRIFTSILT: D, RUSTBAND: R, FROSTSHALE: F, CINDERROCK: C, BASALTINE: BA, RIMEGLASS: RI } = B;
var FAMILIES = [
  { name: "temperate", strata: [[G, 25], [U, 18], [R, 9]], top: B.MOSSVEIL, speckle: U, rind: U },
  // The skin over open air is about 14% of a family's rock, so a kind that is also the skin gets less of the bands.
  { name: "dune", strata: [[G, 47], [U, 34], [R, 17], [D, 3]], top: D, speckle: R, rind: G },
  { name: "frozen", strata: [[G, 40], [U, 29], [R, 15], [F, 8], [RI, 8]], top: F, speckle: U, rind: U },
  { name: "volcanic", strata: [[G, 37], [U, 27], [R, 13], [C, 13], [BA, 9]], top: C, speckle: R, rind: U },
  { name: "crystal", strata: [[G, 43], [U, 31], [R, 16], [F, 10]], top: F, speckle: B.PRISMITE, rind: U },
  { name: "karst", strata: [[G, 25], [U, 18], [R, 9], [D, 11]], top: B.MOSSVEIL, speckle: D, rind: U }
];
var FEATURES = {
  ferrovein: { t: 3865470566, minK: 0 },
  // 0.9
  cobaltine: { t: 2233382993, minK: 6 },
  // 0.52
  prismite: { t: 1395864371, minK: 9 },
  // 0.325
  glowcore: { t: 429496729, minK: 10, size: 7 },
  // 0.1, veins of 2 + u8 mod 7
  trees: { t: 1460288880, minK: 0 },
  // 0.34 of chunks with a tree site
  magma: { t: 536870912, minK: 11 }
  // 0.125 of volcanic chunks
};
var FEATURES_R3 = {
  ...FEATURES,
  glowcore: { t: 515396076, minK: 8, size: 3 },
  // 0.12
  cinder: { t: 1803886264, minK: 0 }
  // 0.42 of chunks that are not volcanic
};
var RARE = [
  [B.VOIDPEARL, 11],
  [B.AURORIC, 11],
  [B.CHRONITE, 12],
  [B.GIBSONITE, 12],
  [B.SINGULARITY, 13],
  [B.RELIC, 13],
  [B.GENESIS, 14]
];
var RARE_IDS = /* @__PURE__ */ new Set([B.RELIC, B.VOIDPEARL, B.AURORIC, B.CHRONITE, B.GIBSONITE, B.SINGULARITY, B.GENESIS]);
var RARE_TARGET = {
  [B.VOIDPEARL]: 1 / 500,
  [B.AURORIC]: 1 / 1e3,
  [B.CHRONITE]: 1 / 2e3,
  [B.GIBSONITE]: 1 / 3e3,
  [B.SINGULARITY]: 1 / 5e3,
  [B.RELIC]: 1 / 7500,
  [B.GENESIS]: 1 / 1e4
};
var RARE_HOURS_R4 = {
  [B.VOIDPEARL]: 2,
  [B.AURORIC]: 4,
  [B.CHRONITE]: 8,
  [B.GIBSONITE]: 16,
  [B.SINGULARITY]: 32,
  [B.RELIC]: 64,
  [B.GENESIS]: 128
};
var SURVEYS_PER_HOUR = 17;
var HUNT_MINUTES = 30;
var rareOneInR4 = (id) => Math.ceil(SURVEYS_PER_HOUR * (RARE_HOURS_R4[id] - HUNT_MINUTES / 60));
var RARE_TARGET_R4 = Object.fromEntries(Object.keys(RARE_HOURS_R4).map((id) => [id, 1 / rareOneInR4(Number(id))]));
var RARE_ODDS = [
  [B.VOIDPEARL, 11, 22375156],
  [B.AURORIC, 11, 11187578],
  [B.CHRONITE, 12, 11179861],
  [B.GIBSONITE, 12, 7453240],
  [B.SINGULARITY, 13, 11799360],
  [B.RELIC, 13, 7866240],
  [B.GENESIS, 14, 22053747]
];
var RARE_ODDS_R4 = [
  [B.VOIDPEARL, 3, 215037240],
  [B.AURORIC, 3, 93182804],
  [B.CHRONITE, 4, 87424612],
  [B.GIBSONITE, 4, 42387690],
  [B.SINGULARITY, 5, 55541974],
  [B.RELIC, 5, 27565276],
  [B.GENESIS, 6, 52056572]
];

// src/lib/miningRecord.ts
var FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
var MAX_UNKNOWN = 64;
function extrasOf(o, known) {
  const out = {};
  let n = 0;
  for (const [key, value] of Object.entries(o)) {
    if (known.has(key) || !FIELD_NAME.test(key) || value === void 0) continue;
    if (++n > MAX_UNKNOWN) break;
    out[key] = value;
  }
  return n ? out : void 0;
}
function mergeExtra(a, b) {
  return a || b ? { ...a, ...b } : void 0;
}
var DEVICE_ID = /^[0-9a-f]{16}$/;
function isDeviceId(id) {
  return typeof id === "string" && DEVICE_ID.test(id);
}

// src/lib/blueprint/devGrant.ts
var KEY = "onosendai:compiler-grant";
var PRODUCTION_HOSTS = /* @__PURE__ */ new Set(["onosendai.tech", "www.onosendai.tech"]);
function productionHost() {
  try {
    return PRODUCTION_HOSTS.has(location.hostname.toLowerCase());
  } catch {
    return true;
  }
}
function vercelEnv() {
  try {
    const v = define_import_meta_env_default.VITE_VERCEL_ENV;
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}
function previewHost() {
  const env = vercelEnv();
  if (productionHost()) return false;
  if (define_import_meta_env_default.DEV) return true;
  try {
    const h = location.hostname.toLowerCase();
    if (h === "localhost" || h === "127.0.0.1") return true;
    return h.endsWith(".vercel.app") && env === "preview";
  } catch {
    return false;
  }
}
function fromUrl() {
  if (!previewHost()) return;
  try {
    const asked = new URLSearchParams(location.search).get("compiler");
    if (asked === "0") localStorage.setItem(KEY, "0");
    else if (asked === "1") localStorage.removeItem(KEY);
  } catch {
  }
}
fromUrl();

// src/lib/terrain/blocks.ts
var KINDS = [
  { id: 1, index: 0, name: "Gridstone", color: "#555e60", edge: "#80898c" },
  { id: 2, index: 1, name: "Umberslate", color: "#1d3547", edge: "#6f8ea0" },
  { id: 3, index: 2, name: "Driftsilt", color: "#946100", edge: "#cc8f00" },
  { id: 4, index: 3, name: "Mossveil", color: "#00ba67", edge: "#00f39e" },
  { id: 5, index: 4, name: "Rustband", color: "#943300", edge: "#f47000" },
  { id: 6, index: 5, name: "Frostshale", color: "#c8f5ff", edge: "#5d6769" },
  { id: 7, index: 6, name: "Cinderrock", color: "#1a0f24", edge: "#ff3300" },
  { id: 8, index: 7, name: "Prismite", color: "#a24bff", edge: "#e1bcff", glow: true },
  { id: 40, index: 8, name: "Ferrovein", color: "#555e60", edge: "#e7a800" },
  { id: 41, index: 9, name: "Cobaltine", color: "#1d3547", edge: "#5a9bff" },
  { id: 42, index: 10, name: "Glowcore", color: "#15191a", edge: "#00e5ff", glow: true },
  { id: 43, index: 11, name: "Gibsonite", color: "#4b0058", edge: "#ff00ff", glow: true },
  { id: 192, index: 12, name: "Relic shard", color: "#5c0010", edge: "#ff3b6b", glow: true },
  // Revision 2 (owner, 2026-11-24: "lets ship it"): eleven more, our own names, the same 16 by 16 tile style.
  { id: 9, index: 13, name: "Basaltine", color: "#22232b", edge: "#5b6070" },
  { id: 10, index: 14, name: "Rimeglass", color: "#a9e8ff", edge: "#e6fbff", clear: true },
  { id: 11, index: 15, name: "Tidewater", color: "#1d5fd6", edge: "#6fb4ff", clear: true, passable: true },
  { id: 12, index: 16, name: "Magmaflow", color: "#ff5a00", edge: "#ffd040", glow: true, passable: true },
  { id: 13, index: 17, name: "Lumenwood", color: "#4a3020", edge: "#7dffcf", glow: true },
  { id: 14, index: 18, name: "Canopy glass", color: "#1fa860", edge: "#9dffc8", clear: true },
  { id: 193, index: 19, name: "Voidpearl", color: "#efe6da", edge: "#35d9e6", glow: true },
  { id: 194, index: 20, name: "Auroric", color: "#103040", edge: "#6dffd8", glow: true },
  { id: 195, index: 21, name: "Chronite", color: "#202836", edge: "#ffe08a", glow: true },
  { id: 196, index: 22, name: "Singularity core", color: "#000000", edge: "#ffffff", glow: true },
  { id: 197, index: 23, name: "Genesis shard", color: "#fff4d6", edge: "#ffc23a", glow: true }
];
var UNKNOWN_KIND = { id: 255, index: KINDS.length, name: "Unknown block", color: "#3a3f4a", edge: "#9aa3b5" };
var DECK_TO_KIND = Object.fromEntries(KINDS.map((k) => [k.id, k]));

// src/lib/flare/flareGrant.ts
var KEY2 = "onosendai:flare-grant";
var granted = /* @__PURE__ */ new Set();
function read() {
  if (!previewHost()) return /* @__PURE__ */ new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY2) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((b) => Number.isInteger(b) && b >= 1 && b <= 254) : []);
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function grantAsked(value) {
  if (value === null) return null;
  if (value === "0") return [];
  if (value === "all") return KINDS.map((k) => k.id);
  const ids = value.split(",").map((s) => Number(s.trim())).filter((b) => Number.isInteger(b) && b >= 1 && b <= 254);
  return ids.length ? ids : null;
}
function fromUrl2() {
  if (!previewHost()) return;
  try {
    const asked = grantAsked(new URLSearchParams(location.search).get("flare"));
    if (asked === null) return;
    if (asked.length === 0) localStorage.removeItem(KEY2);
    else localStorage.setItem(KEY2, JSON.stringify([.../* @__PURE__ */ new Set([...read(), ...asked])].sort((a, b) => a - b)));
  } catch {
  }
}
if (typeof window !== "undefined") {
  fromUrl2();
  granted = read();
}

// src/lib/aurora/auroraGrant.ts
var KEY3 = "onosendai:aurora-grant";
var granted2 = 0;
function read2() {
  if (!previewHost()) return 0;
  try {
    const n = Number(localStorage.getItem(KEY3) ?? "0");
    return Number.isInteger(n) && n > 0 && n <= 9 ? n : 0;
  } catch {
    return 0;
  }
}
function auroraGrantAsked(value) {
  if (value === null || !/^\d$/.test(value.trim())) return null;
  return Number(value.trim());
}
if (typeof window !== "undefined") {
  try {
    if (previewHost()) {
      const asked = auroraGrantAsked(new URLSearchParams(location.search).get("aurora"));
      if (asked === 0) localStorage.removeItem(KEY3);
      else if (asked !== null) localStorage.setItem(KEY3, String(asked));
    }
  } catch {
  }
  granted2 = read2();
}

// src/lib/gravityWell/wellRules.ts
import { getEventHash as getEventHash2 } from "nostr-tools/pure";
import { coordToXyz as coordToXyz3, hexToCoord as hexToCoord3 } from "cyberspace-core";

// src/lib/events.ts
import {
  coordToHex,
  coordToXyz,
  hexToCoord,
  sectorTag,
  xyzToCoord,
  xyzToSectorId
} from "cyberspace-core";

// src/lib/appendLineage.ts
var lines = /* @__PURE__ */ new WeakMap();
function knownPrefix(before, after) {
  if (before === after) return true;
  const a = lines.get(before);
  if (!a || a.length !== before.length) return false;
  const b = lines.get(after);
  return b !== void 0 && b.line === a.line && b.length === after.length && a.length <= b.length;
}
function growingScan(init, step) {
  const done = /* @__PURE__ */ new WeakMap();
  let last = null;
  return (arr) => {
    const memo = done.get(arr);
    if (memo !== void 0 && memo.length === arr.length) return memo.state;
    const prev = last?.arr.deref();
    let state = init;
    let from = 0;
    if (last && prev && prev.length === last.length && knownPrefix(prev, arr)) {
      state = last.state;
      from = last.length;
    }
    for (let i = from; i < arr.length; i++) state = step(state, arr[i], i);
    done.set(arr, { length: arr.length, state });
    last = { arr: new WeakRef(arr), length: arr.length, state };
    return state;
  };
}

// src/lib/events.ts
var CHAIN_RULES_REVISION = "2026-09-28-virtual-brackets";
var BRACKET_RULES = {
  revision: CHAIN_RULES_REVISION,
  since: "2026-10-06",
  by: "spec-44",
  effectiveAt: Date.parse("2026-10-06T21:38:51Z") / 1e3,
  kind: "rule"
};
var RULINGS_2026_10_07 = {
  revision: CHAIN_RULES_REVISION,
  since: "2026-10-07",
  by: "ruling",
  spec: "written into the spec by PR #46 later that day",
  effectiveAt: Date.parse("2026-10-07T05:00:00Z") / 1e3,
  kind: "rule"
};
var SECTOR_TAG_RULE = { ...RULINGS_2026_10_07, kind: "validation" };
var ONE_A_TAG_RULE = { ...RULINGS_2026_10_07, kind: "validation" };
var DUPLICATE_SECTOR_RULE = {
  revision: CHAIN_RULES_REVISION,
  since: "2026-10-07",
  by: "spec-46",
  effectiveAt: Date.parse("2026-10-08T04:04:00Z") / 1e3,
  kind: "validation"
};
var RULINGS_2026_10_08 = {
  revision: CHAIN_RULES_REVISION,
  since: "2026-10-08",
  by: "ruling",
  spec: "written into the spec by PR #48 that day",
  effectiveAt: Date.parse("2026-10-08T05:00:00Z") / 1e3,
  kind: "rule"
};
var TAGS_ONCE_RULE = { ...RULINGS_2026_10_08, kind: "validation" };
var PLANE_BIT_FIX_AT = Date.parse("2026-10-07T02:18:58Z") / 1e3;
var PLANE_BIT_APOLOGY_UNTIL = PLANE_BIT_FIX_AT + 24 * 60 * 60;
var RECOGNIZED_ACTIONS = ["spawn", "hop", "sidestep", "enter-hyperspace", "hyperjump", "enter-virtual", "exit-virtual"];
var BASE_INSIDE_BRACKET = new Set(RECOGNIZED_ACTIONS.filter((n) => n !== "spawn" && n !== "exit-virtual"));
var LINK_TAGS = ["e:genesis", "e:previous"];
var READ_TAGS = {
  links: LINK_TAGS,
  spawn: ["C"],
  // Hop proof version 2 (§8.4): the seal in `proof`, with `mn` and `mp`.
  // A version 1 hop carries neither, which is no break of this rule.
  hop: [...LINK_TAGS, "c", "C", "proof", "mn", "mp"],
  sidestep: [...LINK_TAGS, "c", "C", "proof", "mr", "mp", "mn", "hx", "hy", "hz"],
  "enter-hyperspace": [...LINK_TAGS, "c", "C", "proof"],
  hyperjump: [...LINK_TAGS, "c", "C", "from_height", "B", "proof", "mp", "mn"],
  "enter-virtual": [...LINK_TAGS, "c", "C", "region"],
  "exit-virtual": [...LINK_TAGS, "C", "e:entry"]
};
var breakIndexOf = growingScan(-1, (at, a, i) => at >= 0 ? at : a.breaks !== void 0 ? i : -1);
var lastBracketEdgeOf = growingScan(-1, (at, a, i) => a.role === "exit" || a.role === "enter" ? i : at);

// src/lib/aurora/auroraEntry.ts
import { getEventHash } from "nostr-tools/pure";
import { coordToXyz as coordToXyz2, hexToCoord as hexToCoord2 } from "cyberspace-core";

// src/lib/gravityWell/wellRules.ts
var UP_HOLD = 1 / 16;

// src/lib/inventoryRecord.ts
var MAX_RECORD_CHARS = 4e4;
var COMPILER = "compiler";
var SWARM_POD = "swarm_pod";
var RETIRE_AT = 36e3;
var RETIRE_TO = 3e4;
var RETIRE_IDLE_S = 30 * 86400;
function emptyRecord() {
  return { devices: {}, tools: {} };
}
function emptyDevice() {
  return { a: {}, s: {}, u: 0 };
}
var BLOCK_KEY = /^(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])$/;
var NAME_KEY = /^[a-z][a-z0-9_]{0,31}$/;
var MAX_ITEMS = 512;
var RECORD_FIELDS = /* @__PURE__ */ new Set(["v", "devices", "tools", "retired"]);
var DEVICE_FIELDS = /* @__PURE__ */ new Set(["a", "s", "u"]);
var isItem = (k) => BLOCK_KEY.test(k) || NAME_KEY.test(k);
function okCount(n) {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}
function okTime(t) {
  return typeof t === "number" && Number.isInteger(t) && t > 0 && t < 1e11;
}
function countsOf(o) {
  const out = {};
  if (!o || typeof o !== "object") return out;
  let n = 0;
  for (const [k, v] of Object.entries(o)) {
    if (!isItem(k) || !okCount(v) || v === 0) continue;
    if (++n > MAX_ITEMS) break;
    out[k] = v;
  }
  return out;
}
function validFold(o) {
  if (!o || typeof o !== "object") return void 0;
  const v = o;
  const ids = {};
  if (v.ids && typeof v.ids === "object") {
    for (const [id, t] of Object.entries(v.ids)) if (isDeviceId(id) && okCount(t)) ids[id] = t;
  }
  if (!Object.keys(ids).length) return void 0;
  return { ids, a: countsOf(v.a), s: countsOf(v.s) };
}
function validRetired(o) {
  if (!o || typeof o !== "object") return void 0;
  const out = {};
  for (const [folder, f] of Object.entries(o)) {
    if (!isDeviceId(folder)) continue;
    const fold = validFold(f);
    if (fold) out[folder] = fold;
  }
  return Object.keys(out).length ? oneFoldEach(out) : void 0;
}
function oneFoldEach(retired) {
  const folders = Object.keys(retired).sort();
  let groups = [];
  let shared = false;
  for (const folder of folders) {
    const f = retired[folder];
    const meets = groups.filter((g) => Object.keys(f.ids).some((id) => g.fold.ids[id] !== void 0));
    if (!meets.length) {
      groups.push({ key: folder, fold: f });
      continue;
    }
    shared = true;
    const fold = meets.reduce((acc, g) => ({ ids: maxCounts(acc.ids, g.fold.ids), a: maxCounts(acc.a, g.fold.a), s: maxCounts(acc.s, g.fold.s) }), f);
    const key = meets[0].key;
    groups = groups.filter((g) => !meets.includes(g));
    groups.push({ key, fold });
  }
  if (!shared) return retired;
  return Object.fromEntries(groups.sort((x, y) => x.key < y.key ? -1 : 1).map((g) => [g.key, g.fold]));
}
var foldsOf = (r) => Object.values(r.retired ? oneFoldEach(r.retired) : {});
function withoutRetired(devices, retired) {
  if (!retired) return devices;
  const folds = Object.values(retired);
  const out = {};
  for (const [id, d] of Object.entries(devices)) if (!folds.some((f) => f.ids[id] !== void 0)) out[id] = d;
  return out;
}
function mergeRetired(a, b) {
  if (!a || !b) return a ?? b;
  const out = {};
  for (const folder of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])) {
    const fa = a[folder];
    const fb = b[folder];
    out[folder] = fa && fb ? { ids: maxCounts(fa.ids, fb.ids), a: maxCounts(fa.a, fb.a), s: maxCounts(fa.s, fb.s) } : fa ?? fb;
  }
  return oneFoldEach(out);
}
function validDevice(o) {
  if (!o || typeof o !== "object") return null;
  const v = o;
  const out = { a: countsOf(v.a), s: countsOf(v.s), u: okTime(v.u) ? v.u : 0 };
  const x = extrasOf(v, DEVICE_FIELDS);
  if (x) out.x = x;
  return out;
}
function validRecord(o) {
  const out = emptyRecord();
  if (!o || typeof o !== "object") return out;
  const v = o;
  const devices = v.devices && typeof v.devices === "object" ? v.devices : {};
  for (const [id, d] of Object.entries(devices)) {
    if (!isDeviceId(id)) continue;
    const dev = validDevice(d);
    if (dev) out.devices[id] = dev;
  }
  const tools = v.tools && typeof v.tools === "object" ? v.tools : {};
  let n = 0;
  for (const [name, t] of Object.entries(tools)) {
    if (!NAME_KEY.test(name) || !okTime(t)) continue;
    if (++n > MAX_ITEMS) break;
    out.tools[name] = t;
  }
  const retired = validRetired(v.retired);
  if (retired) {
    out.retired = retired;
    out.devices = withoutRetired(out.devices, retired);
  }
  const x = extrasOf(v, RECORD_FIELDS);
  if (x) out.x = x;
  return out;
}
function maxCounts(a, b) {
  const out = {};
  for (const k of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])) {
    const n = Math.max(a[k] ?? 0, b[k] ?? 0);
    if (n) out[k] = n;
  }
  return out;
}
function mergeDevice(a, b) {
  const out = { a: maxCounts(a.a, b.a), s: maxCounts(a.s, b.s), u: Math.max(a.u, b.u) };
  const x = mergeExtra(a.x, b.x);
  if (x) out.x = x;
  return out;
}
function mergeRecords(a, b) {
  const out = emptyRecord();
  for (const id of /* @__PURE__ */ new Set([...Object.keys(a.devices), ...Object.keys(b.devices)])) {
    const da = a.devices[id];
    const db = b.devices[id];
    out.devices[id] = da && db ? mergeDevice(da, db) : da ?? db;
  }
  for (const name of /* @__PURE__ */ new Set([...Object.keys(a.tools), ...Object.keys(b.tools)])) {
    const ta = a.tools[name];
    const tb = b.tools[name];
    out.tools[name] = ta === void 0 ? tb : tb === void 0 ? ta : Math.min(ta, tb);
  }
  const retired = mergeRetired(a.retired, b.retired);
  if (retired) {
    out.retired = retired;
    out.devices = withoutRetired(out.devices, retired);
  }
  const x = mergeExtra(a.x, b.x);
  if (x) out.x = x;
  return out;
}
function foldIdle(r, folder, nowS, to = RETIRE_TO, most = Infinity) {
  if (!isDeviceId(folder) || encodeRecord(r).length <= to) return r;
  const idle = Object.entries(r.devices).filter(([id, d]) => id !== folder && nowS - d.u >= RETIRE_IDLE_S && !isRetired(r, id)).sort((x, y) => x[1].u - y[1].u || (x[0] < y[0] ? -1 : 1)).slice(0, most);
  let out = r;
  const step = Math.max(1, Math.ceil(idle.length / 16));
  for (let i = 0; i < idle.length; i += step) {
    const was = out.retired?.[folder];
    const fold = was ? { ids: { ...was.ids }, a: { ...was.a }, s: { ...was.s } } : { ids: {}, a: {}, s: {} };
    const devices = { ...out.devices };
    for (const [id, d] of idle.slice(i, i + step)) {
      fold.ids[id] = d.u;
      for (const [k, n] of Object.entries(d.a)) fold.a[k] = (fold.a[k] ?? 0) + n;
      for (const [k, n] of Object.entries(d.s)) fold.s[k] = (fold.s[k] ?? 0) + n;
      delete devices[id];
    }
    out = { ...out, devices, retired: { ...out.retired, [folder]: fold } };
    if (encodeRecord(out).length <= to) break;
  }
  return out;
}
var isRetired = (r, id) => foldsOf(r).some((f) => f.ids[id] !== void 0);
function totalsOf(r) {
  const out = {};
  for (const d of [...Object.values(r.devices), ...foldsOf(r)]) {
    for (const [k, n] of Object.entries(d.a)) out[k] = (out[k] ?? 0) + n;
    for (const [k, n] of Object.entries(d.s)) out[k] = (out[k] ?? 0) - n;
  }
  return out;
}
function withDelta(r, id, delta, nowS, madeAt = nowS) {
  const dev = r.devices[id] ?? emptyDevice();
  const a = { ...dev.a };
  const s = { ...dev.s };
  for (const [k, n] of Object.entries(delta.add)) if (isItem(k) && n > 0) a[k] = (a[k] ?? 0) + n;
  for (const [k, n] of Object.entries(delta.spend)) if (isItem(k) && n > 0) s[k] = (s[k] ?? 0) + n;
  let tools = delta.compiler ? { ...r.tools, [COMPILER]: Math.min(r.tools[COMPILER] ?? madeAt, madeAt) } : r.tools;
  if (delta.pod) tools = { ...tools, [SWARM_POD]: Math.min(r.tools[SWARM_POD] ?? nowS, nowS) };
  return { ...r, devices: { ...r.devices, [id]: { ...dev, a, s, u: Math.max(dev.u, nowS) } }, tools };
}
function encodeRecord(r) {
  const devices = Object.fromEntries(Object.keys(r.devices).sort().map((id) => {
    const { x, ...d } = r.devices[id];
    return [id, { ...x, ...d }];
  }));
  return toBase64(deflateSync3(strToU83(JSON.stringify({ ...r.x, v: 1, devices, tools: r.tools, ...r.retired ? { retired: r.retired } : {} })), { level: 9 }));
}
function decodeRecord(text) {
  const raw = JSON.parse(strFromU83(inflateSync3(fromBase64(text))));
  if (raw.v !== 1) throw new Error("not an inventory record this client reads");
  return validRecord(raw);
}
var InventoryTooLarge = class extends Error {
  constructor() {
    super("Your inventory is too large to save to the relay.");
  }
};
function planRecord(r, folder = "", nowS = Math.floor(Date.now() / 1e3)) {
  let rec = r;
  let text = encodeRecord(rec);
  if (text.length > RETIRE_AT) {
    rec = foldIdle(rec, folder, nowS);
    text = encodeRecord(rec);
  }
  if (text.length > MAX_RECORD_CHARS) throw new InventoryTooLarge();
  return { text, rec };
}
export {
  decodeRecord,
  emptyRecord,
  encodeRecord,
  foldIdle,
  mergeRecords,
  planRecord,
  totalsOf,
  withDelta
};
