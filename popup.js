// Gmail Pin popup. Reads pins straight from chrome.storage.sync and re-renders on change.
(function () {
    'use strict';

    const GP = window.GmailPin;
    const GMAIL_URL = 'https://mail.google.com/*';

    // ---- talking to Gmail tabs ----

    function queryGmailTabs() {
        return new Promise(resolve => chrome.tabs.query({ url: GMAIL_URL }, tabs => resolve(tabs || [])));
    }

    function sendToTab(tabId, message) {
        return new Promise(resolve => {
            chrome.tabs.sendMessage(tabId, message, response => {
                if (chrome.runtime.lastError) return resolve(null);
                resolve(response || null);
            });
        });
    }

    // [{ tab, account }] for every Gmail tab whose content script answers.
    async function gmailTabsWithAccounts() {
        const tabs = await queryGmailTabs();
        const results = await Promise.all(tabs.map(async tab => {
            const r = await sendToTab(tab.id, { action: 'getAccount' });
            return { tab, account: r && r.account };
        }));
        return results.filter(r => r.account);
    }

    function focusTab(tab) {
        chrome.tabs.update(tab.id, { active: true });
        chrome.windows.update(tab.windowId, { focused: true });
    }

    async function openPin(account, pin) {
        const tabs = await gmailTabsWithAccounts();
        const match = tabs.find(t => t.account === account);
        if (match) {
            await sendToTab(match.tab.id, { action: 'openPin', pinId: pin.id });
            focusTab(match.tab);
        } else {
            chrome.tabs.create({ url: GP.threadUrl(pin) });
        }
        window.close();
    }

    async function unpin(account, pinId) {
        const pins = await GP.getPins(account);
        await GP.savePins(account, pins.filter(p => p.id !== pinId));
        // storage.onChanged re-renders this popup and updates every Gmail tab.
    }

    // ---- rendering ----

    function pinItem(account, pin) {
        const item = document.createElement('div');
        item.className = 'email-item';

        const info = document.createElement('div');
        info.className = 'email-info';
        info.setAttribute('role', 'button');
        info.setAttribute('tabindex', '0');
        info.title = 'Open in Gmail';
        info.innerHTML = `
            <div class="email-subject">${GP.escapeHtml(pin.subject)}</div>
            <div class="email-sender">From: ${GP.escapeHtml(pin.sender)}</div>
            ${pin.snippet ? `<div class="email-snippet">${GP.escapeHtml(pin.snippet)}</div>` : ''}
            <div class="email-time">Pinned ${GP.escapeHtml(GP.formatPinnedAt(pin.pinnedAt))}</div>
        `;
        const open = e => { e.preventDefault(); openPin(account, pin); };
        info.addEventListener('click', open);
        info.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') open(e);
        });

        const button = document.createElement('button');
        button.className = 'unpin-btn';
        button.textContent = 'Unpin';
        button.setAttribute('aria-label', `Unpin ${pin.subject}`);
        button.addEventListener('click', e => {
            e.stopPropagation();
            unpin(account, pin.id);
        });

        item.append(info, button);
        return item;
    }

    async function render() {
        const [settings, all, tabs] = await Promise.all([
            GP.getSettings(), GP.getAllPins(), gmailTabsWithAccounts()
        ]);
        const list = document.getElementById('pinnedEmailsList');
        const openAccounts = tabs.map(t => t.account);

        document.getElementById('noGmailNotice').hidden = tabs.length > 0;

        // Accounts open in a tab come first.
        const accounts = Object.keys(all).sort((a, b) => {
            const ia = openAccounts.indexOf(a), ib = openAccounts.indexOf(b);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
        });

        const total = accounts.reduce((n, a) => n + all[a].length, 0);
        const countLabel = accounts.length <= 1
            ? `${total}/${settings.maxPins}`
            : `${total} pinned`;
        document.getElementById('pinCount').textContent = total ? countLabel : '';

        list.innerHTML = '';
        if (!total) {
            list.innerHTML = '<div class="empty-state">No emails pinned yet</div>';
            return;
        }

        accounts.forEach(account => {
            if (accounts.length > 1) {
                const heading = document.createElement('div');
                heading.className = 'account-heading';
                heading.textContent = `${account} (${all[account].length}/${settings.maxPins})`;
                list.appendChild(heading);
            }
            all[account].forEach(pin => list.appendChild(pinItem(account, pin)));
        });
    }

    function showShortcut() {
        if (!chrome.commands || !chrome.commands.getAll) return;
        chrome.commands.getAll(commands => {
            const cmd = (commands || []).find(c => c.name === 'toggle-pin');
            const el = document.getElementById('shortcutKey');
            if (el) el.textContent = (cmd && cmd.shortcut) || 'a shortcut (set one in chrome://extensions/shortcuts)';
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        document.getElementById('settingsButton').addEventListener('click', () => {
            chrome.runtime.openOptionsPage();
        });
        document.getElementById('openGmailButton').addEventListener('click', () => {
            chrome.tabs.create({ url: 'https://mail.google.com/' });
            window.close();
        });
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'sync') render();
        });
        showShortcut();
        GP.pruneAllExpired().finally(render);
    });
})();
