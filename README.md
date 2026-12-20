# 📌 Gmail Pin

A Chrome extension that pins important emails to the top of your Gmail inbox, which Gmail has no built-in way to do.

<!-- Add a screenshot or GIF here, e.g. docs/demo.gif -->

## Features

- **Pin from the inbox**: a 📌 button in front of the sender's name on every email. It turns red once the email is pinned.
- **Reminders on page 1**: the first page of your inbox always starts with a "📌 Pinned" list of every pin, even an email from page 3 or an older label. Click one to open it. Everywhere else, Gmail's list is left exactly as it is.
- **Three ways to pin**: the 📌 button, the right-click menu (*Pin / unpin this email*), or the keyboard shortcut **Alt+Shift+P** while pointing at an email.
- **Popup**: lists your pins with sender, snippet and the date pinned. Click one to open it in Gmail, or click **Unpin**. The toolbar icon shows how many emails are pinned.
- **Several accounts**: pins are kept separately for each Gmail account.
- **Synced**: pins and settings sync across your computers through your Chrome profile (`chrome.storage.sync`).
- **Settings**: the maximum number of pins (1–10, default 5), the highlight colour, and an optional auto-unpin after a number of days.
- **Keyboard and screen-reader friendly**: pin buttons and pins can be reached with Tab and pressed with Enter or Space.

## Install (developer mode)

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose this folder.
5. Reload any open Gmail tabs.

To change the keyboard shortcut, go to `chrome://extensions/shortcuts`.

## How to use

1. Open [Gmail](https://mail.google.com).
2. Hover over an email and click its 📌, right-click it and choose **Pin / unpin this email**, or point at it and press **Alt+Shift+P**.
3. Go to the first page of your inbox: all your pinned emails are listed at the top.
4. To unpin, click the 📌 on the email or in the Pinned list, or click **Unpin** in the popup.
5. Click ⚙️ in the popup to change the settings.

## Project structure

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3) |
| `shared.js` | Storage, settings and formatting helpers used by every other script |
| `content.js` | Runs inside Gmail: adds the pin buttons, draws the page-1 Pinned list and shows toasts |
| `background.js` | Service worker: right-click menu, keyboard shortcut, badge count, auto-unpin timer |
| `popup.html` / `popup.js` / `popup.css` | The toolbar popup |
| `options.html` / `options.js` | The settings page |

`chrome.storage.sync` is the single source of truth. The popup and every Gmail tab listen to `chrome.storage.onChanged`, so a pin made in one place shows up everywhere straight away.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Save your pins and settings |
| `contextMenus` | The *Pin / unpin this email* right-click item |
| `alarms` | Check once an hour for pins that have passed their auto-unpin time |
| `https://mail.google.com/*` | Run on Gmail, and let the popup find your Gmail tabs |

Your pins never leave your browser, apart from Chrome's own sync of your profile data.

## Known limitations

- Gmail has no public API for its web page. This extension relies on Gmail's internal class names (all kept in the `SELECTORS` object at the top of `content.js`), so a Gmail redesign may break it until those are updated.
- The Pinned list appears on the first page of the Inbox (Primary), checked with Gmail's "1–50 of …" counter. It isn't shown on later pages, in other labels or in the Promotions/Social tabs.
- If Gmail doesn't expose an email's thread ID, opening that pin falls back to a Gmail search by subject.
- `chrome.storage.sync` limits each item to about 8 KB, so subjects and snippets are shortened when saved.

## Upgrading from 1.0

Version 1.0 kept pins in `chrome.storage.local`. When you open Gmail, version 2 moves them to the current account automatically.

## License

[MIT](LICENSE)
