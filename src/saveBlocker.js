// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';

const LOCKDOWN_SCHEMA = 'org.gnome.desktop.lockdown';
const LOCKDOWN_KEY = 'disable-save-to-disk';
const SAVING_BLOCKED_KEY = 'saving-blocked';

// GNOME Shell skips writing the screenshot file while the lockdown key
// disable-save-to-disk is true, and reads it on every capture. SaveBlocker
// keeps it true while at least one clipboard-only capture runs.
//
// The extension's own "saving-blocked" key records that the lockdown is ours:
// a lockdown set by someone else is never touched, and if GNOME Shell stopped
// in the middle of a capture, saving is switched back on at the next start.
export class SaveBlocker {
    constructor(settings) {
        this._settings = settings;
        this._lockdown = new Gio.Settings({schema_id: LOCKDOWN_SCHEMA});
        this._holds = 0;
        this._unblock();
    }

    hold() {
        if (this._holds++ === 0 && !this._lockdown.get_boolean(LOCKDOWN_KEY)) {
            this._settings.set_boolean(SAVING_BLOCKED_KEY, true);
            this._lockdown.set_boolean(LOCKDOWN_KEY, true);
        }
    }

    release() {
        if (--this._holds === 0)
            this._unblock();
    }

    // Switches saving back on even if a capture is still running.
    destroy() {
        this._unblock();
        this._lockdown = null;
        this._settings = null;
    }

    _unblock() {
        if (!this._settings.get_boolean(SAVING_BLOCKED_KEY))
            return;
        this._lockdown.set_boolean(LOCKDOWN_KEY, false);
        this._settings.set_boolean(SAVING_BLOCKED_KEY, false);
    }
}
