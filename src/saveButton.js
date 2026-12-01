// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// SPDX-License-Identifier: GPL-2.0-or-later

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Screenshot from 'resource:///org/gnome/shell/ui/screenshot.js';

// ScreenshotUI.open() mode for screenshots requested by apps (private enum in
// screenshot.js: SCREENSHOT = 0, SCREENCAST = 1, SCREENSHOT_ONLY = 2).
export const UI_MODE_APP_REQUEST = 2;

// The "Also Save to Pictures" toggle in the screenshot UI, in the row of the
// "Show Pointer" button and styled like it. D toggles it, next to GNOME's own
// one-letter keys (S selection, C screen, W window, P pointer, V recording).
export class SaveButton {
    constructor(ui) {
        this._ui = ui;

        this._button = new St.Button({
            style_class: 'screenshot-ui-show-pointer-button',
            icon_name: 'document-save-symbolic',
            toggle_mode: true,
        });
        this._row = ui._showPointerButtonContainer;
        this._rowStyle = this._row.style;
        this._row.style = 'spacing: 12px;';
        this._row.insert_child_at_index(this._button, 0);

        this._tooltip = new Screenshot.Tooltip(this._button, {
            text: 'Also Save to Pictures (D)',
            style_class: 'screenshot-ui-tooltip',
            visible: false,
        });
        ui.add_child(this._tooltip);

        ui._shotButton.connectObject('notify::checked', () => this.sync(), this);
        ui.connectObject('key-press-event', this._onKeyPress.bind(this), this);
        this.sync();
    }

    destroy() {
        this._ui._shotButton.disconnectObject(this);
        this._ui.disconnectObject(this);
        this._tooltip.destroy();
        this._tooltip = null;
        this._button.destroy();
        this._button = null;
        this._row.style = this._rowStyle;
        this._row = null;
        this._ui = null;
    }

    get checked() {
        return this._button.checked;
    }

    // Saving never carries over to the next shot.
    reset() {
        this._button.checked = false;
    }

    // Hidden for screen recordings (always saved) and for app requests
    // (always saved, so the app gets its picture).
    sync() {
        this._button.visible = this._ui._shotButton.checked &&
            this._ui._currentMode !== UI_MODE_APP_REQUEST;
    }

    _onKeyPress(_actor, event) {
        const symbol = event.get_key_symbol();
        if ((symbol === Clutter.KEY_d || symbol === Clutter.KEY_D) && this._button.visible) {
            this._button.checked = !this._button.checked;
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
}
