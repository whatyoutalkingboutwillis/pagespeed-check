/**
 * Click the gauge, get a new tab with Google PageSpeed already running on the
 * page you were looking at. That is the entire extension.
 *
 * It makes NO network requests itself — no API, no key, no quota. The only thing
 * it does is open a URL in a tab, which is why it needs no host permissions and
 * why there is nothing to configure.
 */
import { analysisUrl, isCheckable, isOwnPage, tabUrl, pickTargetTab, refusalReason } from "./lib/url.js";
import { api } from "./lib/browser-api.js";

const STRATEGY = "mobile";     // what Google ranks by default; the page has its own switch
const TITLE = "Check this page on Google PageSpeed";

/** Every open tab, so a click can fall back to the last real page. An engine
 *  that withholds other tabs' addresses (no `tabs` grant) simply yields tabs we
 *  cannot read — the fallback then declines and we say why, rather than guessing. */
async function openTabs() {
  try { return await api.tabs.query({}); } catch (e) { return []; }
}

/** The page to test: the active tab when it is a real page, otherwise the most
 *  recently used real page. */
async function targetTab(activeTab) {
  const url = tabUrl(activeTab);
  if (isCheckable(url) && !isOwnPage(url)) return activeTab;
  return pickTargetTab(activeTab, await openTabs());
}

async function checkTab(tab) {
  const chosen = await targetTab(tab);
  const url = analysisUrl(tabUrl(chosen), STRATEGY);
  if (!url) { await refuse(tab || chosen); return; }
  try {
    await api.tabs.create({ url, active: true });
  } catch (e) {
    await refuse(tab || chosen, "PageSpeed could not be opened — the browser refused the new tab.");
  }
}

/** Say why nothing was opened — a badge AND a tooltip that reads, never silence,
 *  which on a one-click tool is indistinguishable from a broken button. */
async function refuse(tab, why) {
  const tabId = tab && tab.id;
  try {
    await api.action.setBadgeText({ tabId, text: "n/a" });
    await api.action.setBadgeBackgroundColor({ tabId, color: "#9aa3b0" });
    await api.action.setTitle({ tabId, title: why || refusalReason(tab) });
  } catch (e) { /* no toolbar to talk to */ }
  setTimeout(() => {
    try {
      api.action.setBadgeText({ tabId, text: "" }).catch(() => {});
      api.action.setTitle({ tabId, title: TITLE }).catch(() => {});
    } catch (e) { /* the tab is gone */ }
  }, 2400);
}

async function checkActiveTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  await checkTab(tab);
}

api.action.onClicked.addListener((tab) => { checkTab(tab).catch(() => {}); });
api.commands.onCommand.addListener((command) => {
  if (command === "check-pagespeed") checkActiveTab().catch(() => {});
});
api.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "pagespeed") checkTab(tab).catch(() => {});
});

api.runtime.onInstalled.addListener(() => {
  api.contextMenus.create({ id: "pagespeed", title: "Check on Google PageSpeed", contexts: ["page"] });
});

/* The toolbar icon is theme-independent on purpose (icons/gauge-*.png): a
 * Chromium MV3 service worker has no document globals, so the old white/black
 * swap could only ever resolve to white and the icon disappeared on a light
 * toolbar. A white gauge on its own dark tile needs no runtime API. */
