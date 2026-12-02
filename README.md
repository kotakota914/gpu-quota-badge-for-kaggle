# GPU Quota Badge for Kaggle

**English** | [日本語](README.ja.md)

A small Chrome extension that keeps your weekly Kaggle GPU quota in sight.
The toolbar icon shows how many GPU hours you have left, and it updates by itself whenever Kaggle shows your quota on screen.

<p>
  <img src="docs/popup-light-en.png" alt="Popup in light theme (English)" width="340">
  <img src="docs/popup-dark-ja.png" alt="Popup in dark theme (Japanese)" width="340">
</p>

<sub>Screenshots use sample data.</sub>

> **Unofficial.** This project is not affiliated with, endorsed by, or sponsored by Kaggle or Google. "Kaggle" is a trademark of its owner.

**Status:** v0.1.0, an early version. Not yet published on the Chrome Web Store. Install it from source (see below).
It has been checked as an installed extension by an automated run in Chrome, but not yet in everyday use. See [What has been verified](#what-has-been-verified).

## Why

Kaggle gives every account a weekly allowance of GPU time (30 hours at the time of writing).
The remaining time is only visible when you open the account menu or the Settings page, so it is easy to start a long training run and find out halfway through the week that the quota is gone.

This extension answers one question at a glance: **how many GPU hours do I have left this week?**

## Features

- **Badge with the time left.** The toolbar icon shows the remaining GPU time, such as `22h` or `45m`.
- **Colors by how much is left.** Blue normally, amber at one third or less, red at 10% or less.
- **Updates by itself.** Whenever Kaggle shows your quota (the account menu or the Settings page), the extension reads it. There is no button to press.
- **Honest about old values.** A reading older than a day turns the badge gray. After the weekly reset, the badge shows `?` instead of a number that is no longer true.
- **Popup with the details.** Time left, time used, the weekly limit, the time until the next reset, and when each value was read. TPU is listed too, once the Settings page has been read.
- **English and Japanese UI.** The language follows your browser setting.
- **Light and dark themes.** The popup follows your system theme.
- **No account, no API key, no server.** Nothing leaves your browser.

## Install from source

1. Download this repository: click **Code → Download ZIP** and unzip it, or run `git clone https://github.com/kotakota914/gpu-quota-badge-for-kaggle.git`.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the repository folder (the one that contains `manifest.json`).

Requires Chrome 110 or later.

## Usage

1. Sign in to Kaggle as usual.
2. Click the extension icon, then **Open Kaggle Settings**. The quota on that page is read automatically and the badge appears.
3. From then on, the badge refreshes whenever you open Kaggle's account menu (your picture at the top right) on any Kaggle page, or the Settings page.
4. Optional: in the account menu, hover over the ring next to **GPU**. Kaggle then shows "Reset in …", and the extension uses that as the reset time instead of the built-in schedule.

The extension shows the value Kaggle displayed the last time you looked. It is not a live meter. See [Known limitations](#known-limitations).

## How it works

A Chrome extension runs in separate places that cannot share variables directly. This one uses three and connects them through storage.

```mermaid
flowchart LR
  subgraph Page["Any page on www.kaggle.com"]
    C["content.js<br/>watches for changes"]
    E["readQuotas()<br/>extract.js"]
  end
  subgraph Worker["Service worker"]
    B["background.js"]
  end
  subgraph Popup["Popup"]
    P["popup.js"]
  end
  S[("chrome.storage.local")]
  T["Toolbar badge"]

  C -- "1. page changed" --> E
  E -- "2. numbers found" --> C
  C -- "3. save" --> S
  S -- "4. change event" --> B
  B -- "5. update" --> T
  S -- "read" --> P
```

| File | Role |
|---|---|
| `manifest.json` | The extension's blueprint: name, permissions, and which file does what. |
| `extract.js` | Reads the quota from the text on the page. Pure text handling, no network access. |
| `content.js` | Runs inside Kaggle pages. Watches for changes and saves what `extract.js` finds. |
| `shared.js` | Storage, the reset schedule, freshness, and the badge. Used by all three places. |
| `background.js` | Service worker. Updates the badge when a new value is saved, every 30 minutes, and on browser start. |
| `popup.html` / `popup.js` / `popup.css` | The popup. Shows the saved values. It never touches the Kaggle page. |
| `_locales/` | UI text in English and Japanese. |
| `tests/` | Automated tests. |
| `tools/check_in_chrome.mjs` | Loads the extension into a real Chrome and checks the whole flow against a fake Kaggle page. |
| `tools/make_icons.py` | Regenerates the icons with dependency-free Python. |

### Where the numbers come from

As of December 2026, Kaggle shows the quota in three places, each in its own format.

| Place | Text on screen | What is read |
|---|---|---|
| Settings page, **Quotas** section | `Kaggle GPU` / `07:23 / 30 hrs` (used / limit) | GPU and TPU: time left and limit |
| Account menu, **Your Kaggle Quota** | `GPU` / `22h 37m available of 30h` | GPU: time left and limit |
| Tooltip on the ring in the account menu | `Used: 7h:23m, Reserved by running sessions: 0h:0m, Reset in 67h:30m` | Time until the weekly reset |

`extract.js` looks at every paragraph on the page, keeps the ones whose text has exactly one of these shapes, and then checks that the label right next to it is `GPU` or `TPU`. Anything else is ignored, including the storage rows (`3.69 GB / 214.75 GB`) and the spending rows (`$0.00 / $10.00`) that sit in the same list.

## Design decisions

- **Read the screen, do not call Kaggle's internal endpoints.** The website gets these numbers from endpoints that are not a documented public API. Calling them with your login would be fragile and would go beyond what a small badge needs. The extension only reads what Kaggle has already put on your screen, and sends nothing anywhere.
- **A content script on `www.kaggle.com` instead of `activeTab`.** The two options compare like this:

  | | Read only when the icon is clicked (`activeTab`) | Read automatically (content script, this extension) |
  |---|---|---|
  | Install warning | None | "Read and change your data on www.kaggle.com" |
  | When the badge updates | Only when you open the menu or Settings **and then** click the icon | Whenever Kaggle shows the quota |
  | Reset time | Cannot be read: the tooltip disappears as soon as the pointer moves to the toolbar | Read while you hover |
  | Code running on Kaggle pages | Only at the moment of the click | On every Kaggle page, at most twice a second while the page is changing |

  A quota badge is only useful if it is current, and with `activeTab` it would be stale most of the time. The price is a site-access warning at install time, limited to this one host. The script only reads; it never modifies the page.
- **All Kaggle pages, not just `/settings`.** Kaggle switches pages without reloading (confirmed: a script variable set on the home page was still there after opening Settings from the menu), so a script limited to `/settings` would not start when you navigate there. The account menu, the most convenient source, is also on every page.
- **Parsing that survives translation.** Chrome's page translation rewrites these texts: `07:23 / 30 hrs` becomes `07:23 / 30時間` in Japanese, and `22h 37m available of 30h` becomes `30時間中22時間37分利用可能`, with the two durations swapped. So the Settings format is read by its digits and separators only, ignoring the unit, and in the account-menu format the smaller duration is taken as the time left (it can never exceed the limit). English and Japanese units are recognized. If a text does not match exactly, nothing is saved: showing no update is better than showing a wrong number.
- **Reset time: screen first, schedule as fallback.** Kaggle shows "Reset in …" only in a tooltip. The extension does not fake a mouse hover to make it appear. Until you hover there yourself, it uses the schedule confirmed on screen on 2026-12-02 (Saturday 00:00 UTC, weekly) and says so in the popup.
- **Old values are marked, not hidden.** The extension cannot know what happened after the last reading. So the popup always shows when each value was read, the badge turns gray after 24 hours, and after a reset it shows `?`.
- **Numbers and times only.** The saved data is the time left, the limit, when they were read, and the reset time. No user name or any other account detail is read or stored. It is kept in `chrome.storage.local`, so it stays on this device.
- **`textContent`, never `innerHTML`.** Everything the popup shows is inserted as text.
- **No build step, no dependencies.** Plain JavaScript, HTML, and CSS. What is in the repository is what runs.

## Permissions

| Permission | Why it is needed |
|---|---|
| Site access to `https://www.kaggle.com/*` (content script) | To read the quota that Kaggle shows on the page. The extension runs on no other site. |
| `storage` | To save the numbers that were read. |
| `alarms` | To wake up every 30 minutes and switch the badge to "old" or "reset" when time has passed. |

No other permissions are requested: no `tabs`, no `cookies`, no `scripting`, and no access to any other host.

## Privacy

- No data collection, no analytics, no tracking.
- The extension makes no network requests of its own. A test checks that the code contains no networking calls.
- On Kaggle pages it reads only the quota texts described above. It does not read your user name, email address, notebooks, or anything else.
- It saves only numbers and times (time left, limit, time of reading, reset time) in `chrome.storage.local` on your device. This data is not synced and is deleted when you remove the extension.

## Development

There is nothing to install. Tests use only what ships with Node.js (version 18 or later).

```bash
node --test
```

The tests cover the text parsing (including text as Chrome actually translated it, and look-alike rows), reading from copies of the real page structure, what gets saved, the reset schedule, freshness, badge text and colors, the content script's flow, both locale files, and the manifest.

A second check loads the extension into a real Chrome and runs the whole flow. It starts Chrome without a window in a throwaway profile, so your own Chrome is not touched, and it serves a fake Kaggle page with sample numbers instead of contacting Kaggle. It expects Chrome at the default macOS location; set `CHROME_PATH` to use another one.

```bash
node tools/check_in_chrome.mjs
```

### What has been verified

| Check | How |
|---|---|
| Logic and configuration | 27 automated tests. |
| Reading real pages | On 2026-12-02, on a signed-in Kaggle account (English UI), `extract.js` read all three places correctly: Settings (`00:00 / 30 hrs`, `00:00 / 20 hrs`), account menu (`30h available of 30h`), and tooltip (`Reset in 67h:30m`). |
| Automatic reading across page switches | The code of `shared.js`, `extract.js`, and `content.js` was run on the real site with only the storage replaced by a stand-in. Opening the menu, hovering the ring, and navigating to Settings each produced one save. One check took 0.7 ms on the Settings page. |
| Running as an installed extension | `tools/check_in_chrome.mjs` loaded the extension into Chrome 158 and passed all 25 checks against a fake Kaggle page: the content script reads the Settings rows, the account menu, and the tooltip; the service worker sets the badge text and color (blue, amber, red, gray, `?`); the 30-minute alarm is registered; the popup shows the saved values and refreshes while open; nothing is read on another site; no errors are logged. |
| Pages translated by Chrome | The same fake page was translated from English to Japanese by Chrome 158's own page translation, and the extension read the translated page: Settings (GPU and TPU), the account menu (`30時間中22時間37分利用可能`, `30時間のうち45分利用可能`), and the tooltip. One case is skipped on purpose; see [Known limitations](#known-limitations). |
| Popup | Rendered with a mocked `chrome` API: normal, low, medium, after reset, and empty states, across both themes and both languages. The popup of the loaded extension was also captured once and looked the same. |
| Manifest | Chrome 158 packaged the extension without errors. |

Not verified yet:

| Not verified | Why |
|---|---|
| Everyday use in a normal Chrome window | The automated run uses a fake page and reads the badge through Chrome's API. Nobody has yet looked at the badge on a real toolbar while using the real Kaggle site with the extension installed. |
| Non-zero usage on the real page | The account had used 0 hours that week. The `07:23 / 30 hrs` and `22h 37m available of 30h` shapes in the tests follow the format seen on screen, not a real reading. |
| Translation of the real Kaggle page | Translation was checked on the fake page, which copies the structure around the quota but not the whole site. Languages other than Japanese were not tried. |
| The notebook editor | Opening it starts a session, so it was left out of the read-only survey. Whether it shows the quota is unknown. |

To build a ZIP for the Chrome Web Store (only the files the extension needs):

```bash
mkdir -p dist && zip -r dist/gpu-quota-badge-for-kaggle-0.1.0.zip manifest.json background.js content.js extract.js shared.js popup.html popup.js popup.css _locales icons
```

To regenerate the icons:

```bash
python3 tools/make_icons.py
```

## Known limitations

- **It is not a live meter.** The value is what Kaggle displayed the last time the account menu or Settings page was open. GPU time used after that is not reflected until you open one of them again.
- **It depends on Kaggle's page structure.** If Kaggle changes how the quota is displayed, reading stops until the extension is updated. It is designed to stop rather than show a wrong number.
- **The used-time format is read as hours:minutes.** `07:23 / 30 hrs` is taken as 7 hours 23 minutes. This could not be confirmed with a non-zero value on the real page.
- **TPU comes from the Settings page only.** The account menu does not list it.
- **Translated pages: English and Japanese units only, with one gap.** When the whole quota is unused, Chrome's Japanese translation merges `30h available of 30h` into `30時間利用可能`. One number cannot be told apart as "left" or "limit", so the account menu is skipped in that case; the Settings page still reads. In other languages the Settings page should still be readable (its format is digits only), but the account menu will be skipped.
- **The reset schedule may change.** The built-in schedule is Saturday 00:00 UTC. If Kaggle changes it, the countdown is wrong until you hover over the GPU ring once.
- **One account per browser profile.** No account name is stored, so if you switch Kaggle accounts the badge shows whichever was read last.
- **The badge can lag by up to 30 minutes** when switching to the gray or `?` state.

## Roadmap

- A notification when the quota runs low
- Checking whether the notebook editor can be a source, so the value stays fresh while a session is running
- Release on the Chrome Web Store

## License

[MIT](LICENSE)
