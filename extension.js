// Copy-First Screenshots: GNOME Shell screenshots go to the clipboard only.
//
// - Shots taken from the screenshot UI are not saved, unless the save button
//   in the UI (or the D key) is switched on for that shot. It switches back
//   off every time the UI opens.
// - The quick shortcuts (whole screen, window) are clipboard-only too.
// - Feedback after a screenshot is configurable ("feedback" setting): GNOME's
//   "Screenshot captured" notification (default), a short OSD bubble like the
//   volume one, or nothing. A bubble is cleared before the next capture, so it
//   never ends up in a screenshot.
// - Screenshots requested by apps (through the portal) keep GNOME's normal
//   behavior, because GNOME only hands the picture to the app as a saved file.
//
// How "don't save" works: GNOME Shell skips writing the file while
// org.gnome.desktop.lockdown disable-save-to-disk is true, and reads that key
// on every capture. The key is switched on only for the duration of one
// clipboard-only capture, then switched back off (see SaveBlocker).
//
// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Screenshot from 'resource:///org/gnome/shell/ui/screenshot.js';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

const LOCKDOWN_SCHEMA = 'org.gnome.desktop.lockdown';
const LOCKDOWN_KEY = 'disable-save-to-disk';
const SAVING_BLOCKED_KEY = 'saving-blocked';
const KEYBINDINGS_SCHEMA = 'org.gnome.shell.keybindings';

// Icon of the notification source GNOME creates for every screenshot.
const SCREENSHOT_NOTIFICATION_ICON = 'screenshot-recorded-symbolic';

// GNOME fades OSD bubbles out over 100 ms (FADE_TIME in osdWindow.js).
const BUBBLE_FADE_WAIT_MS = 150;

// ScreenshotUI.open() mode for screenshots requested by apps (private enum in
// screenshot.js: SCREENSHOT = 0, SCREENCAST = 1, SCREENSHOT_ONLY = 2).
const UI_MODE_APP_REQUEST = 2;

// Same action modes GNOME Shell 46 uses for its own screenshot shortcuts.
const UI_ACTION_MODES = Shell.ActionMode.ALL & ~Shell.ActionMode.LOGIN_SCREEN;
const RESTRICTED_ACTION_MODES = UI_ACTION_MODES &
    ~(Shell.ActionMode.LOCK_SCREEN | Shell.ActionMode.UNLOCK_SCREEN);

// Keeps saving to disk switched off while at least one clipboard-only capture
// runs. The "saving-blocked" key records that the switch is ours: a value set
// by someone else is never touched, and if GNOME Shell stopped in the middle
// of a capture, saving is switched back on the next time this starts.
class SaveBlocker {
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
        if (--this._holds === 0 && !this._destroyed)
            this._unblock();
    }

    // Switches saving back on at once, even if a capture is still running.
    destroy() {
        this._destroyed = true;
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

export default class CopyFirstScreenshots extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._saveBlocker = new SaveBlocker(this._settings);
        this._pending = new Map();
        this._ui = Main.screenshotUI;

        this._addSaveButton();
        this._patchScreenshotUI();
        this._replaceQuickShortcuts(true);
        this._handleScreenshotNotifications();
    }

    disable() {
        this._replaceQuickShortcuts(false);

        this._injections.clear();
        this._injections = null;

        Main.messageTray.disconnectObject(this);
        for (const source of this._popupSources)
            source.disconnectObject(this);
        this._popupSources = null;

        for (const [id, callback] of this._pending) {
            GLib.source_remove(id);
            callback();
        }
        this._pending = null;

        this._saveBlocker.destroy();
        this._saveBlocker = null;

        this._ui.disconnectObject(this);
        this._ui._shotButton.disconnectObject(this);
        this._tooltip.destroy();
        this._tooltip = null;
        this._saveButton.destroy();
        this._saveButton = null;
        this._buttonRow.style = this._buttonRowStyle;
        this._buttonRow = null;

        this._ui = null;
        this._settings = null;
    }

    // --- Save button in the screenshot UI ----------------------------------

    _addSaveButton() {
        const ui = this._ui;

        // Same look as the "Show Pointer" button, in the same row.
        this._saveButton = new St.Button({
            style_class: 'screenshot-ui-show-pointer-button',
            icon_name: 'document-save-symbolic',
            toggle_mode: true,
        });
        this._buttonRow = ui._showPointerButtonContainer;
        this._buttonRowStyle = this._buttonRow.style;
        this._buttonRow.style = 'spacing: 12px;';
        this._buttonRow.insert_child_at_index(this._saveButton, 0);

        this._tooltip = new Screenshot.Tooltip(this._saveButton, {
            text: 'Also Save to Pictures (D)',
            style_class: 'screenshot-ui-tooltip',
            visible: false,
        });
        ui.add_child(this._tooltip);

        ui._shotButton.connectObject('notify::checked',
            () => this._syncSaveButton(), this);

        // D toggles the button, next to GNOME's own one-letter keys
        // (S selection, C screen, W window, P pointer, V recording).
        ui.connectObject('key-press-event', (_actor, event) => {
            const symbol = event.get_key_symbol();
            if ((symbol === Clutter.KEY_d || symbol === Clutter.KEY_D) &&
                this._saveButton.visible) {
                this._saveButton.checked = !this._saveButton.checked;
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }, this);

        this._syncSaveButton();
    }

    _syncSaveButton() {
        // Hidden for screen recordings (always saved) and for app requests
        // (always saved, so the app gets its picture).
        if (!this._saveButton) // disabled while open() waited for a bubble
            return;
        this._saveButton.visible = this._ui._shotButton.checked &&
            this._ui._currentMode !== UI_MODE_APP_REQUEST;
    }

    _patchScreenshotUI() {
        const ext = this;
        this._injections = new InjectionManager();
        const proto = Object.getPrototypeOf(this._ui);

        this._injections.overrideMethod(proto, 'open', original => {
            return async function (...args) {
                // open() captures the screen first, so clear any bubble.
                if (!this.visible) {
                    ext._saveButton.checked = false;
                    await ext._hideBubbles();
                }
                const result = original.apply(this, args);
                ext._syncSaveButton();
                return await result;
            };
        });

        this._injections.overrideMethod(proto, '_saveScreenshot', original => {
            return function (...args) {
                const save = ext._saveButton.checked ||
                    this._currentMode === UI_MODE_APP_REQUEST;
                if (save)
                    return original.apply(this, args);
                return ext._withoutSaving(() => original.apply(this, args));
            };
        });
    }

    // --- Quick shortcuts (whole screen, window) ----------------------------

    // Re-registers GNOME's two quick screenshot shortcuts with the same
    // handlers GNOME Shell 46 uses, wrapped in _withoutSaving() when enabled.
    _replaceQuickShortcuts(clipboardOnly) {
        const settings = new Gio.Settings({schema_id: KEYBINDINGS_SCHEMA});
        const wrap = fn => clipboardOnly ? () => this._withoutSaving(fn) : fn;

        Main.wm.removeKeybinding('screenshot');
        Main.wm.addKeybinding('screenshot', settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            UI_ACTION_MODES,
            async () => {
                if (clipboardOnly)
                    await this._hideBubbles();
                await wrap(async () => {
                    try {
                        const shooter = new Shell.Screenshot();
                        const [content] = await shooter.screenshot_stage_to_content();
                        await Screenshot.captureScreenshot(
                            content.get_texture(), null, 1, null);
                    } catch (e) {
                        logError(e, 'Error capturing screenshot');
                    }
                })();
            });

        // Captures only the window's own content, so a bubble can't show up.
        Main.wm.removeKeybinding('screenshot-window');
        Main.wm.addKeybinding('screenshot-window', settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT | Meta.KeyBindingFlags.PER_WINDOW,
            RESTRICTED_ACTION_MODES,
            (_display, window) => wrap(async () => {
                try {
                    const actor = window.get_compositor_private();
                    const content = actor.paint_to_content(null);
                    await Screenshot.captureScreenshot(
                        content.get_texture(), null, 1, null);
                } catch (e) {
                    logError(e, 'Error capturing screenshot');
                }
            })());
    }

    // --- Feedback after a screenshot ---------------------------------------

    // GNOME adds a new notification source for every screenshot. With the
    // "notification" feedback it is left alone. Otherwise its notification is
    // marked as seen before a banner is requested (so none is shown) and then
    // removed, and a bubble is shown instead (or nothing).
    _handleScreenshotNotifications() {
        this._popupSources = new Set();

        Main.messageTray.connectObject('source-added', (_tray, source) => {
            if (this._settings.get_string('feedback') === 'notification')
                return;

            // Read the icon itself: Source.iconName always returns null in 46.
            const icon = source.icon;
            if (!(icon instanceof Gio.ThemedIcon) ||
                !icon.get_names().includes(SCREENSHOT_NOTIFICATION_ICON))
                return;

            this._popupSources.add(source);
            source.connectObject(
                'notification-added', (_source, notification) => {
                    // GNOME adds "Show in Files" only when a file was saved.
                    const saved = notification.actions.length > 0;
                    notification.acknowledged = true;
                    this._runLater(0, () => notification.destroy());
                    if (this._settings.get_string('feedback') === 'bubble')
                        this._showBubble(saved);
                },
                'destroy', () => this._popupSources?.delete(source),
                this);
        }, this);
    }

    // GNOME's own OSD bubble (as for volume and brightness), on the monitor
    // with the pointer. It hides itself after 1.5 s.
    _showBubble(saved) {
        const icon = new Gio.ThemedIcon({
            name: saved ? 'document-save-symbolic' : 'edit-copy-symbolic',
        });
        const label = saved ? 'Saved and copied' : 'Copied to clipboard';
        Main.osdWindowManager.show(
            global.display.get_current_monitor(), icon, label, null);
    }

    // Hides any visible OSD bubble and waits for its fade-out, so it is gone
    // before GNOME captures the screen. Returns at once if none is visible.
    async _hideBubbles() {
        const bubbles = Main.osdWindowManager._osdWindows ?? [];
        if (!bubbles.some(bubble => bubble?.visible))
            return;

        Main.osdWindowManager.hideAll();
        await new Promise(resolve => this._runLater(BUBBLE_FADE_WAIT_MS, resolve));
    }

    // --- Helpers -----------------------------------------------------------

    // Runs one capture with saving to disk switched off. If the extension was
    // disabled while a shortcut waited for a bubble, the capture runs as in
    // stock GNOME.
    async _withoutSaving(capture) {
        const blocker = this._saveBlocker;
        if (!blocker)
            return capture();
        blocker.hold();
        try {
            return await capture();
        } finally {
            blocker.release();
        }
    }

    // Runs callback after delayMs (0: as soon as idle). disable() removes
    // the ones still waiting and runs them at once.
    _runLater(delayMs, callback) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
            this._pending.delete(id);
            callback();
            return GLib.SOURCE_REMOVE;
        });
        this._pending.set(id, callback);
    }
}
