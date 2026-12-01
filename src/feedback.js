// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const SHELL_MAJOR = Number(Config.PACKAGE_VERSION.split('.')[0]);

// Icon of the notification source for screenshots: a new source per
// screenshot up to GNOME 48, one "Screen Capture" source shared with screen
// recordings from 49.
const SCREENSHOT_SOURCE_ICONS = ['screenshot-recorded-symbolic', 'screenshooter-symbolic'];

// GNOME fades OSD bubbles out over 100 ms (FADE_TIME in osdWindow.js).
const BUBBLE_FADE_WAIT_MS = 150;

// What follows a screenshot, by the "feedback" setting: GNOME's own
// "Screenshot captured" notification, a short OSD bubble like the volume one
// instead, or nothing.
export class Feedback {
    constructor(settings) {
        this._settings = settings;
        this._sources = new Set();
        this._notificationsToRemove = new Set();
        this._removeId = 0;
        this._fadeWait = null;

        Main.messageTray.connectObject('source-added',
            (_tray, source) => this._onSourceAdded(source), this);
        for (const source of Main.messageTray.getSources())
            this._onSourceAdded(source);
    }

    destroy() {
        if (this._fadeWait) {
            GLib.source_remove(this._fadeWait.id);
            this._fadeWait.resolve();
            this._fadeWait = null;
        }
        if (this._removeId) {
            GLib.source_remove(this._removeId);
            this._removeId = 0;
        }

        Main.messageTray.disconnectObject(this);
        for (const source of this._sources)
            source.disconnectObject(this);
        this._sources = null;

        for (const notification of this._notificationsToRemove)
            notification.destroy();
        this._notificationsToRemove = null;
        this._settings = null;
    }

    // Hides any visible bubble and resolves once its fade-out is over, so it
    // is gone before GNOME captures the screen.
    hideBubbles() {
        if (this._fadeWait)
            return this._fadeWait.promise;
        if (!Main.osdWindowManager._osdWindows.some(bubble => bubble.visible))
            return Promise.resolve();

        Main.osdWindowManager.hideAll();
        const wait = {};
        wait.promise = new Promise(resolve => (wait.resolve = resolve));
        wait.id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, BUBBLE_FADE_WAIT_MS, () => {
            this._fadeWait = null;
            wait.resolve();
            return GLib.SOURCE_REMOVE;
        });
        this._fadeWait = wait;
        return wait.promise;
    }

    _onSourceAdded(source) {
        // Source.iconName always returns null in GNOME Shell 46; read the icon.
        const {icon} = source;
        if (!(icon instanceof Gio.ThemedIcon) ||
            !icon.get_names().some(name => SCREENSHOT_SOURCE_ICONS.includes(name)))
            return;

        this._sources.add(source);
        source.connectObject(
            'notification-added', (_source, notification) => this._replace(notification),
            'destroy', () => this._sources.delete(source),
            this);
    }

    // Marks the notification as seen before GNOME asks for its banner, so no
    // banner is shown, then removes it and shows the bubble if chosen.
    _replace(notification) {
        // Only screenshot notifications carry the image; recording ones don't.
        if (this._settings.get_string('feedback') === 'notification' ||
            !(notification.gicon instanceof St.ImageContent))
            return;

        // GNOME adds "Show in Files" only when a file was saved.
        const saved = notification.actions.length > 0;
        notification.acknowledged = true;
        this._removeLater(notification);
        if (this._settings.get_string('feedback') === 'bubble')
            this._showBubble(saved);
    }

    // GNOME requests the banner right after announcing the notification, so
    // it is removed once the main loop is idle.
    _removeLater(notification) {
        this._notificationsToRemove.add(notification);
        if (this._removeId)
            return;
        this._removeId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._removeId = 0;
            for (const pending of this._notificationsToRemove)
                pending.destroy();
            this._notificationsToRemove.clear();
            return GLib.SOURCE_REMOVE;
        });
    }

    // GNOME's own OSD bubble, on the monitor with the pointer. It hides
    // itself after 1.5 s.
    _showBubble(saved) {
        const icon = new Gio.ThemedIcon({
            name: saved ? 'document-save-symbolic' : 'edit-copy-symbolic',
        });
        const label = saved ? 'Saved and copied' : 'Copied to clipboard';
        const monitor = global.display.get_current_monitor();
        if (SHELL_MAJOR >= 49)
            Main.osdWindowManager.showOne(monitor, icon, label, null);
        else
            Main.osdWindowManager.show(monitor, icon, label, null);
    }
}
