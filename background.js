// Gmail Pin service worker: context menu, keyboard shortcut, badge and auto-unpin.
importScripts('shared.js');

const GP = self.GmailPin;
const MENU_ID = 'gmail-pin-toggle';
const PRUNE_ALARM = 'gmail-pin-prune';

function setupContextMenu() {
    chrome.contextMenus.removeAll(() => {
        chrome.contextMenus.create({
            id: MENU_ID,
            title: 'Pin / unpin this email',
            contexts: ['all'],
            documentUrlPatterns: ['https://mail.google.com/*']
        });
    });
}

async function updateBadge() {
    const all = await GP.getAllPins();
    const total = Object.values(all).reduce((n, list) => n + list.length, 0);
    chrome.action.setBadgeText({ text: total ? String(total) : '' });
    chrome.action.setBadgeBackgroundColor({ color: '#ea4335' });
}

function sendToTab(tabId, message) {
    chrome.tabs.sendMessage(tabId, message, () => {
        // The tab may not have the content script yet (e.g. opened before install).
        void chrome.runtime.lastError;
    });
}

chrome.runtime.onInstalled.addListener(() => {
    setupContextMenu();
    chrome.alarms.create(PRUNE_ALARM, { periodInMinutes: 60 });
    GP.pruneAllExpired().finally(updateBadge);
});

chrome.runtime.onStartup.addListener(() => {
    GP.pruneAllExpired().finally(updateBadge);
});

chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === PRUNE_ALARM) GP.pruneAllExpired();
});

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && Object.keys(changes).some(GP.isPinKey)) updateBadge();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU_ID && tab && tab.id >= 0) {
        sendToTab(tab.id, { action: 'togglePinContext' });
    }
});

chrome.commands.onCommand.addListener((command, tab) => {
    if (command !== 'toggle-pin') return;
    const run = t => {
        if (t && t.id >= 0 && /^https:\/\/mail\.google\.com\//.test(t.url || '')) {
            sendToTab(t.id, { action: 'togglePinHovered' });
        }
    };
    if (tab) run(tab);
    else chrome.tabs.query({ active: true, currentWindow: true }, tabs => run(tabs[0]));
});
