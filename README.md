# Clipboard Screenshots

A GNOME Shell extension that makes screenshots clipboard-only: no file in
`~/Pictures/Screenshots` and no "Screenshot captured" popup, unless you ask
for a file.

- **Screenshot UI** (Print Screen, or your own shortcut): the shot goes to the
  clipboard. To also save it, switch on the save button next to "Show
  Pointer", or press **D**. The button switches itself off every time the UI
  opens, so saving never carries over to the next shot.
- **Quick shortcuts** (whole screen, active window): clipboard-only too.
- **No popup**: GNOME's "Screenshot captured" notification is never shown.
  Other notifications are untouched.
- **Apps keep working**: when an app asks for a screenshot (for example
  through the screenshot portal), GNOME's normal behavior is kept, because
  GNOME hands the picture to the app as a saved file.

Disabling the extension restores GNOME's behavior completely.

Supports GNOME Shell 46.

## Install

```bash
git clone https://github.com/kvapca/clipboard-screenshots.git
cd clipboard-screenshots
uuid=clipboard-screenshots@kvapca.github.io
mkdir -p ~/.local/share/gnome-shell/extensions/$uuid
cp metadata.json extension.js ~/.local/share/gnome-shell/extensions/$uuid/
gnome-extensions enable $uuid
```

On Wayland, log out and back in once so GNOME Shell picks up the new
extension. If `gnome-extensions enable` says the extension doesn't exist yet,
run it again after logging back in.

## How it works

- **Not saving.** GNOME Shell skips writing the file while the setting
  `org.gnome.desktop.lockdown disable-save-to-disk` is on, and reads it on
  every capture. The extension switches it on only for the duration of one
  clipboard-only capture and then restores it, so nothing else on the system
  sees it changed.
- **Save button.** It wraps the screenshot UI's private `open()` and
  `_saveScreenshot()` methods. It also adds one button to the UI's existing
  pointer row.
- **Quick shortcuts.** The `screenshot` and `screenshot-window` shortcuts are
  re-registered with GNOME Shell 46's own handlers, wrapped as above. On
  disable, plain copies of those handlers are registered again.
- **Popup.** GNOME creates a notification source with the
  `screenshot-recorded-symbolic` icon for every screenshot. The extension marks
  that notification as already seen, before a banner is requested, and then
  removes it.

These use GNOME Shell internals, so every new GNOME version has to be checked
before it is added to `shell-version`.

## Tests

`tests/run-headless.sh` starts a throwaway headless GNOME Shell with a private
home folder, settings and session bus, loads the extension and a test driver,
and prints PASS/FAIL lines. It covers:

- the screenshot UI in default, save and app-request modes
- the D key and the button resetting on reopen
- both quick shortcuts
- popup hiding
- disabling and re-enabling

```bash
tests/run-headless.sh
THEME=ZorinGrey-Dark tests/run-headless.sh   # also load a shell theme
```

The test needs `gnome-shell`, `dbus-run-session` and `zenity` (used to open
a test window).

## License

GPL-2.0-or-later. The quick-shortcut handlers are adapted from GNOME Shell.
