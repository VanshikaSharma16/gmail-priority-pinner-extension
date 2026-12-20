# Changelog

## 2.0.0

### Added
- 📌 Pinned list at the top of inbox page 1 that shows every pin as a reminder, wherever the email really is.
- Clicking a pin opens the email in Gmail, using its thread ID when available.
- Right-click menu item and keyboard shortcut (Alt+Shift+P) to pin the email under the pointer.
- Settings page: maximum pins (1–10), highlight colour, auto-unpin after N days.
- Pin count on the toolbar icon.
- Separate pins for each Gmail account.
- Pins and settings sync across computers (`chrome.storage.sync`).
- Keyboard and screen-reader support for pin buttons and pins.
- README, LICENSE, .gitignore and this changelog.

### Changed
- Email IDs now come from Gmail's thread ID, or from a hash of subject, sender and snippet. They no longer depend on the row's position, so pins survive new mail arriving.
- Gmail's own rows are no longer moved or recoloured: pins only stand out in the list at the top of page 1, and the 📌 on a pinned email turns red. This also removes the 2-second polling timer and the loop where reordering triggered itself.
- The 📌 button sits in front of the sender's name instead of in Gmail's narrow first column, where the checkbox took its clicks.
- The pin limit now shows a small toast instead of a blocking `alert()`.
- The popup shows the newest pin first, with the date as well as the time, and tells you when Gmail isn't open.
- All Gmail selectors live in one `SELECTORS` object.
- Storage is the single source of truth; the popup and Gmail tabs react to `storage.onChanged` instead of passing messages back and forth.

### Removed
- The unused `activeTab` and `scripting` permissions.
- The popup's Refresh button (no longer needed).

### Migration
- Pins saved by 1.0 in `chrome.storage.local` move to the current account the first time Gmail opens.

## 1.0
- First version: pin up to 5 emails, highlighted and moved to the top of the inbox.
