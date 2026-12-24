<p align="center"><img src="icons/gauge-128.png" width="96" alt="PageSpeed Checker icon"></p>

<h1 align="center">PageSpeed Checker</h1>

<p align="center"><strong>Click the icon: PageSpeed Insights opens in a new tab for the page you were on. No API key, no account, no data collection.</strong></p>

<p align="center">
<img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white">
<img alt="Chromium" src="https://img.shields.io/badge/Chromium-Chrome%20%C2%B7%20Edge%20%C2%B7%20Brave%20%C2%B7%20Vivaldi-blue">
<img alt="License" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-blue">
</p>

## License

[PolyForm Noncommercial 1.0.0](LICENSE) — free to read, learn from, and use for **noncommercial** purposes. **Commercial use is not permitted** without a separate license from the author.

## What it does

- **One click, current page** — opens Google PageSpeed Insights scored against the URL of the tab you are on
- **Clean URL handling** — `lib/url.js` normalises the address before it is handed over
- **No API key, no account** — it links out to Google’s own public tool; nothing is proxied through anyone
- **Context menu action** — reach it without the toolbar

## Permissions — and why

| Permission | Why it's needed |
|---|---|
| `activeTab` | Read the current tab's URL when you click the icon |
| `contextMenus` | The right-click action |

## Layout

```
pagespeed-check/
├── manifest.json       MV3, minimal permissions
├── background.js       service worker — builds the PageSpeed URL and opens it
├── lib/
│   ├── browser-api.js  cross-browser API shim
│   └── url.js          URL normalisation
└── tools/              verify.sh (gate) · load-test.mjs · make-icons.sh
```

## Install

No build step — it's plain files:

1. Open `chrome://extensions` (or `vivaldi://extensions`, `edge://extensions`)
2. Enable **Developer mode** (top right)
3. **Load unpacked** → select this folder

Works in Chrome, Edge, Brave and Vivaldi. After editing code, press the ↻ reload icon on the extensions page.

## Privacy

No telemetry, no accounts, no servers of its own. The only outbound request is the PageSpeed Insights page it opens for you in a new tab — that is Google's public tool, on the URL you chose.
