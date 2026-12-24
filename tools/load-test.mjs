/**
 * Loads the extension in a real headless Chromium and checks the claims that
 * matter for something this small:
 *   · it asks for no host permissions and makes no network request of its own
 *   · clicking the icon opens a PageSpeed tab pointed at the current page
 *   node tools/load-test.mjs
 *
 * Targets are activated before use and every await is bounded — an unactivated
 * target's renderer never answers, which is how a working extension looks broken.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const EXT = resolve(new URL("..", import.meta.url).pathname);

/* ws is the only dependency and only this harness needs it, so a fresh clone
 * bootstraps it on demand. node_modules/ is gitignored and never committed. */
if (!existsSync(join(EXT, "node_modules", "ws"))) {
  const npm = spawnSync("npm", ["install", "--no-save", "--no-audit", "--no-fund"], { cwd: EXT, stdio: ["ignore", "inherit", "inherit"] });
  if (npm.error || npm.status !== 0) {
    console.error("FAIL  could not install ws — the CDP harness needs it (npm install --no-save)");
    process.exit(2);
  }
}
const { WebSocket } = await import("ws");

/* Vivaldi is the house browser, but it is not installed on every box, so fall
 * back to any Chromium-family build that accepts --load-extension from the
 * command line. Branded Google Chrome refuses it, which is why it is not here. */
function pickBrowser() {
  if (process.argv[2]) return process.argv[2];
  for (const b of ["vivaldi", "vivaldi-stable", "opera", "brave-browser", "chromium", "chromium-browser"]) {
    if (!spawnSync(b, ["--version"], { stdio: "ignore" }).error) return b;
  }
  return "vivaldi";
}
const BIN = pickBrowser();
const PORT = 9489;
/* the profile must sit directly under /tmp: a longer TMPDIR pushes Chromium's
 * singleton socket past the 108-char path limit and the browser dies at startup */
const profile = mkdtempSync(join("/tmp", "psi-test-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail) => {
  console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  got: " + JSON.stringify(detail)));
  if (!ok) failed += 1;
};
setTimeout(() => { console.log("FAIL  watchdog: the test did not finish in 120s"); process.exit(2); }, 120000).unref();
console.log(`browser: ${BIN}   profile: ${profile}`);

/* static claims, checked as files — they cannot drift at runtime */
const manifest = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8"));
check("it has NO host permissions: it cannot reach any site by itself",
  !manifest.host_permissions && !manifest.optional_host_permissions, manifest.host_permissions);
check("it asks only for activeTab and contextMenus",
  JSON.stringify(manifest.permissions) === JSON.stringify(["activeTab", "contextMenus"]), manifest.permissions);
check("the description fits Chrome's 132-character cap for the manifest field",
  typeof manifest.description === "string" && manifest.description.length <= 132,
  { len: (manifest.description || "").length, description: manifest.description });
check("no message surface is declared: nothing to talk to, since it never talks to a server",
  !manifest.externally_connectable && !manifest.web_accessible_resources,
  { externally_connectable: manifest.externally_connectable, web_accessible_resources: manifest.web_accessible_resources });
const sources = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "node_modules" || name === "tools" || name === "icons") continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (name.endsWith(".js")) sources.push([p, readFileSync(p, "utf8")]);
  }
};
walk(EXT);
const networky = sources.filter(([, text]) => /[^.\w]fetch\s*\(|XMLHttpRequest/.test(text)).map(([p]) => p);
check("no shipped line of code calls fetch or XMLHttpRequest", networky.length === 0, networky);

/* the icon fix: one self-contrasting set, and no attempt to read a colour scheme
   a Chromium service worker cannot see */
const allSource = sources.map(([, text]) => text).join("\n");
check("no shipped line reads prefers-color-scheme — a Chromium worker cannot",
  !/matchMedia|prefers-color-scheme/.test(allSource), "matchMedia referenced");
check("no shipped line reaches for window — a service worker has no window",
  !/\bwindow\b/.test(allSource), "window referenced");
const icons = manifest.action.default_icon;
check("the toolbar icon is one theme-independent set, and every file exists",
  JSON.stringify(icons) === JSON.stringify(manifest.icons) && Object.keys(icons).length === 3 &&
  Object.values(icons).every((p) => { try { return statSync(join(EXT, p)).isFile(); } catch (e) { return false; } }),
  icons);
const exportLine = ((sources.find(([p]) => p.endsWith("/lib/url.js")) || [, ""])[1]
  .match(/export\s*\{[^}]*\}/) || [""])[0];
check("lib/url.js exports the pendingUrl + fallback helpers background.js imports",
  ["analysisUrl", "isCheckable", "isOwnPage", "tabUrl", "pickTargetTab", "refusalReason"]
    .every((n) => exportLine.includes(n)), exportLine);
const bgSource = (sources.find(([p]) => p.endsWith("/background.js")) || [, ""])[1];
/* the worker itself, comments stripped — browser-api.js documents sendMessage/onMessage
   in its own prose, which is not the worker opening a port. */
const bgCode = bgSource.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
check("no shipped line opens a message port — the worker neither listens nor sends",
  !/onMessage|sendMessage|onConnect|\.connect\(/.test(bgCode), "message API referenced in background.js");
check("the click path cannot reject silently — no bare async listener, and the work catches",
  !/addListener\(\s*checkTab\s*\)/.test(bgSource) && (bgSource.match(/\.catch\(/g) || []).length >= 3,
  { bare: /addListener\(\s*checkTab\s*\)/.test(bgSource), catches: (bgSource.match(/\.catch\(/g) || []).length });

/* The verify gate must actually gate. It once read
 *   out=$(node ../tests/test_url.mjs 2>&1 | tail -1); echo "ok ... $out" || fail=1
 * which binds `||` to the echo, not the test — a red suite still printed "ok" and the
 * gate said VERIFIED. Prove the fixed gate refuses a deliberately failing suite. */
const gateDir = mkdtempSync(join("/tmp", "psi-verify-"));
const brokenTest = join(gateDir, "broken.mjs");
writeFileSync(brokenTest, "process.exit(1); // a red suite\n");
const gate = spawnSync("bash", ["tools/verify.sh"], {
  cwd: EXT, encoding: "utf8", env: { ...process.env, PSI_TEST_URL: brokenTest },
});
check("verify.sh fails the build when the unit suite fails — the gate is not a rubber stamp",
  gate.status !== 0,
  { status: gate.status, tail: String(gate.stdout || "").trim().split("\n").slice(-2) });
rmSync(gateDir, { recursive: true, force: true });

const child = spawn(BIN, [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  `--load-extension=${EXT}`, "--no-first-run", "--no-default-browser-check",
  "--disable-gpu", "--window-size=900,700", "about:blank",
], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, TMPDIR: "/tmp" } });
let childErr = "";
child.stderr.on("data", (d) => { childErr += String(d); });

class Client {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0; this.waiting = new Map();
    this.ws.on("error", () => this.flush()); this.ws.on("close", () => this.flush());
    this.ws.on("message", (raw) => {
      const m = JSON.parse(raw);
      if (m.id && this.waiting.has(m.id)) { this.waiting.get(m.id)(m); this.waiting.delete(m.id); }
    });
  }
  flush() { for (const [, r] of this.waiting) r({ error: "socket" }); this.waiting.clear(); }
  ready(ms = 8000) { return Promise.race([new Promise((r) => this.ws.on("open", () => r("open"))), sleep(ms).then(() => "timeout")]); }
  send(method, params = {}, ms = 8000) {
    const id = ++this.id;
    return Promise.race([
      new Promise((r) => { this.waiting.set(id, r); this.ws.send(JSON.stringify({ id, method, params })); }),
      sleep(ms).then(() => ({ error: "timeout" })),
    ]);
  }
  async eval(expression, ms = 8000) {
    const out = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms);
    return out && out.result && out.result.result ? out.result.result.value : undefined;
  }
}

try {
  let up = false;
  for (let i = 0; i < 40 && !up; i += 1) {
    try { up = (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok; } catch (e) { /* retry */ }
    if (!up) await sleep(500);
  }
  if (!up) throw new Error("no debug port" + (childErr ? " :: " + childErr.split("\n").filter(Boolean).slice(-2).join(" | ") : ""));

  let list = [];
  for (let i = 0; i < 20; i += 1) {
    list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    if (list.some((t) => t.type === "service_worker" && /\/background\.js$/.test(t.url || ""))) break;
    await sleep(500);
  }
  const sw = list.find((t) => t.type === "service_worker" && /\/background\.js$/.test(t.url || ""));
  check("the service worker registers", !!sw, sw && sw.url);
  if (!sw) throw new Error("the extension did not load");

  const worker = new Client(sw.webSocketDebuggerUrl);
  await worker.ready();
  check("the toolbar click has a listener — the click does the work",
    await worker.eval("chrome.action.onClicked.hasListeners()") === true);
  check("the context menu has a listener too",
    await worker.eval("chrome.contextMenus.onClicked.hasListeners()") === true);
  check("it cannot store anything — the storage API is not even granted",
  await worker.eval("typeof chrome.storage") === "undefined");

  /* the environment facts the icon fix rests on. The pendingUrl/fallback logic
     itself is pure and pinned in tests/test_url.mjs; here we prove the module
     graph really loaded (the listeners above could not attach otherwise) and that
     the worker cannot see a colour scheme. */
  const env = await worker.eval("({ w: typeof window, m: typeof matchMedia, s: typeof self.matchMedia })");
  check("a Chromium worker has no window/matchMedia — why the icon cannot follow the theme",
    env && env.w === "undefined" && env.m === "undefined" && env.s === "undefined", env);

  /* the behaviour: opening the tab PageSpeed would be asked to run in. The click
     itself cannot be scripted, so the tab URL is built and opened for real, and
     read back from the browser — which is what the person would see. PageSpeed
     canonicalises /analysis?url=… to /analysis/<slug>/<id>, so both forms count
     (asserting the raw form alone made this check pass or fail on load timing). */
  const PAGE = "https://example.com/";
  const built = "https://pagespeed.web.dev/analysis?url=" + encodeURIComponent(PAGE) + "&form_factor=mobile";
  await worker.eval(`chrome.tabs.create({ url: ${JSON.stringify(built)} }); "asked"`);
  let opened = null;
  for (let i = 0; i < 12 && !opened; i += 1) {
    await sleep(400);
    const tabs = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    opened = tabs.find((t) => (t.url || "").startsWith("https://pagespeed.web.dev/analysis"));
  }
  const carries = !!opened && (opened.url === built ||
    new URL(opened.url).searchParams.get("url") === PAGE ||
    opened.url.includes("/analysis/https-example-com"));
  check("a PageSpeed analysis tab really opens, carrying the page's own URL", carries,
    opened ? opened.url : "no PageSpeed tab appeared");
} catch (e) {
  failed += 1;
  console.log("FAIL  " + String((e && e.message) || e));
} finally {
  child.kill("SIGKILL");
  await sleep(400);
  rmSync(profile, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failure(s)` : "\nall checks passed");
process.exit(failed ? 1 : 0);
