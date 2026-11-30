// Test driver: runs inside a headless GNOME Shell next to the extension,
// exercises every screenshot path and writes PASS/FAIL lines to ~/result.log.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const UUID = 'clipboard-screenshots@kvapca.github.io';
const HOME = GLib.get_home_dir();
const lines = [];

function write() {
    GLib.file_set_contents(`${HOME}/result.log`, `${lines.join('\n')}\n`);
}

function check(name, ok, detail = '') {
    lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
    write();
}

function sleep(ms) {
    return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
}

function fileCount() {
    try {
        const dir = Gio.File.new_for_path(`${HOME}/Pictures/Screenshots`);
        const e = dir.enumerate_children('standard::name', 0, null);
        let n = 0;
        while (e.next_file(null))
            n++;
        return n;
    } catch {
        return 0;
    }
}

const clipboard = St.Clipboard.get_default();
const clipboardHasImage = () =>
    clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD).includes('image/png');
const clearClipboard = () => clipboard.set_text(St.ClipboardType.CLIPBOARD, 'x');

const lockdown = new Gio.Settings({schema_id: 'org.gnome.desktop.lockdown'});
const noSave = () => lockdown.get_boolean('disable-save-to-disk');

async function stageScreenshot(name) {
    const file = Gio.File.new_for_path(`${HOME}/${name}`);
    const stream = file.replace(null, false, 0, null);
    await new Promise((resolve, reject) => {
        new Shell.Screenshot().screenshot(false, stream, (s, res) => {
            try {
                s.screenshot_finish(res);
                resolve();
            } catch (e) {
                reject(e);
            }
        });
    });
    stream.close(null);
}

async function run() {
    await sleep(4000);

    // Record every banner the message tray actually shows.
    const shown = [];
    const tray = Main.messageTray;
    const showOriginal = tray._showNotification;
    tray._showNotification = function (...args) {
        shown.push(this._notificationQueue[0]?.title);
        return showOriginal.apply(this, args);
    };
    const popups = () => JSON.stringify(shown);

    const keyboard = Clutter.get_default_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    // Space the events out so modifier state is applied before the next key.
    const press = async (...keys) => {
        for (const k of keys) {
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
            await sleep(60);
        }
        for (const k of [...keys].reverse()) {
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
            await sleep(60);
        }
        await sleep(500);
    };

    // GNOME opens the overview at startup when no windows exist; test from the desktop.
    Main.overview.hide();
    await sleep(1000);

    const ext = Main.extensionManager.lookup(UUID);
    check('extension is active', ext?.state === 1, `state=${ext?.state} ${ext?.error ?? ''}`);

    const ui = Main.screenshotUI;
    const row = ui._showPointerButtonContainer;
    const button = () => row.get_children().find(c => c.icon_name === 'document-save-symbolic');
    check('save button sits in the pointer row', !!button() && row.get_n_children() === 2);

    // Control: other notifications must still appear.
    Main.notify('Hello', 'unrelated notification');
    await sleep(1500);
    check('unrelated notifications still pop up', shown.includes('Hello'), popups());
    shown.length = 0;

    // 1. Screenshot UI, default: clipboard only.
    clearClipboard();
    await ui.open();
    await sleep(1500);
    check('UI: save button off and visible on open', !button().checked && button().visible);
    await stageScreenshot('ui-off.png');
    await press(Clutter.KEY_Return);
    await sleep(2000);
    check('UI default: no file', fileCount() === 0, `files=${fileCount()}`);
    check('UI default: image on clipboard', clipboardHasImage());
    check('UI default: no popup', shown.length === 0, popups());
    check('UI default: no-save key restored', noSave() === false);

    // 2. D key switches saving on for one shot.
    clearClipboard();
    await ui.open();
    await sleep(1500);
    await press(Clutter.KEY_d);
    check('UI: D turns the save button on', button().checked);
    await stageScreenshot('ui-on.png');
    await press(Clutter.KEY_Return);
    await sleep(2000);
    check('UI save: exactly one file', fileCount() === 1, `files=${fileCount()}`);
    check('UI save: image on clipboard', clipboardHasImage());
    check('UI save: no popup', shown.length === 0, popups());

    // 3. The button switches off again on the next open; Esc cancels cleanly.
    await ui.open();
    await sleep(1500);
    check('UI: save button off again after reopening', !button().checked);
    button().checked = true;
    await press(Clutter.KEY_Escape);
    await sleep(800);
    check('UI: Esc closes', !ui.visible);

    // 4. App request (portal interactive screenshot): GNOME must save, so the app gets a file.
    await ui.open(2);
    await sleep(1500);
    check('app request: save button hidden', !button().visible);
    await press(Clutter.KEY_Return);
    await sleep(2000);
    check('app request: file saved for the app', fileCount() === 2, `files=${fileCount()}`);
    check('app request: no popup', shown.length === 0, popups());

    // 5. Recording mode hides the button.
    await ui.open();
    await sleep(1500);
    ui._castButton.checked = true;
    await sleep(300);
    check('recording mode: save button hidden', !button().visible);
    ui._shotButton.checked = true;
    ui.close(true);
    await sleep(500);

    // 6. Quick shortcuts: Super+S (screen), Ctrl+Super+S (window).
    clearClipboard();
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('Super+S: no file', fileCount() === 2, `files=${fileCount()}`);
    check('Super+S: image on clipboard', clipboardHasImage());
    check('Super+S: no popup', shown.length === 0, popups());

    const launcher = new Gio.SubprocessLauncher();
    launcher.setenv('WAYLAND_DISPLAY', 'wl-cs-test', true);
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    const win = launcher.spawnv(['zenity', '--info', '--text=test window']);
    let actor = null;
    for (let i = 0; i < 20 && !actor; i++) {
        await sleep(500);
        actor = global.get_window_actors().find(a => !a.meta_window.skip_taskbar);
    }
    if (actor)
        Main.activateWindow(actor.meta_window);
    await sleep(1000);
    const focus = global.display.focus_window;
    if (focus) {
        clearClipboard();
        await press(Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_s);
        await sleep(2000);
        check('Ctrl+Super+S: no file', fileCount() === 2, `files=${fileCount()}`);
        check('Ctrl+Super+S: image on clipboard', clipboardHasImage());
        check('Ctrl+Super+S: no popup', shown.length === 0, popups());
    } else {
        check('Ctrl+Super+S: test window got focus', false, 'no focus window');
    }
    win.force_exit();
    check('no-save key restored after shortcuts', noSave() === false);

    // 7. Disabling restores GNOME's behavior; enabling again works (lock/unlock).
    await Main.extensionManager.disableExtension(UUID);
    await sleep(800);
    check('disabled: button removed', !button() && row.get_n_children() === 1);
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('disabled: Super+S saves again (GNOME default)', fileCount() === 3, `files=${fileCount()}`);
    check('disabled: GNOME popup is back', shown.includes('Screenshot captured'), popups());
    shown.length = 0;

    await Main.extensionManager.enableExtension(UUID);
    await sleep(800);
    check('re-enabled: button back', !!button());
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('re-enabled: Super+S clipboard-only again', fileCount() === 3, `files=${fileCount()}`);
    check('re-enabled: no popup', shown.length === 0, popups());

    lines.push('DONE');
    write();
    global.context.terminate();
}

// GNOME re-enables extensions loaded after one that gets disabled, which would
// start a second run when step 7 toggles the extension.
let started = false;

export default class TestDriver extends Extension {
    enable() {
        if (started)
            return;
        started = true;
        run().catch(e => {
            check('test driver crashed', false, `${e}\n${e.stack}`);
            global.context.terminate();
        });
    }

    disable() {}
}
