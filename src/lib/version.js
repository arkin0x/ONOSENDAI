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
export var MAJOR = 2;
export var VERSION_ZONE = 'America/Chicago';
export var UNVERSIONED = 'unversioned build';
/** The PR number a squash-merge subject ends with, or null: "Title (#134)" gives 134. */
export function headPrOf(message) {
    var first = (message !== null && message !== void 0 ? message : '').split('\n')[0];
    var m = /\(#(\d+)\)\s*$/.exec(first);
    return m ? Number(m[1]) : null;
}
/** The calendar day of an instant in the zone, as YYYYMMDD. */
export function dayOf(iso, zone) {
    if (zone === void 0) { zone = VERSION_ZONE; }
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(new Date(iso)).replace(/-/g, '');
}
/**
 * The version for `head` given the merged PRs. A head that is not among
 * them, or no head at all, is versioned as the newest merge. No merges at
 * all gives UNVERSIONED.
 */
export function versionOf(merged, head, zone) {
    if (zone === void 0) { zone = VERSION_ZONE; }
    var inOrder = merged
        .filter(function (p) { return Number.isFinite(Date.parse(p.mergedAt)); })
        .sort(function (a, b) { return Date.parse(a.mergedAt) - Date.parse(b.mergedAt); });
    if (inOrder.length === 0)
        return UNVERSIONED;
    var at = (head !== null && inOrder.find(function (p) { return p.number === head; })) || inOrder[inOrder.length - 1];
    var day = dayOf(at.mergedAt, zone);
    var t = Date.parse(at.mergedAt);
    var n = inOrder.filter(function (p) { return dayOf(p.mergedAt, zone) === day && Date.parse(p.mergedAt) <= t; }).length;
    return "".concat(MAJOR, ".").concat(day, ".").concat(n, ".").concat(at.number);
}
var PULLS_URL = 'https://api.github.com/repos/arkin0x/ONOSENDAI/pulls?state=closed&base=v2&sort=updated&direction=desc&per_page=100';
/** GitHub's closed PRs on v2 that were merged, newest first as listed. */
export function fetchMergedPrs() {
    return __awaiter(this, arguments, void 0, function (fetchFn, token, timeoutMs) {
        var headers, res, list;
        if (fetchFn === void 0) { fetchFn = fetch; }
        if (timeoutMs === void 0) { timeoutMs = 8000; }
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    headers = { accept: 'application/vnd.github+json', 'user-agent': 'onosendai-build' };
                    if (token)
                        headers.authorization = "Bearer ".concat(token);
                    return [4 /*yield*/, fetchFn(PULLS_URL, { headers: headers, signal: AbortSignal.timeout(timeoutMs) })];
                case 1:
                    res = _a.sent();
                    if (!res.ok)
                        throw new Error("GitHub pulls: HTTP ".concat(res.status));
                    return [4 /*yield*/, res.json()];
                case 2:
                    list = (_a.sent());
                    return [2 /*return*/, list.filter(function (p) { return p.merged_at !== null; }).map(function (p) { return ({ number: p.number, mergedAt: p.merged_at }); })];
            }
        });
    });
}
/**
 * The version for this build, from the environment and GitHub. Never
 * throws: a build with no network is still a build.
 */
export function resolveVersion(env_1, message_1) {
    return __awaiter(this, arguments, void 0, function (env, message, fetchFn) {
        var merged, err_1;
        if (fetchFn === void 0) { fetchFn = fetch; }
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    if (env.VITE_ONOSENDAI_VERSION)
                        return [2 /*return*/, env.VITE_ONOSENDAI_VERSION];
                    _a.label = 1;
                case 1:
                    _a.trys.push([1, 3, , 4]);
                    return [4 /*yield*/, fetchMergedPrs(fetchFn, env.GITHUB_TOKEN)];
                case 2:
                    merged = _a.sent();
                    return [2 /*return*/, versionOf(merged, headPrOf(message))];
                case 3:
                    err_1 = _a.sent();
                    console.warn("[version] ".concat(err_1 instanceof Error ? err_1.message : String(err_1), "; building as \"").concat(UNVERSIONED, "\""));
                    return [2 /*return*/, UNVERSIONED];
                case 4: return [2 /*return*/];
            }
        });
    });
}
/**
 * The app's simple version, the one people see (arkinox, 2026-11-12): bumped
 * by one each time an UPGRADE ANNOUNCEMENT goes out (2.1, 2.2, ... 2.10),
 * and the `d` of that announcement (lib/tv/announceFeed). Its source is
 * package.json `version`, kept three parts so npm takes it ("2.1.0"); a
 * patch of 0 is not written ("2.1"), any other is ("2.1.1", a hotfix). The
 * build stamp above (2.YYYYMMDD.N.PR) stays, for debugging.
 *
 * Null for a version that is not plain numbers (a prerelease such as
 * "2.0.0-mvp.0"): no simple version rather than a wrong one.
 */
export function simpleVersion(pkgVersion) {
    var m = /^(\d+)\.(\d+)\.(\d+)$/.exec((pkgVersion !== null && pkgVersion !== void 0 ? pkgVersion : '').trim());
    if (!m)
        return null;
    var _a = m.slice(1).map(Number), major = _a[0], minor = _a[1], patch = _a[2];
    return patch === 0 ? "".concat(major, ".").concat(minor) : "".concat(major, ".").concat(minor, ".").concat(patch);
}
/** Plain numbers with dots, two to four parts: what a simple version looks like. */
export var SIMPLE_VERSION_RE = /^\d{1,6}(?:\.\d{1,6}){1,3}$/;
/**
 * Two simple versions compared part by part as numbers, a missing part as 0
 * (2.10 is above 2.9; 2.1 and 2.1.0 are the same): negative when `a` is
 * lower, positive when higher, 0 when the same.
 */
export function compareVersions(a, b) {
    var _a, _b;
    var pa = a.split('.').map(Number);
    var pb = b.split('.').map(Number);
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
        var d = ((_a = pa[i]) !== null && _a !== void 0 ? _a : 0) - ((_b = pb[i]) !== null && _b !== void 0 ? _b : 0);
        if (d !== 0)
            return d;
    }
    return 0;
}
/** The higher of two simple versions; either may be missing, or not a simple version (it is then passed over). */
export function higherVersion(a, b) {
    var ok = function (v) { return typeof v === 'string' && SIMPLE_VERSION_RE.test(v); };
    if (!ok(a))
        return ok(b) ? b : null;
    if (!ok(b))
        return a;
    return compareVersions(b, a) > 0 ? b : a;
}
