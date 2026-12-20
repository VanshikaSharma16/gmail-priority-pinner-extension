(function () {
    'use strict';

    const GP = window.GmailPin;
    const $ = id => document.getElementById(id);

    function fill(settings) {
        $('maxPins').value = settings.maxPins;
        $('highlightColor').value = settings.highlightColor;
        $('autoUnpinDays').value = settings.autoUnpinDays;
    }

    function flash(message, isError) {
        const status = $('status');
        status.textContent = message;
        status.classList.toggle('error', !!isError);
        clearTimeout(flash.timer);
        flash.timer = setTimeout(() => { status.textContent = ''; }, 2500);
    }

    async function save(settings) {
        try {
            const normalized = GP.normalizeSettings(settings);
            await GP.saveSettings(normalized);
            fill(normalized);
            const removed = await GP.pruneAllExpired();
            flash(removed ? `Saved. ${removed} expired pin(s) removed.` : 'Saved.');
        } catch (e) {
            flash('Could not save: ' + e.message, true);
        }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        fill(await GP.getSettings());

        $('save').addEventListener('click', () => save({
            maxPins: $('maxPins').value,
            highlightColor: $('highlightColor').value,
            autoUnpinDays: $('autoUnpinDays').value
        }));

        $('reset').addEventListener('click', () => save(GP.DEFAULT_SETTINGS));
    });
})();
