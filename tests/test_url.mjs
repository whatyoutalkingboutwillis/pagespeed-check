/**
 * The whole product is one URL, so the URL builder is the thing to test — plus
 * the two decisions a click makes: which address a tab really has, and which tab
 * to test when the active one cannot be.
 *   node tests/test_url.mjs
 */
import { ANALYSIS, analysisUrl, isCheckable, isOwnPage, tabUrl, pickTargetTab, refusalReason }
  from "../lib/url.js";

let passed = 0, failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; console.log("  ok   " + name); }
  else { failed += 1; console.log("  FAIL " + name + (detail === undefined ? "" : "  got: " + JSON.stringify(detail))); }
};

console.log("the URL that does the work");
const mobile = analysisUrl("https://example.com/");
check("it is the analysis endpoint", mobile.startsWith(ANALYSIS + "?"), mobile);
check("the page URL is encoded, so query strings inside it survive",
  analysisUrl("https://x.test/a?b=1&c=2").includes(encodeURIComponent("https://x.test/a?b=1&c=2")));
check("mobile is the default — that is what Google ranks",
  /form_factor=mobile/.test(mobile), mobile);
check("desktop is honoured when asked for", /form_factor=desktop/.test(analysisUrl("https://x.test/", "desktop")));
check("anything other than desktop falls back to mobile",
  /form_factor=mobile/.test(analysisUrl("https://x.test/", "tablet")));
check("exactly one url parameter, not two",
  (mobile.match(/[?&]url=/g) || []).length === 1, mobile);

console.log("encoding survives every shape of page URL");
for (const page of [
  "https://x.test/a?b=1&c=2",
  "https://x.test/#section-2",
  "https://x.test/search?q=a+b&x=%20",
  "https://xn--r8jz45g.xn--zckzah/日本語/ページ?q=日本語#フラグ",
  "https://x.test/?url=https://y.test/?url=z&form_factor=desktop",
  "https://x.test/a?b=1&c=2#frag?d=3&e=4",
]) {
  const built = analysisUrl(page);
  // exactly one url= parameter even when the page URL itself contains "url="
  const ones = (built.match(/[?&]url=/g) || []).length === 1;
  // and it round-trips back to the original page URL, character for character
  const round = new URL(built).searchParams.get("url");
  check("round-trips: " + page, ones && round === page, { ones, round });
}

console.log("a malformed address is refused, never thrown");
// encodeURIComponent throws URIError on a lone surrogate. analysisUrl promises to
// RETURN null for anything it cannot build — if it threw instead, the click would
// reject into the listener's .catch() and the button would silently do nothing.
const noThrow = (u) => { try { return analysisUrl(u); } catch (e) { return "THREW: " + e.message; } };
check("a lone surrogate high code unit is refused, not thrown",
  noThrow("https://x.test/\uD800") === null, noThrow("https://x.test/\uD800"));
check("a lone surrogate low code unit is refused, not thrown",
  noThrow("https://x.test/\uDFFF") === null, noThrow("https://x.test/\uDFFF"));
check("a well-formed astral character still round-trips (it is not a surrogate pair bug)",
  (() => { const b = analysisUrl("https://x.test/\u{1F600}"); return b && new URL(b).searchParams.get("url") === "https://x.test/\u{1F600}"; })());

console.log("what cannot be checked");
check("an empty or missing address is refused, not turned into a broken link",
  analysisUrl("") === null && analysisUrl(undefined) === null && analysisUrl("not a url") === null);
check("browser and extension pages are refused",
  analysisUrl("chrome://extensions") === null && analysisUrl("about:blank") === null && analysisUrl("vivaldi://settings") === null);
check("http is allowed as well as https — plenty of sites still run plain http",
  typeof analysisUrl("http://x.test/") === "string");
check("isCheckable agrees with the builder", isCheckable("https://x.test/") === true && isCheckable("chrome://x") === false);

console.log("no other scheme slips through the guard");
const refused = ["chrome://extensions", "chrome-untrusted://x", "edge://settings", "brave://x",
  "opera://about", "vivaldi://settings", "about:config", "about:blank", "chrome-extension://abc/x.html",
  "moz-extension://abc/x.html", "file:///etc/hosts", "view-source:https://x.test/", "data:text/html,hi",
  "blob:https://x.test/abc", "javascript:alert(1)", "ftp://x.test/", "ws://x.test/", "wss://x.test/",
  "devtools://devtools/x", "chrome-error://chromewebdata/", "https:/x.test", "http:x.test", "httpx://x.test"];
for (const u of refused) check("refused: " + u, analysisUrl(u) === null, analysisUrl(u));
check("null / numbers / objects are refused, not coerced",
  analysisUrl(null) === null && analysisUrl(42) === null && analysisUrl({}) === null);
check("plain http and https, with a port and an IP, are accepted",
  typeof analysisUrl("http://localhost:3000/x") === "string" &&
  typeof analysisUrl("HTTPS://Example.com/") === "string" &&
  typeof analysisUrl("http://192.168.1.1/") === "string");

console.log("a tab's real address (url, else pendingUrl)");
check("a loaded tab uses its url",
  tabUrl({ url: "https://x.test/", pendingUrl: "https://y.test/" }) === "https://x.test/");
check("a tab still loading has an EMPTY url — its address is in pendingUrl",
  tabUrl({ url: "", pendingUrl: "https://x.test/loading" }) === "https://x.test/loading");
check("a failed load's chrome-error placeholder is not an address",
  tabUrl({ url: "", pendingUrl: "chrome-error://chromewebdata/" }) === "" &&
  tabUrl({ url: "chrome-error://chromewebdata/" }) === "");
check("a missing tab or a non-string address yields nothing, never the string 'undefined'",
  tabUrl(undefined) === "" && tabUrl(null) === "" && tabUrl({}) === "" && tabUrl({ url: 42 }) === "");
check("a unicode address is passed through untouched (encoding happens later, once)",
  tabUrl({ url: "https://x.test/日本語#フラグ" }) === "https://x.test/日本語#フラグ");

console.log("the extension's own page");
check("a PageSpeed tab is recognised as its own page",
  isOwnPage("https://pagespeed.web.dev/analysis?url=x") === true);
check("a normal site is not", isOwnPage("https://example.com/") === false);
check("a non-http address is not", isOwnPage("chrome://extensions") === false);

console.log("which tab to test");
const real = { id: 1, url: "https://real.test/", lastAccessed: 100 };
const own = { id: 2, url: "https://pagespeed.web.dev/analysis?url=x", lastAccessed: 300 };
const browser = { id: 3, url: "chrome://extensions", lastAccessed: 200 };
check("the active tab is used when it is a real page",
  pickTargetTab(real, [real, own, browser]) === real);
check("an active browser page falls back to the most recently used real page",
  pickTargetTab(browser, [real, own, browser]) === real);
check("an active PageSpeed tab falls back too — it is this extension's own output",
  pickTargetTab(own, [real, own, browser]) === real);
check("a still-loading active tab is NOT fallen back from — pendingUrl is a real page",
  pickTargetTab({ id: 9, url: "", pendingUrl: "https://loading.test/" }, [real]) !== real);
check("the fallback never picks another PageSpeed tab",
  pickTargetTab(browser, [own, browser]) === null);
check("the fallback never picks a closed or unreadable tab (no url at all)",
  pickTargetTab(browser, [{ id: 4 }, { id: 5, url: "" }, browser]) === null);
check("nothing checkable anywhere -> no tab, so the click can say why",
  pickTargetTab(browser, [browser]) === null && pickTargetTab(undefined, []) === null);
check("the most recently used wins, whatever the order given",
  pickTargetTab(browser, [{ id: 7, url: "https://a.test/", lastAccessed: 10 },
                          { id: 8, url: "https://b.test/", lastAccessed: 90 },
                          { id: 6, url: "https://c.test/", lastAccessed: 50 }]).id === 8);
check("a tie is broken the same way every time (higher id wins)",
  pickTargetTab(browser, [{ id: 11, url: "https://a.test/" }, { id: 12, url: "https://b.test/" }]).id === 12);
check("only tabs handed in can be returned — never a tab that was not in the list",
  [real, own].includes(pickTargetTab(browser, [real, own])));

console.log("why a click was refused, in words");
check("a browser page explains that only http and https can be tested",
  /http/.test(refusalReason({ url: "chrome://extensions" })) && refusalReason({ url: "chrome://extensions" }).length > 20);
check("an address-less tab says so", /address/i.test(refusalReason({ id: 1 })));
check("a failed load says it could not be reached", /reached/i.test(refusalReason({ pendingUrl: "chrome-error://chromewebdata/" })));
check("a PageSpeed tab says to check the page you were reading",
  /PageSpeed tab/i.test(refusalReason({ url: "https://pagespeed.web.dev/analysis?url=x" })));
check("every reason is a sentence, never empty",
  [undefined, {}, { url: "chrome://x" }, { url: "https://pagespeed.web.dev/x" }]
    .every((t) => typeof refusalReason(t) === "string" && refusalReason(t).trim().length > 15));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
