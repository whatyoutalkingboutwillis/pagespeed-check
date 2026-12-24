/**
 * The whole product is one URL. PageSpeed Insights' own share links look like
 * /analysis?url=<encoded>&form_factor=mobile, and opening that runs the test —
 * verified by watching the app accept the parameter and route to its analysis
 * view. Nothing here talks to any server; the browser tab does.
 *
 * Everything a click has to decide lives here, as pure functions, because that
 * is the only part that can be pinned by a test: which address a tab really has,
 * which tab to test when the active one cannot be, and why a tab was refused.
 */

const SITE = "https://pagespeed.web.dev";
const ANALYSIS = SITE + "/analysis";
const OWN_HOST = "pagespeed.web.dev";   // where this extension sends you

function analysisUrl(pageUrl, strategy = "mobile") {
  if (typeof pageUrl !== "string" || !/^https?:\/\//i.test(pageUrl)) return null;
  const factor = strategy === "desktop" ? "desktop" : "mobile";
  let encoded;
  try {
    encoded = encodeURIComponent(pageUrl);
  } catch (e) {
    // encodeURIComponent THROWS on a lone surrogate (URI malformed). A string that
    // cannot be encoded is not an address we can hand to PageSpeed, and letting the
    // throw escape would reject the click into the listener's .catch() — a button
    // that silently does nothing. Refuse it the same way every other bad URL is.
    return null;
  }
  return `${ANALYSIS}?url=${encoded}&form_factor=${factor}`;
}

/** Only real pages can be tested; browser and extension pages cannot. */
function isCheckable(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

/** This extension's own output page — a real http(s) address, but the one place
 *  a click must NOT point PageSpeed at, or it would measure PageSpeed itself. */
function isOwnPage(url) {
  if (!isCheckable(url)) return false;
  try { return new URL(url).hostname === OWN_HOST; } catch (e) { return false; }
}

/**
 * A tab's address. A tab that has not finished loading reports an EMPTY url and
 * the real address in pendingUrl, so a guard reading only `url` sees "" and the
 * click does nothing — on the page that is still coming up, the click that most
 * needs to work. A chrome-error:// placeholder is a failed load, not an address
 * to hand to PageSpeed.
 */
function tabUrl(tab) {
  if (!tab || typeof tab !== "object") return "";
  const raw = tab.url || tab.pendingUrl;
  if (typeof raw !== "string") return "";
  if (/^chrome-error:/i.test(raw)) return "";
  return raw;
}

/**
 * The tab to test: the active one when it is a real page, otherwise the most
 * recently used real page — so a click on a browser page, an extension page or
 * a PageSpeed tab still does what the button promises.
 *
 * Only open tabs can appear in `allTabs` (they come from tabs.query), so a tab
 * that has been closed can never be chosen; a tab whose address the engine did
 * not hand us is skipped rather than guessed at; and the active tab is never
 * returned as its own fallback.
 */
function pickTargetTab(activeTab, allTabs) {
  const active = tabUrl(activeTab);
  if (isCheckable(active) && !isOwnPage(active)) return activeTab || null;
  const activeId = activeTab && activeTab.id;
  const usable = (Array.isArray(allTabs) ? allTabs : [])
    .filter((t) => t && t.id !== activeId && isCheckable(tabUrl(t)) && !isOwnPage(tabUrl(t)));
  if (!usable.length) return null;
  const when = (t) => (typeof t.lastAccessed === "number" ? t.lastAccessed : 0);
  usable.sort((a, b) => (when(b) - when(a)) || ((b.id || 0) - (a.id || 0)));
  return usable[0];
}

/** Why a tab cannot be tested — a sentence a person can read, not a bare glyph. */
function refusalReason(tab) {
  const raw = (tab && (tab.url || tab.pendingUrl)) || "";
  if (typeof raw !== "string" || !raw) {
    return "This tab has no address yet — PageSpeed needs a loaded http or https page.";
  }
  if (/^chrome-error:/i.test(raw)) {
    return "This page could not be reached — PageSpeed needs a loaded http or https page.";
  }
  if (isOwnPage(raw)) {
    return "This is a PageSpeed tab — check the page you were reading instead.";
  }
  return "PageSpeed can only test http and https pages, not browser or extension pages.";
}

export { SITE, ANALYSIS, OWN_HOST, analysisUrl, isCheckable, isOwnPage, tabUrl, pickTargetTab, refusalReason };
