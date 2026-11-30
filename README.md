# Copy-First Screenshots

A GNOME Shell extension that makes screenshots clipboard-only: no file in
`~/Pictures/Screenshots` unless you ask for one, and your choice of feedback
afterwards.

- **Screenshot UI** (Print Screen, or your own shortcut): the shot goes to the
  clipboard. To also save it, switch on the save button next to "Show
  Pointer", or press **D**. The button switches itself off every time the UI
  opens, so saving never carries over to the next shot.
- **Quick shortcuts** (whole screen, active window): clipboard-only too.
- **Feedback of your choice**: GNOME's "Screenshot captured" notification (the
  default), a small bubble like the volume one that disappears after 1.5
  seconds, or nothing. The bubble is cleared before the next capture, so it
  never ends up in a screenshot. Other notifications are untouched.
- **Apps keep working**: when an app asks for a screenshot (for example
  through the screenshot portal), GNOME's normal behavior is kept, because
  GNOME hands the picture to the app as a saved file.

Disabling the extension restores GNOME's behavior completely.

Supports GNOME Shell 46.

## Install

```bash
git clone https://github.com/kvapca/copy-first-screenshots.git
cd copy-first-screenshots
uuid=copy-first-screenshots@kvapca.github.io
mkdir -p ~/.local/share/gnome-shell/extensions/$uuid
cp -r metadata.json extension.js prefs.js schemas ~/.local/share/gnome-shell/extensions/$uuid/
glib-compile-schemas ~/.local/share/gnome-shell/extensions/$uuid/schemas
gnome-extensions enable $uuid
```

On Wayland, log out and back in once so GNOME Shell picks up the new
extension. If `gnome-extensions enable` says the extension doesn't exist yet,
run it again after logging back in.

To remove it:

```bash
gnome-extensions uninstall copy-first-screenshots@kvapca.github.io
```

## Preferences

Open them from the Extensions app, or with:

```bash
gnome-extensions prefs copy-first-screenshots@kvapca.github.io
```

**Feedback** — what to show after a screenshot:

| Option | |
|---|---|
| GNOME Notification (default) | GNOME's own "Screenshot captured" notification. It stays up until you move the mouse or type. |
| Small Bubble | "Copied to clipboard" (or "Saved and copied") in GNOME's volume-style bubble. It goes away after 1.5 seconds and isn't kept in the notification list. |
| None | Nothing. |

From the command line (`notification`, `bubble` or `none`):

```bash
dir=~/.local/share/gnome-shell/extensions/copy-first-screenshots@kvapca.github.io/schemas
GSETTINGS_SCHEMA_DIR=$dir gsettings set org.gnome.shell.extensions.copy-first-screenshots feedback bubble
```

## How it works

- **Not saving.** GNOME Shell skips writing the file while the setting
  `org.gnome.desktop.lockdown disable-save-to-disk` is on, and reads it on
  every capture. The extension switches it on only for the duration of one
  clipboard-only capture and then switches it back off. Its own
  `saving-blocked` key records that the switch is the extension's: if an
  administrator set the lockdown, it is left alone, and if GNOME Shell stops in
  the middle of a capture, saving is switched back on the next time the
  extension starts.
- **Save button.** It wraps the screenshot UI's private `open()` and
  `_saveScreenshot()` methods. It also adds one button to the UI's existing
  pointer row.
- **Quick shortcuts.** The `screenshot` and `screenshot-window` shortcuts are
  re-registered with GNOME Shell 46's own handlers, wrapped as above. On
  disable, plain copies of those handlers are registered again.
- **Feedback.** GNOME creates a notification source with the
  `screenshot-recorded-symbolic` icon for every screenshot. With the bubble or
  no feedback, the extension marks that notification as already seen, before a
  banner is requested, and then removes it. The bubble is GNOME's own OSD
  (`Main.osdWindowManager`). Before the screenshot UI or the whole-screen
  shortcut captures the screen, any visible bubble is hidden and its 100 ms
  fade-out is waited for.

These use GNOME Shell internals, so every new GNOME version has to be checked
before it is added to `shell-version`.

## Tests

`tests/run-headless.sh` starts a throwaway headless GNOME Shell with a private
home folder, settings and session bus, loads the extension and a test driver,
and prints PASS/FAIL lines. It covers:

- the screenshot UI in default, save and app-request modes
- the D key and the button resetting on reopen
- both quick shortcuts
- all three feedback options, switched live, and bubbles staying out of the
  next capture
- the preferences window
- disabling and re-enabling, also in the middle of a capture
- recovery after a crash in the middle of a capture

It installs the extension from the same zip that is uploaded to
extensions.gnome.org.

```bash
tests/run-headless.sh
THEME=ZorinGrey-Dark tests/run-headless.sh   # also load a shell theme
```

The test needs `gnome-shell`, `dbus-run-session`, `unzip` and `zenity` (used
to open a test window).

## Packaging

```bash
gnome-extensions pack --force --extra-source=LICENSE .
```

This makes `copy-first-screenshots@kvapca.github.io.shell-extension.zip`, the
file uploaded to extensions.gnome.org.

## License

GPL-2.0-or-later. The quick-shortcut handlers are adapted from GNOME Shell.
