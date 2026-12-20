// Shared helpers used by the content script, popup, options page and background worker.
// chrome.storage.sync is the single source of truth:
//   settings        -> { maxPins, highlightColor, autoUnpinDays }
//   pins::<account> -> [pin, ...] (newest first), one key per Gmail account
(function (root) {
    'use strict';

    const PIN_KEY_PREFIX = 'pins::';
    const SETTINGS_KEY = 'settings';
    const LIMITS = { maxPinsMin: 1, maxPinsMax: 10, autoUnpinMax: 365 };
    const DEFAULT_SETTINGS = {
        maxPins: 5,
        highlightColor: '#ea4335',
        autoUnpinDays: 0 // 0 = never
    };
    // Keep each stored pin small: chrome.storage.sync allows 8 KB per key.
    const FIELD_LIMITS = { subject: 150, sender: 80, snippet: 140 };
    const DAY_MS = 24 * 60 * 60 * 1000;

    function pinKey(account) {
        return PIN_KEY_PREFIX + (account || 'default');
    }

    function accountFromKey(key) {
        return key.slice(PIN_KEY_PREFIX.length);
    }

    function isPinKey(key) {
        return typeof key === 'string' && key.startsWith(PIN_KEY_PREFIX);
    }

    function truncate(text, max) {
        if (!text) return '';
        text = String(text).trim();
        return text.length > max ? text.slice(0, max - 1) + '…' : text;
    }

    function normalizeSettings(raw) {
        const s = Object.assign({}, DEFAULT_SETTINGS, raw || {});
        let maxPins = parseInt(s.maxPins, 10);
        if (!Number.isFinite(maxPins)) maxPins = DEFAULT_SETTINGS.maxPins;
        s.maxPins = Math.min(LIMITS.maxPinsMax, Math.max(LIMITS.maxPinsMin, maxPins));

        let days = parseInt(s.autoUnpinDays, 10);
        if (!Number.isFinite(days) || days < 0) days = 0;
        s.autoUnpinDays = Math.min(LIMITS.autoUnpinMax, days);

        if (!/^#[0-9a-f]{6}$/i.test(s.highlightColor || '')) {
            s.highlightColor = DEFAULT_SETTINGS.highlightColor;
        }
        return s;
    }

    function makePin(data) {
        const now = Date.now();
        return {
            id: data.id,
            threadId: data.threadId || '',
            subject: truncate(data.subject, FIELD_LIMITS.subject) || 'No subject',
            sender: truncate(data.sender, FIELD_LIMITS.sender) || 'Unknown sender',
            snippet: truncate(data.snippet, FIELD_LIMITS.snippet),
            accountPath: data.accountPath || '/mail/u/0/',
            pinnedAt: data.pinnedAt || now
        };
    }

    // Returns the pins that are still within the auto-unpin window.
    function pruneExpired(pins, settings, now) {
        const days = settings && settings.autoUnpinDays;
        if (!days) return pins;
        const cutoff = (now || Date.now()) - days * DAY_MS;
        return pins.filter(p => (p.pinnedAt || 0) >= cutoff);
    }

    // Gmail opens a thread from its legacy hex thread id; otherwise fall back to a subject search.
    function threadHash(pin) {
        if (pin.threadId && /^[0-9a-f]+$/i.test(pin.threadId)) {
            return '#all/' + pin.threadId;
        }
        const query = 'subject:"' + (pin.subject || '').replace(/"/g, '') + '"';
        return '#search/' + encodeURIComponent(query);
    }

    function threadUrl(pin) {
        return 'https://mail.google.com' + (pin.accountPath || '/mail/u/0/') + threadHash(pin);
    }

    function formatPinnedAt(timestamp) {
        const date = new Date(timestamp);
        if (!timestamp || isNaN(date.getTime())) return 'Just now';
        return date.toLocaleString([], {
            month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    }

    function escapeHtml(text) {
        if (!text) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    // ---- chrome.storage wrappers (promise based) ----

    function storage() {
        return chrome.storage.sync;
    }

    function getSettings() {
        return new Promise(resolve => {
            storage().get([SETTINGS_KEY], r => resolve(normalizeSettings(r[SETTINGS_KEY])));
        });
    }

    function saveSettings(settings) {
        return new Promise((resolve, reject) => {
            storage().set({ [SETTINGS_KEY]: normalizeSettings(settings) }, () => {
                const err = chrome.runtime.lastError;
                err ? reject(new Error(err.message)) : resolve();
            });
        });
    }

    function getPins(account) {
        const key = pinKey(account);
        return new Promise(resolve => {
            storage().get([key], r => resolve(Array.isArray(r[key]) ? r[key] : []));
        });
    }

    function savePins(account, pins) {
        const key = pinKey(account);
        return new Promise((resolve, reject) => {
            const done = () => {
                const err = chrome.runtime.lastError;
                err ? reject(new Error(err.message)) : resolve();
            };
            if (pins.length === 0) storage().remove(key, done);
            else storage().set({ [key]: pins }, done);
        });
    }

    // { account: [pins] } for every account that has pins.
    function getAllPins() {
        return new Promise(resolve => {
            storage().get(null, all => {
                const out = {};
                Object.keys(all || {}).forEach(k => {
                    if (isPinKey(k) && Array.isArray(all[k]) && all[k].length) {
                        out[accountFromKey(k)] = all[k];
                    }
                });
                resolve(out);
            });
        });
    }

    // Removes expired pins in every account. Returns how many were removed.
    async function pruneAllExpired() {
        const settings = await getSettings();
        if (!settings.autoUnpinDays) return 0;
        const all = await getAllPins();
        let removed = 0;
        for (const account of Object.keys(all)) {
            const kept = pruneExpired(all[account], settings);
            if (kept.length !== all[account].length) {
                removed += all[account].length - kept.length;
                await savePins(account, kept);
            }
        }
        return removed;
    }

    root.GmailPin = {
        PIN_KEY_PREFIX, SETTINGS_KEY, DEFAULT_SETTINGS, LIMITS,
        pinKey, accountFromKey, isPinKey, truncate, normalizeSettings, makePin,
        pruneExpired, threadHash, threadUrl, formatPinnedAt, escapeHtml,
        getSettings, saveSettings, getPins, savePins, getAllPins, pruneAllExpired
    };
})(typeof self !== 'undefined' ? self : this);
