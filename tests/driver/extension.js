// Test driver: runs inside a headless GNOME Shell next to the extension,
// exercises every screenshot path and writes PASS/FAIL lines to ~/result.log.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const UUID = 'copy-first-screenshots@kvapca.github.io';
const SCHEMA = 'org.gnome.shell.extensions.copy-first-screenshots';
const HOME = GLib.get_home_dir();
const lines = [];
// GNOME 51 capitalizes the title.
const SHOT_TITLE = Number(Config.PACKAGE_VERSION.split('.')[0]) >= 51
    ? 'Screenshot Captured' : 'Screenshot captured';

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

function extensionSettings() {
    const dir = Main.extensionManager.lookup(UUID).dir.get_child('schemas').get_path();
    const source = Gio.SettingsSchemaSource.new_from_directory(
        dir, Gio.SettingsSchemaSource.get_default(), false);
    return new Gio.Settings({settings_schema: source.lookup(SCHEMA, false)});
}

async function waitForWindow(match) {
    for (let i = 0; i < 30; i++) {
        const actor = global.get_window_actors().find(a => match(a.meta_window));
        if (actor)
            return actor.meta_window;
        await sleep(500);
    }
    return null;
}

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
    const trayState = () => [
        `state=${tray._notificationState}`, `blocked=${tray._bannerBlocked}`,
        `busy=${tray._busy}`, `queue=${tray._notificationQueue.length}`,
        `fullscreen=${Main.layoutManager.primaryMonitor?.inFullscreen}`,
        `overview=${Main.overview.visible}`,
    ].join(' ');

    // Record every bubble (OSD) label shown, and whether a bubble is visible
    // at the moment GNOME captures the screen.
    const bubbles = [];
    const osd = Main.osdWindowManager;
    const osdShow = osd._showOsdWindow;
    osd._showOsdWindow = function (...args) {
        bubbles.push(args[2]);
        return osdShow.apply(this, args);
    };
    const bubbleVisible = () => osd._osdWindows.some(w => w?.visible && w.opacity > 0);
    const bubbleAtCapture = [];
    const shooterProto = Shell.Screenshot.prototype;
    const stageCapture = shooterProto.screenshot_stage_to_content;
    shooterProto.screenshot_stage_to_content = function (...args) {
        bubbleAtCapture.push(bubbleVisible());
        return stageCapture.apply(this, args);
    };
    const bubbleLog = () => JSON.stringify(bubbles);

    // GNOME 51 removed Clutter.get_default_backend(); 46 has no stage.context.
    const backend = Clutter.get_default_backend?.() ?? global.stage.context.get_backend();
    const keyboard = backend.get_default_seat()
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

    // GNOME keeps a banner on screen until there is user activity if the user
    // was idle when it appeared, and holds later banners back meanwhile. A
    // Shift press counts as activity; wait until no banner is up or queued.
    const settleTray = async () => {
        for (let i = 0; i < 30; i++) {
            if (tray._notificationState === 0 && tray._notificationQueue.length === 0)
                return;
            await press(Clutter.KEY_Shift_L);
            await sleep(500);
        }
        lines.push(`INFO  banners did not settle: ${trayState()}`);
    };
    // Waits for a banner with this title, up to 10 s.
    const waitForPopup = async title => {
        for (let i = 0; i < 20 && !shown.includes(title); i++) {
            await press(Clutter.KEY_Shift_L);
            await sleep(500);
        }
        return shown.includes(title);
    };

    // GNOME opens the overview at startup when no windows exist; test from the desktop.
    Main.overview.hide();

    // A notification from startup (on CI, about services that are missing)
    // stays on screen until there is user activity and holds back every
    // later banner, so clear them first.
    const startup = tray.getSources().flatMap(s => s.notifications.map(n => n.title));
    if (startup.length) {
        lines.push(`INFO  cleared startup notifications: ${JSON.stringify(startup)}`);
        for (const source of tray.getSources())
            source.destroy();
    }
    await sleep(1000);

    const ext = Main.extensionManager.lookup(UUID);
    check('extension is active', ext?.state === 1, `state=${ext?.state} ${ext?.error ?? ''}`);

    const ui = Main.screenshotUI;
    const row = ui._showPointerButtonContainer;
    const button = () => row.get_children().find(c => c.icon_name === 'document-save-symbolic');
    check('save button sits in the pointer row', !!button() && row.get_n_children() === 2);

    // Control: other notifications must still appear.
    Main.notify('Hello', 'unrelated notification');
    check('unrelated notifications still pop up', await waitForPopup('Hello'),
        `${popups()} ${trayState()}`);
    await settleTray();
    shown.length = 0;

    // 0. Feedback setting: GNOME's notification by default.
    const settings = extensionSettings();
    check('setting: feedback defaults to notification',
        settings.get_string('feedback') === 'notification', settings.get_string('feedback'));
    clearClipboard();
    await ui.open();
    await sleep(1500);
    await press(Clutter.KEY_Return);
    await sleep(2000);
    check('feedback=notification: no file', fileCount() === 0, `files=${fileCount()}`);
    check('feedback=notification: image on clipboard', clipboardHasImage());
    check('feedback=notification: GNOME popup shown', await waitForPopup(SHOT_TITLE), popups());
    check('feedback=notification: no bubble', bubbles.length === 0, bubbleLog());
    await settleTray();
    shown.length = 0;

    // The rest runs with the bubble, switched live without a restart.
    settings.set_string('feedback', 'bubble');
    await sleep(300);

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
    check('UI default: "Copied to clipboard" bubble', bubbleLog() === '["Copied to clipboard"]', bubbleLog());
    bubbles.length = 0;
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
    check('UI save: "Saved and copied" bubble', bubbleLog() === '["Saved and copied"]', bubbleLog());
    bubbles.length = 0;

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
    check('app request: "Saved and copied" bubble', bubbleLog() === '["Saved and copied"]', bubbleLog());
    bubbles.length = 0;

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
    check('Super+S: "Copied to clipboard" bubble', bubbleLog() === '["Copied to clipboard"]', bubbleLog());
    bubbles.length = 0;

    // A bubble never ends up in the next capture.
    bubbleAtCapture.length = 0;
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(400);
    check('bubble is visible right after a shot', bubbleVisible());
    await stageScreenshot('bubble.png');
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(1500);
    check('Super+S right after a shot: bubble gone at capture',
        bubbleAtCapture.length === 2 && bubbleAtCapture[1] === false,
        JSON.stringify(bubbleAtCapture));
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(300);
    check('bubble is visible again', bubbleVisible());
    bubbleAtCapture.length = 0;
    await ui.open();
    await sleep(1500);
    check('screenshot UI right after a shot: bubble gone at capture',
        bubbleAtCapture.length === 1 && bubbleAtCapture[0] === false,
        JSON.stringify(bubbleAtCapture));
    await stageScreenshot('ui-after-bubble.png');
    await press(Clutter.KEY_Escape);
    await sleep(2000);
    check('no files from these shots', fileCount() === 2, `files=${fileCount()}`);
    bubbles.length = 0;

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
        check('Ctrl+Super+S: "Copied to clipboard" bubble', bubbleLog() === '["Copied to clipboard"]', bubbleLog());
        bubbles.length = 0;
    } else {
        check('Ctrl+Super+S: test window got focus', false, 'no focus window');
    }
    win.force_exit();
    check('no-save key restored after shortcuts', noSave() === false);

    // A recording notification on a screenshot source (GNOME 49+ shares one
    // source between screenshots and recordings) carries no image and must
    // still pop up.
    const recordingSource = new MessageTray.Source({
        title: 'Screen Capture',
        icon: new Gio.ThemedIcon({name: 'screenshooter-symbolic'}),
    });
    tray.add(recordingSource);
    shown.length = 0;
    bubbles.length = 0;
    recordingSource.addNotification(new MessageTray.Notification({
        source: recordingSource,
        title: 'Screencast recorded',
        body: 'test recording',
    }));
    check('recording notification still pops up', await waitForPopup('Screencast recorded'), popups());
    check('recording notification: no bubble', bubbles.length === 0, bubbleLog());
    await settleTray();
    recordingSource.destroy();
    shown.length = 0;

    // Preferences window opens (errors would show up as JS ERROR in the log).
    const prefsLauncher = new Gio.SubprocessLauncher();
    prefsLauncher.setenv('WAYLAND_DISPLAY', 'wl-cs-test', true);
    prefsLauncher.spawnv(['gnome-extensions', 'prefs', UUID]);
    const prefs = await waitForWindow(w => (w.title ?? '').includes('Copy-First Screenshots'));
    check('preferences window opens', !!prefs, `title=${prefs?.title}`);
    if (prefs) {
        await sleep(1500);
        await stageScreenshot('prefs.png');
        prefs.delete(global.get_current_time());
        await sleep(1000);
    }

    // Feedback "none": no popup, no bubble.
    settings.set_string('feedback', 'none');
    await sleep(300);
    clearClipboard();
    bubbles.length = 0;
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('feedback=none: image on clipboard', clipboardHasImage());
    check('feedback=none: no popup', shown.length === 0, popups());
    check('feedback=none: no bubble', bubbles.length === 0, bubbleLog());
    settings.set_string('feedback', 'bubble');
    await sleep(300);

    // 7. Disabling restores GNOME's behavior; enabling again works (lock/unlock).
    await Main.extensionManager.disableExtension(UUID);
    await sleep(800);
    check('disabled: button removed', !button() && row.get_n_children() === 1);
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('disabled: Super+S saves again (GNOME default)', fileCount() === 3, `files=${fileCount()}`);
    check('disabled: GNOME popup is back', await waitForPopup(SHOT_TITLE), popups());
    check('disabled: no bubble', bubbles.length === 0, bubbleLog());
    await settleTray();
    shown.length = 0;

    await Main.extensionManager.enableExtension(UUID);
    await sleep(800);
    check('re-enabled: button back', !!button());
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('re-enabled: Super+S clipboard-only again', fileCount() === 3, `files=${fileCount()}`);
    check('re-enabled: no popup', shown.length === 0, popups());

    // Disabling while open() waits for a bubble to fade: the UI still opens
    // (as stock GNOME), with no error and saving left switched on.
    osd._showOsdWindow(0, new Gio.ThemedIcon({name: 'edit-copy-symbolic'}), 'test bubble', null, -1);
    await sleep(200);
    check('disabled mid-wait: bubble visible before open', bubbleVisible());
    const opening = Main.screenshotUI.open();
    await sleep(20);
    await Main.extensionManager.disableExtension(UUID);
    let openError = null;
    try {
        await opening;
    } catch (e) {
        openError = e;
    }
    await sleep(500);
    check('disabled mid-wait: UI opened without error',
        !openError && Main.screenshotUI.visible, `${openError}`);
    check('disabled mid-wait: saving switched on', noSave() === false);
    Main.screenshotUI.close(true);
    await sleep(500);

    // A crash in the middle of a capture would leave saving switched off;
    // the next enable switches it back on. A value set by someone else stays.
    lockdown.set_boolean('disable-save-to-disk', true);
    settings.set_boolean('saving-blocked', true);
    await Main.extensionManager.enableExtension(UUID);
    await sleep(800);
    check('crash recovery: saving switched back on', noSave() === false);
    check('crash recovery: marker cleared', settings.get_boolean('saving-blocked') === false);

    await Main.extensionManager.disableExtension(UUID);
    lockdown.set_boolean('disable-save-to-disk', true);
    await Main.extensionManager.enableExtension(UUID);
    await sleep(800);
    check('admin lockdown left alone on enable', noSave() === true);
    const before = fileCount();
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('admin lockdown left alone after a capture', noSave() === true && fileCount() === before,
        `files=${fileCount()}`);
    lockdown.set_boolean('disable-save-to-disk', false);
    shown.length = 0;
    bubbles.length = 0;

    // Switching back to GNOME's notification takes effect immediately.
    settings.set_string('feedback', 'notification');
    await sleep(300);
    bubbles.length = 0;
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    await sleep(2000);
    check('back to notification: GNOME popup shown', await waitForPopup(SHOT_TITLE), popups());
    check('back to notification: no bubble', bubbles.length === 0, bubbleLog());
    check('back to notification: still no file', fileCount() === 3, `files=${fileCount()}`);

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
