var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
var _a;
/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolveVersion, simpleVersion, UNVERSIONED } from './src/lib/version';
import { ROUTE_PAGES, withCard } from './src/lib/routeCard';
import { VERSION_FILE, versionFileOf } from './src/lib/chainRulesEpoch';
/**
 * cyberspace-core's own import of its version 1 hop list resolves to a guard,
 * so the 97 KB gzipped list stays out of the first load and out of the workers
 * (lib/v1HopListGuard). Tests load core as it is, with its real default; a test
 * holds every call in the app to passing its own list (lib/__tests__/v1HopList).
 */
function v1HopListGuard() {
    var guard = fileURLToPath(new URL('./src/lib/v1HopListGuard.ts', import.meta.url));
    return {
        name: 'onosendai-v1-hop-list-guard',
        enforce: 'pre',
        resolveId: function (source, importer) {
            return source === './grandfathered_v1_hops.js' && importer && /cyberspace-core[\\/]dist[\\/]/.test(importer) ? guard : null;
        },
    };
}
/** tv.html and workshop.html: the built page with each route's link preview, served at /tv and /workshop (src/lib/routeCard.ts). */
function routeCards() {
    return {
        name: 'onosendai-route-cards',
        apply: 'build',
        enforce: 'post',
        generateBundle: function (_, bundle) {
            var page = bundle['index.html'];
            if (!page || page.type !== 'asset')
                throw new Error('routeCards: no index.html in the bundle');
            for (var _i = 0, ROUTE_PAGES_1 = ROUTE_PAGES; _i < ROUTE_PAGES_1.length; _i++) {
                var _a = ROUTE_PAGES_1[_i], fileName = _a[0], card = _a[1];
                this.emitFile({ type: 'asset', fileName: fileName, source: withCard(String(page.source), card) });
            }
        },
    };
}
/**
 * The app's chunk (src/boot.tsx), fetched and compiled while main.tsx waits on
 * IndexedDB, instead of only after. main.tsx imports it dynamically, once the
 * records that moved out of localStorage are read (lib/kvStore.ts), and Vite
 * asks for a dynamic import's files only when the import runs: on a phone
 * after a deploy that put the download of the whole app behind the database.
 * A modulepreload link fetches and compiles a module without running it, so
 * nothing in it reads a record early. Its CSS is preloaded too, with
 * crossorigin, as Vite's own loader asks for it (a mismatch fetches it twice).
 */
function bootPreload() {
    return {
        name: 'onosendai-boot-preload',
        apply: 'build',
        transformIndexHtml: {
            order: 'post',
            handler: function (html, ctx) {
                var bundle = ctx.bundle;
                if (!bundle)
                    return html;
                var chunks = Object.values(bundle).filter(function (c) { return c.type === 'chunk'; });
                var isBoot = function (id) { return /[\\/]src[\\/]boot\.tsx(\?.*)?$/.test(id !== null && id !== void 0 ? id : ''); };
                var boot = chunks.find(function (c) { return c.type === 'chunk' && (isBoot(c.facadeModuleId) || (c.isDynamicEntry && c.moduleIds.some(isBoot))); });
                if (!boot || boot.type !== 'chunk')
                    throw new Error("bootPreload: no chunk for src/boot.tsx in the bundle (".concat(chunks.map(function (c) { return c.fileName + ':' + (c.type === 'chunk' ? c.facadeModuleId : ''); }).join(', ').slice(0, 600), ")"));
                var js = new Set();
                var css = new Set();
                var walk = function (fileName) {
                    var _a, _b;
                    if (js.has(fileName))
                        return;
                    var c = bundle[fileName];
                    if (!c || c.type !== 'chunk')
                        return;
                    js.add(fileName);
                    for (var _i = 0, _c = (_b = (_a = c.viteMetadata) === null || _a === void 0 ? void 0 : _a.importedCss) !== null && _b !== void 0 ? _b : []; _i < _c.length; _i++) {
                        var f = _c[_i];
                        css.add(f);
                    }
                    for (var _d = 0, _e = c.imports; _d < _e.length; _d++) {
                        var f = _e[_d];
                        walk(f);
                    }
                };
                walk(boot.fileName);
                var has = function (f) { return html.includes("/".concat(f, "\"")); };
                return __spreadArray(__spreadArray([], __spreadArray([], js, true).filter(function (f) { return !has(f); }).map(function (f) { return ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: "/".concat(f) }, injectTo: 'head' }); }), true), __spreadArray([], css, true).filter(function (f) { return !has(f); }).map(function (f) { return ({ tag: 'link', attrs: { rel: 'preload', as: 'style', crossorigin: true, href: "/".concat(f) }, injectTo: 'head' }); }), true);
            },
        },
    };
}
/**
 * The composer's WebGL2 check, answered without a throwaway context.
 * @react-three/postprocessing's EffectComposer asks three-stdlib's
 * isWebGL2Available() whether it may multisample, and that creates a canvas
 * and a whole second WebGL2 context just to ask, then loses it: a long task
 * at boot (about 300 ms in an earlier headless profile; on Windows a context
 * is an ANGLE/D3D context). The answer is already known when it asks: three
 * r163 and later render with WebGL2 only, and the composer mounts inside a
 * running renderer (arkinox, 2026-10-20: the laptop "still isn't great").
 *
 * Build only: in dev the package is pre-bundled, out of reach of transforms,
 * and one probe per page load is fine there. A dependency upgrade that moves
 * or changes the line only warns, deliberately: it costs speed, never
 * correctness, so it should not block a deploy.
 */
function composerKnowsWebGL2() {
    var CALL = 'const webGL2Available = isWebGL2Available();';
    var replaced = false;
    return {
        name: 'onosendai-composer-webgl2',
        apply: 'build',
        transform: function (code, id) {
            if (!/@react-three[\\/]postprocessing[\\/]dist[\\/]EffectComposer\.js$/.test(id))
                return null;
            if (!code.includes(CALL))
                return null;
            replaced = true;
            return { code: code.replace(CALL, 'const webGL2Available = true;'), map: null };
        },
        buildEnd: function (error) {
            // A build that failed before reaching the composer has a real error to read.
            if (!error && !replaced)
                this.warn('composerKnowsWebGL2: never found isWebGL2Available() in @react-three/postprocessing\'s EffectComposer.js; the throwaway WebGL2 context is back. Update or remove this plugin.');
        },
    };
}
/**
 * version.json: the build id and the chain epoch this deploy requires, which
 * every open tab reads to learn whether it may still move (src/lib/chainRulesEpoch.ts,
 * src/lib/versionGate.ts). Emitted beside index.html by the build and served
 * by the dev server, so both answer the way a deploy does. vercel.json keeps
 * it out of every cache.
 */
function versionFile(build) {
    var source = "".concat(JSON.stringify(versionFileOf(build)), "\n");
    return {
        name: 'onosendai-version-file',
        configureServer: function (server) {
            server.middlewares.use("/".concat(VERSION_FILE), function (_req, res) {
                res.setHeader('content-type', 'application/json');
                res.setHeader('cache-control', 'no-store');
                res.end(source);
            });
        },
        generateBundle: function () {
            this.emitFile({ type: 'asset', fileName: VERSION_FILE, source: source });
        },
    };
}
/** The commit being built, which is the build's id: Vercel's variable, else git's, else "dev". */
function buildId() {
    if (process.env.VERCEL_GIT_COMMIT_SHA)
        return process.env.VERCEL_GIT_COMMIT_SHA;
    try {
        return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'dev';
    }
    catch (_a) {
        return 'dev';
    }
}
/** The subject of the commit being built: Vercel's variable, else git's. */
function commitMessage() {
    if (process.env.VERCEL_GIT_COMMIT_MESSAGE)
        return process.env.VERCEL_GIT_COMMIT_MESSAGE;
    try {
        return execSync('git log -1 --format=%s', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    }
    catch (_a) {
        return null;
    }
}
var BUILD = process.env.VITEST ? 'test' : buildId();
/** The app's simple version (src/lib/version.ts simpleVersion), from package.json: "2.1.0" is 2.1. Empty when it is not plain numbers. */
var APP_VERSION = (_a = simpleVersion(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version)) !== null && _a !== void 0 ? _a : '';
// Vercel's deployment environment ('preview', 'production', or unset off Vercel) as import.meta.env.VITE_VERCEL_ENV:
// a preview grants a Compiler to test with, a production deployment never does, whatever its address
// (src/lib/blueprint/devGrant.ts). Vite reads VITE_ variables from the environment once this config has loaded.
if (process.env.VERCEL_ENV && !process.env.VITE_VERCEL_ENV)
    process.env.VITE_VERCEL_ENV = process.env.VERCEL_ENV;
export default defineConfig(function () { return __awaiter(void 0, void 0, void 0, function () {
    var _a, _b, _c;
    var _d, _e;
    return __generator(this, function (_f) {
        switch (_f.label) {
            case 0:
                _d = {
                    plugins: [react(), routeCards(), composerKnowsWebGL2(), versionFile(BUILD), v1HopListGuard(), bootPreload()]
                };
                _e = {
                    // The same id version.json names, so a tab can tell a newer deploy from its own.
                    __ONOSENDAI_BUILD__: JSON.stringify(BUILD)
                };
                _b = (_a = JSON).stringify;
                if (!process.env.VITEST) return [3 /*break*/, 1];
                _c = UNVERSIONED;
                return [3 /*break*/, 3];
            case 1: return [4 /*yield*/, resolveVersion(process.env, commitMessage())];
            case 2:
                _c = _f.sent();
                _f.label = 3;
            case 3: return [2 /*return*/, (_d.define = (
                // Tests never reach the network for a number; the build and the dev
                // server ask GitHub once (see src/lib/version.ts).
                _e.__ONOSENDAI_VERSION__ = _b.apply(_a, [_c]),
                    // The simple version people see (2.1, 2.2, ...), bumped once per UPGRADE
                    // ANNOUNCEMENT: the menu's footer, TV's marquee and its WELCOME screen.
                    _e.__ONOSENDAI_APP_VERSION__ = JSON.stringify(APP_VERSION),
                    _e),
                    // cyberspace-core is a file: dependency, so it resolves through a symlink.
                    // Excluding it from pre-bundling keeps edits to the core package live in dev
                    // instead of being frozen into an optimized bundle.
                    _d.optimizeDeps = {
                        exclude: ['cyberspace-core'],
                    },
                    _d.build = {
                        // The oldest browser the app runs on is Safari 15.4 (iOS and iPadOS 15.4),
                        // the README's "Browsers" section says why. Naming it here makes esbuild
                        // write what that Safari lacks in a form it has: a class static block as
                        // plain assignments, a regex lookbehind as new RegExp (which then fails
                        // only where it runs, never the whole file at parse time), and in the CSS
                        // the -webkit- prefixes Safari still needs, -webkit-backdrop-filter above
                        // all, which Safari before 18 reads instead of backdrop-filter. The
                        // stylesheet follows this target too (build.cssTarget defaults to it).
                        // index.html's preflight turns away anything older, in plain words.
                        target: ['es2022', 'safari15.4', 'ios15.4'],
                        // Add build hash to filenames for cache busting
                        rollupOptions: {
                            output: {
                                entryFileNames: 'assets/[name]-[hash].js',
                                chunkFileNames: 'assets/[name]-[hash].js',
                                assetFileNames: 'assets/[name]-[hash].[ext]',
                            },
                        },
                    },
                    _d.worker = {
                        format: 'es',
                        plugins: function () { return [v1HopListGuard()]; },
                    },
                    _d.test = {
                        // Tests never touch a live relay: a WebSocket opened in one fails it (src/test/noNetwork.ts).
                        setupFiles: ['src/test/noNetwork.ts', 'src/test/fluidWalkOff.ts'],
                        // HOSAKA, in tests, is one that cannot be reached (src/test/noNetwork.ts
                        // answers it so, without a connection): every move is routed locally, as
                        // the app does when HOSAKA is down, and nothing asks the real one.
                        env: { VITE_HOSAKA_URL: 'http://127.0.0.1:9' },
                    },
                    _d)];
        }
    });
}); });
