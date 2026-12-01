// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// SPDX-License-Identifier: GPL-2.0-or-later

// Copy-First Screenshots: GNOME Shell screenshots go to the clipboard only.
//
// - Shots taken from the screenshot UI are not saved, unless the save button
//   (saveButton.js) is switched on for that shot.
// - The quick shortcuts (whole screen, window) are clipboard-only too.
// - Feedback after a screenshot is configurable (feedback.js).
// - Screenshots requested by apps (through the portal) keep GNOME's normal
//   behavior, because GNOME only hands the picture to the app as a saved file.
//
// Saving is switched off for one capture at a time (saveBlocker.js).

import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Screenshot from 'resource:///org/gnome/shell/ui/screenshot.js';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Feedback} from './feedback.js';
import {SaveBlocker} from './saveBlocker.js';
import {SaveButton, UI_MODE_APP_REQUEST} from './saveButton.js';

const KEYBINDINGS_SCHEMA = 'org.gnome.shell.keybindings';

// Same action modes GNOME Shell 46 uses for its own screenshot shortcuts.
const UI_ACTION_MODES = Shell.ActionMode.ALL & ~Shell.ActionMode.LOGIN_SCREEN;
const RESTRICTED_ACTION_MODES = UI_ACTION_MODES &
    ~(Shell.ActionMode.LOCK_SCREEN | Shell.ActionMode.UNLOCK_SCREEN);

// The two quick-screenshot handlers below are GNOME Shell 46's own, from
// js/ui/screenshot.js (GPL-2.0-or-later).
async function captureScreen() {
    try {
        const shooter = new Shell.Screenshot();
        const [content] = await shooter.screenshot_stage_to_content();
        await Screenshot.captureScreenshot(content.get_texture(), null, 1, null);
    } catch (e) {
        logError(e, 'Error capturing screenshot');
    }
}

async function captureWindow(window) {
    try {
        const actor = window.get_compositor_private();
        const content = actor.paint_to_content(null);
        await Screenshot.captureScreenshot(content.get_texture(), null, 1, null);
    } catch (e) {
        logError(e, 'Error capturing screenshot');
    }
}

export default class CopyFirstScreenshots extends Extension {
    enable() {
        const settings = this.getSettings();
        this._saveBlocker = new SaveBlocker(settings);
        this._feedback = new Feedback(settings);
        this._saveButton = new SaveButton(Main.screenshotUI);
        this._patchScreenshotUI();
        this._registerQuickShortcuts(true);
    }

    disable() {
        this._registerQuickShortcuts(false);
        this._injections.clear();
        this._injections = null;
        this._saveButton.destroy();
        this._saveButton = null;
        this._feedback.destroy();
        this._feedback = null;
        this._saveBlocker.destroy();
        this._saveBlocker = null;
    }

    _patchScreenshotUI() {
        const ext = this;
        this._injections = new InjectionManager();
        const proto = Object.getPrototypeOf(Main.screenshotUI);

        this._injections.overrideMethod(proto, 'open', original => {
            return async function (...args) {
                if (!this.visible) {
                    ext._saveButton.reset();
                    // open() captures the screen first; keep a bubble out of it.
                    await ext._feedback.hideBubbles();
                }
                const result = original.apply(this, args);
                // open() sets the mode synchronously. The button is gone if
                // the extension was disabled while the bubble faded.
                ext._saveButton?.sync();
                return await result;
            };
        });

        this._injections.overrideMethod(proto, '_saveScreenshot', original => {
            return function (...args) {
                if (ext._saveButton.checked || this._currentMode === UI_MODE_APP_REQUEST)
                    return original.apply(this, args);
                return ext._withoutSaving(() => original.apply(this, args));
            };
        });
    }

    // Registers GNOME's two quick-screenshot shortcuts again, clipboard-only
    // when enabled, or with GNOME's plain handlers when disabled.
    _registerQuickShortcuts(clipboardOnly) {
        const settings = new Gio.Settings({schema_id: KEYBINDINGS_SCHEMA});

        Main.wm.removeKeybinding('screenshot');
        Main.wm.addKeybinding('screenshot', settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            UI_ACTION_MODES,
            clipboardOnly
                ? async () => {
                    await this._feedback.hideBubbles();
                    await this._withoutSaving(captureScreen);
                }
                : captureScreen);

        // Captures only the window's own content, so a bubble can't show up.
        Main.wm.removeKeybinding('screenshot-window');
        Main.wm.addKeybinding('screenshot-window', settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT | Meta.KeyBindingFlags.PER_WINDOW,
            RESTRICTED_ACTION_MODES,
            clipboardOnly
                ? (_display, window) => this._withoutSaving(() => captureWindow(window))
                : (_display, window) => captureWindow(window));
    }

    async _withoutSaving(capture) {
        // Unset if the extension was disabled while a shortcut waited for a
        // bubble to fade; the capture then runs as in stock GNOME.
        const blocker = this._saveBlocker;
        if (!blocker)
            return capture();

        blocker.hold();
        try {
            return await capture();
        } finally {
            // After a disable, destroy() has already switched saving back on.
            if (blocker === this._saveBlocker)
                blocker.release();
        }
    }
}
