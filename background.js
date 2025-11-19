chrome.runtime.onInstalled.addListener(function(details) {
    if (details && details.reason === 'install') {
        chrome.storage.local.set({ pinnedEmails: [] });
    }
});
