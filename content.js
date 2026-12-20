// Gmail Pin content script: runs inside mail.google.com.
// Depends on shared.js (loaded first, see manifest.json), which exposes window.GmailPin.
(function () {
    'use strict';

    const GP = window.GmailPin;

    // Every Gmail-internal selector lives here, so a Gmail redesign means editing one place.
    const SELECTORS = {
        appReady: 'div[gh="tl"], div[role="main"]',
        row: 'tr.zA',
        subject: '.bog',
        sender: '.yW span[email], .yW span, .zF',
        snippet: '.y2',
        legacyThreadId: '[data-legacy-thread-id]',
        threadId: '[data-thread-id]',
        // The pin goes in front of the sender's name. Gmail's first column is too
        // narrow and sits under the checkbox, so clicks there select the email.
        buttonHost: ['.yW', 'td.yX', 'td:first-child'],
        // The "1–50 of 5,670" counter (.Dj), or failing that the whole toolbar (gh="tm").
        pageCounter: '.Dj, div[gh="tm"]'
    };

    const DEBOUNCE_DELAY = 250;
    const LIST_ID = 'gmail-pin-list';
    const TOAST_ID = 'gmail-pin-toast';

    let account = null;       // e.g. "someone@gmail.com" (or "u0" as a fallback)
    let accountPath = '/mail/u/0/';
    let pins = [];            // newest first
    let settings = GP.normalizeSettings();
    let observer = null;
    let debounceTimer = null;
    let lastHoveredRow = null;
    let lastContextRow = null;

    // ---------- styles ----------

    function injectStyles() {
        if (document.getElementById('gmail-pin-styles')) return;
        const style = document.createElement('style');
        style.id = 'gmail-pin-styles';
        style.textContent = `
            :root { --gmail-pin-color: #ea4335; }
            .gmail-pin-button {
                display: inline-flex !important;
                position: relative;
                z-index: 2;
                width: 22px; height: 22px;
                margin: 0 8px 0 0;
                cursor: pointer;
                border-radius: 50%;
                align-items: center; justify-content: center;
                font-size: 12px;
                line-height: 1;
                background-color: white;
                border: 1px solid #dadce0;
                transition: background-color .15s ease, border-color .15s ease, opacity .15s ease;
                vertical-align: middle;
                flex-shrink: 0;
                opacity: .55;
            }
            .gmail-pin-button::before { content: "📌"; }
            tr.zA:hover .gmail-pin-button, .gmail-pin-button:focus-visible { opacity: 1; }
            .gmail-pin-button:hover { background-color: #f1f3f4; border-color: #9aa0a6; }
            .gmail-pin-button:focus-visible { outline: 2px solid #1a73e8; outline-offset: 1px; }
            .gmail-pin-button.pinned {
                opacity: 1;
                background-color: color-mix(in srgb, var(--gmail-pin-color) 12%, white);
                border-color: var(--gmail-pin-color);
            }
            tr.zA.gmail-pin-flash { background-color: #fff3cd !important; }

            #${LIST_ID} {
                border-bottom: 2px solid var(--gmail-pin-color);
                font: 14px/1.3 'Google Sans', Roboto, Arial, sans-serif;
                color: #202124;
            }
            #${LIST_ID} .gp-head {
                display: flex; align-items: center; gap: 6px;
                padding: 6px 16px;
                font-size: 12px; font-weight: 600; letter-spacing: .02em;
                color: #5f6368;
                background: color-mix(in srgb, var(--gmail-pin-color) 6%, white);
            }
            #${LIST_ID} .gp-item {
                display: grid;
                grid-template-columns: 28px 200px minmax(0, 1fr) auto;
                align-items: center; column-gap: 12px;
                height: 40px;
                padding: 0 16px 0 20px;
                border-top: 1px solid #f1f3f4;
                background: color-mix(in srgb, var(--gmail-pin-color) 10%, white);
                box-shadow: inset 3px 0 0 var(--gmail-pin-color);
                cursor: pointer;
            }
            #${LIST_ID} .gp-item:hover {
                box-shadow: inset 3px 0 0 var(--gmail-pin-color), inset 0 -1px 0 #dadce0, 0 1px 3px rgba(60,64,67,.2);
            }
            #${LIST_ID} .gp-item:focus-visible { outline: 2px solid #1a73e8; outline-offset: -2px; }
            #${LIST_ID} .gp-sender, #${LIST_ID} .gp-text {
                overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
            }
            #${LIST_ID} .gp-sender { font-weight: 600; }
            #${LIST_ID} .gp-subject { font-weight: 600; }
            #${LIST_ID} .gp-snippet { color: #5f6368; }
            #${LIST_ID} .gp-date { font-size: 12px; color: #5f6368; white-space: nowrap; }
            #${LIST_ID} .gp-unpin {
                width: 22px; height: 22px; padding: 0;
                display: inline-flex; align-items: center; justify-content: center;
                font-size: 12px; line-height: 1;
                border: 1px solid var(--gmail-pin-color); border-radius: 50%;
                background: white; cursor: pointer;
            }
            #${LIST_ID} .gp-unpin:hover { background: #f1f3f4; }

            #${TOAST_ID} {
                position: fixed; left: 50%; bottom: 24px;
                transform: translateX(-50%) translateY(20px);
                background: #323232; color: white;
                padding: 10px 18px; border-radius: 6px;
                font: 14px 'Google Sans', Roboto, Arial, sans-serif;
                box-shadow: 0 3px 10px rgba(0,0,0,.3);
                opacity: 0; pointer-events: none;
                transition: opacity .2s ease, transform .2s ease;
                z-index: 2147483647;
            }
            #${TOAST_ID}.show { opacity: 1; transform: translateX(-50%) translateY(0); }
        `;
        document.head.appendChild(style);
    }

    function applySettingsToPage() {
        document.documentElement.style.setProperty('--gmail-pin-color', settings.highlightColor);
    }

    // ---------- toast (replaces the old blocking alert) ----------

    let toastTimer = null;
    function showToast(message) {
        let toast = document.getElementById(TOAST_ID);
        if (!toast) {
            toast = document.createElement('div');
            toast.id = TOAST_ID;
            toast.setAttribute('role', 'status');
            toast.setAttribute('aria-live', 'polite');
            document.body.appendChild(toast);
        }
        toast.textContent = message;
        // Force a reflow so the transition runs again for back-to-back toasts.
        void toast.offsetWidth;
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
    }

    // ---------- account detection ----------

    function detectAccount() {
        const pathMatch = location.pathname.match(/\/mail\/u\/(\d+)\//);
        accountPath = pathMatch ? `/mail/u/${pathMatch[1]}/` : '/mail/u/0/';
        // Gmail's title looks like "Inbox (3) - someone@gmail.com - Gmail".
        const titleMatch = document.title.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/);
        if (titleMatch) return titleMatch[0].toLowerCase();
        return null;
    }

    function waitForAccount() {
        return new Promise(resolve => {
            let tries = 0;
            (function check() {
                const found = detectAccount();
                if (found) return resolve(found);
                if (++tries > 20) {
                    // No email in the title after ~10s: key pins by account slot instead.
                    return resolve('u' + accountPath.match(/\d+/)[0]);
                }
                setTimeout(check, 500);
            })();
        });
    }

    // ---------- reading rows ----------

    function hashString(input) {
        let hash = 0;
        for (let i = 0; i < input.length; i++) {
            hash = ((hash << 5) - hash) + input.charCodeAt(i);
            hash |= 0;
        }
        return Math.abs(hash).toString(36);
    }

    function extractMetadata(row) {
        const text = sel => {
            const el = row.querySelector(sel);
            return el ? el.textContent.trim() : '';
        };
        const senderEl = row.querySelector(SELECTORS.sender);
        const sender = senderEl
            ? (senderEl.getAttribute('name') || senderEl.textContent || '').trim()
            : '';
        return {
            subject: text(SELECTORS.subject),
            sender,
            snippet: text(SELECTORS.snippet).replace(/^\s*-\s*/, '')
        };
    }

    // Gmail's legacy hex thread id, which also works in URLs (#all/<id>).
    function extractThreadId(row) {
        const legacy = row.querySelector(SELECTORS.legacyThreadId);
        if (legacy) {
            const id = legacy.getAttribute('data-legacy-thread-id');
            if (id && /^[0-9a-f]+$/i.test(id)) return id;
        }
        const modern = row.querySelector(SELECTORS.threadId);
        if (modern) {
            // Looks like "#thread-f:1789...": the decimal number is the same id in base 10.
            const m = (modern.getAttribute('data-thread-id') || '').match(/(\d{10,})/);
            if (m && typeof BigInt === 'function') {
                try { return BigInt(m[1]).toString(16); } catch (e) { /* ignore */ }
            }
        }
        return '';
    }

    // Stable per email: the thread id when Gmail exposes one, otherwise a hash of
    // subject + sender + snippet (no row position or time, which change as mail arrives).
    // Not cached: Gmail reuses <tr> elements for different emails when it redraws a list.
    function getRowInfo(row) {
        const threadId = extractThreadId(row);
        let id;
        if (threadId) {
            id = 't:' + threadId;
        } else {
            const m = extractMetadata(row);
            id = 'h:' + hashString(`${m.subject}|${m.sender}|${m.snippet}`);
        }
        row.setAttribute('data-pin-email-id', id);
        if (threadId) row.setAttribute('data-pin-thread-id', threadId);
        return { id, threadId };
    }

    function findVisibleRows() {
        return Array.from(document.querySelectorAll(SELECTORS.row))
            .filter(el => el.offsetParent !== null);
    }

    function findRowById(id) {
        return findVisibleRows().find(r => getRowInfo(r).id === id) || null;
    }

    function isPinned(id) {
        return pins.some(p => p.id === id);
    }

    // ---------- pin / unpin ----------

    async function togglePin(row) {
        if (!row) return;
        const info = getRowInfo(row);
        // Re-read storage so two Gmail tabs never overwrite each other's pins.
        const current = await GP.getPins(account);
        const index = current.findIndex(p => p.id === info.id);

        if (index >= 0) {
            current.splice(index, 1);
            await persist(current);
            showToast('Email unpinned');
            return;
        }

        if (current.length >= settings.maxPins) {
            showToast(`You can pin up to ${settings.maxPins} emails. Unpin one first.`);
            return;
        }

        const meta = extractMetadata(row);
        current.unshift(GP.makePin({
            id: info.id,
            threadId: info.threadId,
            subject: meta.subject,
            sender: meta.sender,
            snippet: meta.snippet,
            accountPath
        }));
        await persist(current);
        showToast('Email pinned');
    }

    async function unpinById(id) {
        const current = await GP.getPins(account);
        const next = current.filter(p => p.id !== id);
        if (next.length !== current.length) await persist(next);
    }

    async function persist(nextPins) {
        try {
            await GP.savePins(account, nextPins);
            // storage.onChanged updates the page (here and in every other Gmail tab).
        } catch (e) {
            console.error('Gmail Pin: could not save pins', e);
            showToast('Could not save your pins: ' + e.message);
        }
    }

    // ---------- rendering ----------

    function addPinButton(row, id) {
        let target = null;
        for (const sel of SELECTORS.buttonHost) {
            target = row.querySelector(sel);
            if (target) break;
        }
        if (!target) return;

        const btn = document.createElement('div');
        btn.className = 'gmail-pin-button';
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.setAttribute('data-email-id', id);

        const activate = e => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            if (btn.dataset.busy) return;
            btn.dataset.busy = '1';
            togglePin(row).finally(() => { delete btn.dataset.busy; });
        };
        btn.addEventListener('click', activate, true);
        btn.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') activate(e);
        }, true);
        // Keep Gmail from opening the email or selecting the row.
        ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick'].forEach(type =>
            btn.addEventListener(type, e => e.stopPropagation(), true));

        target.insertBefore(btn, target.firstChild);
    }

    function syncRow(row, id) {
        const pinned = isPinned(id);
        const btn = row.querySelector('.gmail-pin-button');
        if (btn) {
            btn.classList.toggle('pinned', pinned);
            const label = pinned ? 'Unpin this email' : 'Pin this email';
            btn.setAttribute('title', label);
            btn.setAttribute('aria-label', label);
            btn.setAttribute('aria-pressed', String(pinned));
        }
        // No row highlight: pins only stand out in the list at the top of page 1.
        // The filled 📌 is enough to show (and undo) a pin in the normal list.
        row.classList.remove('gmail-pin-row');
    }

    // The first number of Gmail's "101–150 of 5,670" counter, or null if not found.
    function pageStart() {
        const els = Array.from(document.querySelectorAll(SELECTORS.pageCounter))
            .filter(el => el.offsetParent !== null);
        for (const el of els) {
            const m = (el.textContent || '').match(/(\d[\d,.\s]*)\s*[–—-]\s*\d/);
            if (m) return parseInt(m[1].replace(/\D/g, ''), 10);
        }
        return null;
    }

    // Gmail's first inbox page. The address alone isn't enough: Gmail can stay on
    // "#inbox" while showing 101–150, so the page counter decides when it's there.
    // "#inbox/p3" (a later page) and "#inbox/<id>" (an open email) never count.
    function isInboxFirstPage() {
        const hash = location.hash || '#inbox';
        if (!/^#inbox(\/p1)?\/?$/.test(hash)) return false;
        const start = pageStart();
        return start === null || start === 1;
    }

    // On inbox page 1, every pin is listed above the emails as a reminder,
    // wherever the email really is. Other pages and labels are left exactly as
    // Gmail lays them out.
    function renderPinnedList(rows) {
        let list = document.getElementById(LIST_ID);
        const table = rows.length ? rows[0].closest('table') : null;

        if (!pins.length || !table || !table.parentNode || !isInboxFirstPage()) {
            if (list) list.remove();
            return;
        }
        if (!list) {
            list = document.createElement('div');
            list.id = LIST_ID;
            list.setAttribute('role', 'region');
            list.setAttribute('aria-label', 'Pinned emails');
        }
        if (list.nextSibling !== table || list.parentNode !== table.parentNode) {
            table.parentNode.insertBefore(list, table);
        }

        const signature = pins.map(p => p.id + p.pinnedAt).join(',');
        if (list.dataset.signature === signature) return;
        list.dataset.signature = signature;

        list.innerHTML = `<div class="gp-head">📌 Pinned (${pins.length}/${settings.maxPins})</div>`;
        pins.forEach(pin => {
            const item = document.createElement('div');
            item.className = 'gp-item';
            item.setAttribute('role', 'link');
            item.setAttribute('tabindex', '0');
            item.title = 'Open this email';
            item.innerHTML =
                `<button class="gp-unpin" title="Unpin" aria-label="Unpin ${GP.escapeHtml(pin.subject)}">📌</button>` +
                `<span class="gp-sender">${GP.escapeHtml(pin.sender)}</span>` +
                `<span class="gp-text"><span class="gp-subject">${GP.escapeHtml(pin.subject)}</span>` +
                (pin.snippet ? `<span class="gp-snippet"> - ${GP.escapeHtml(pin.snippet)}</span>` : '') +
                `</span>` +
                `<span class="gp-date">Pinned ${GP.escapeHtml(GP.formatPinnedAt(pin.pinnedAt))}</span>`;

            const open = e => {
                if (e.target.closest('.gp-unpin')) return;
                e.preventDefault();
                location.hash = GP.threadHash(pin);
            };
            item.addEventListener('click', open);
            item.addEventListener('keydown', e => {
                if (e.key === 'Enter') open(e);
            });
            item.querySelector('.gp-unpin').addEventListener('click', e => {
                e.preventDefault();
                e.stopPropagation();
                unpinById(pin.id).then(() => showToast('Email unpinned'));
            });
            list.appendChild(item);
        });
    }

    function openPin(pin) {
        const row = findRowById(pin.id);
        if (row) {
            row.scrollIntoView({ behavior: 'smooth', block: 'center' });
            row.classList.add('gmail-pin-flash');
            setTimeout(() => row.classList.remove('gmail-pin-flash'), 1500);
            return;
        }
        // Not on screen: let Gmail open the thread (or search for it).
        location.hash = GP.threadHash(pin);
    }

    // One pass over the page. Our own DOM changes are discarded afterwards
    // (observer.takeRecords) so they never trigger another pass.
    function render() {
        const rows = findVisibleRows();
        rows.forEach(row => {
            try {
                const { id } = getRowInfo(row);
                if (!row.querySelector('.gmail-pin-button')) addPinButton(row, id);
                syncRow(row, id);
            } catch (e) {
                console.error('Gmail Pin: error on a row', e);
            }
        });
        renderPinnedList(rows);
        if (observer) observer.takeRecords();
    }

    function scheduleRender() {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => render(), DEBOUNCE_DELAY);
    }

    function isOwnNode(node) {
        return node.nodeType === 1 && (
            node.id === LIST_ID || node.id === TOAST_ID ||
            node.classList.contains('gmail-pin-button') ||
            (node.closest && node.closest('#' + LIST_ID))
        );
    }

    function startObserver() {
        observer = new MutationObserver(records => {
            const relevant = records.some(r =>
                !isOwnNode(r.target) &&
                ![...r.addedNodes, ...r.removedNodes].every(isOwnNode)
            );
            if (relevant) scheduleRender();
        });
        // Gmail swaps whole views in and out, so watch from the body. Our own
        // changes are filtered above and flushed in render(), so this stays cheap.
        observer.observe(document.body, { childList: true, subtree: true });
    }

    // ---------- events ----------

    function trackRowsUnderPointer() {
        document.addEventListener('mouseover', e => {
            const row = e.target.closest && e.target.closest(SELECTORS.row);
            if (row) lastHoveredRow = row;
        }, true);
        document.addEventListener('contextmenu', e => {
            lastContextRow = (e.target.closest && e.target.closest(SELECTORS.row)) || null;
        }, true);
    }

    function listenForStorage() {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== 'sync') return;
            const key = GP.pinKey(account);
            if (changes[key]) pins = changes[key].newValue || [];
            if (changes[GP.SETTINGS_KEY]) {
                settings = GP.normalizeSettings(changes[GP.SETTINGS_KEY].newValue);
                applySettingsToPage();
            }
            if (changes[key] || changes[GP.SETTINGS_KEY]) render();
        });
    }

    function listenForMessages() {
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            switch (request.action) {
                case 'getAccount':
                    sendResponse({ account });
                    return false;
                case 'openPin': {
                    const pin = pins.find(p => p.id === request.pinId);
                    if (pin) openPin(pin);
                    sendResponse({ ok: !!pin });
                    return false;
                }
                case 'togglePinContext':
                    if (lastContextRow && document.contains(lastContextRow)) togglePin(lastContextRow);
                    else showToast('Right-click on an email in the list to pin it.');
                    sendResponse({ ok: true });
                    return false;
                case 'togglePinHovered':
                    if (lastHoveredRow && document.contains(lastHoveredRow)) togglePin(lastHoveredRow);
                    else showToast('Point at an email in the list, then press the shortcut.');
                    sendResponse({ ok: true });
                    return false;
            }
            return false;
        });
    }

    // Version 1.0 kept pins in chrome.storage.local under "pinnedEmails".
    async function migrateOldPins() {
        const old = await new Promise(r => chrome.storage.local.get(['pinnedEmails'], r));
        const list = Array.isArray(old.pinnedEmails) ? old.pinnedEmails : null;
        if (!list) return;
        if (list.length) {
            const current = await GP.getPins(account);
            const ids = new Set(current.map(p => p.id));
            list.forEach(p => {
                if (current.length >= settings.maxPins || !p || ids.has(p.id)) return;
                current.push(GP.makePin({
                    id: p.id, subject: p.subject, sender: p.sender, snippet: p.snippet,
                    accountPath, pinnedAt: p.pinnedAt || p.timestamp
                }));
            });
            await GP.savePins(account, current);
        }
        chrome.storage.local.remove('pinnedEmails');
    }

    // ---------- start ----------

    async function init() {
        injectStyles();
        account = await waitForAccount();
        settings = await GP.getSettings();
        applySettingsToPage();

        try { await migrateOldPins(); } catch (e) { console.warn('Gmail Pin: migration skipped', e); }
        try { await GP.pruneAllExpired(); } catch (e) { console.warn('Gmail Pin: prune skipped', e); }
        pins = await GP.getPins(account);

        listenForStorage();
        listenForMessages();
        trackRowsUnderPointer();
        startObserver();
        render();

        // Gmail is a single-page app: redraw after switching labels or opening threads.
        window.addEventListener('hashchange', scheduleRender);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') scheduleRender();
        });
    }

    (function waitForGmail() {
        if (document.body && document.querySelector(SELECTORS.appReady)) init();
        else setTimeout(waitForGmail, 500);
    })();
})();
