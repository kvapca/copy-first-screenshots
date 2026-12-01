# Copy-First Screenshots

[![CI](https://github.com/kvapca/copy-first-screenshots/actions/workflows/ci.yml/badge.svg)](https://github.com/kvapca/copy-first-screenshots/actions/workflows/ci.yml)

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

Supports GNOME Shell 46 to 51.

## Install

Download the zip from the
[latest release](https://github.com/kvapca/copy-first-screenshots/releases/latest),
then:

```bash
gnome-extensions install --force copy-first-screenshots@kvapca.github.io.shell-extension.zip
gnome-extensions enable copy-first-screenshots@kvapca.github.io
```

Or build it from source:

```bash
git clone https://github.com/kvapca/copy-first-screenshots.git
cd copy-first-screenshots
./pack.sh
gnome-extensions install --force copy-first-screenshots@kvapca.github.io.shell-extension.zip
gnome-extensions enable copy-first-screenshots@kvapca.github.io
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

The extension itself is in `src/`, which is exactly what goes into the zip.
Everything else in the repository is tooling.

- **Not saving** (`src/saveBlocker.js`). GNOME Shell skips writing the file
  while the setting `org.gnome.desktop.lockdown disable-save-to-disk` is on,
  and reads it on every capture. The extension switches it on only for the
  duration of one clipboard-only capture and then switches it back off. Its
  own `saving-blocked` key records that the switch is the extension's: if an
  administrator set the lockdown, it is left alone, and if GNOME Shell stops
  in the middle of a capture, saving is switched back on the next time the
  extension starts.
- **Save button** (`src/saveButton.js`, `src/extension.js`). The extension
  wraps the screenshot UI's private `open()` and `_saveScreenshot()` methods,
  and adds one button to the UI's existing pointer row.
- **Quick shortcuts** (`src/extension.js`). The `screenshot` and
  `screenshot-window` shortcuts are re-registered with GNOME Shell's own
  handlers (unchanged from 46 to 51), wrapped as above. On disable, plain copies of those handlers are
  registered again.
- **Feedback** (`src/feedback.js`). GNOME 46 to 48 create a notification
  source with the `screenshot-recorded-symbolic` icon for every screenshot;
  GNOME 49 and later post to one "Screen Capture" source
  (`screenshooter-symbolic`) that screen recordings share. With the bubble or
  no feedback, the extension marks the screenshot notification (the one that
  carries the image) as already seen, before a banner is requested, and then
  removes it. Recording notifications are left alone. The bubble is GNOME's
  own OSD (`Main.osdWindowManager`; `showOne()` from GNOME 49). Before the screenshot UI or the
  whole-screen shortcut captures the screen, any visible bubble is hidden and
  its 100 ms fade-out is waited for.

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
- screen-recording notifications staying visible

It installs the extension from the same zip that is uploaded to
extensions.gnome.org. GitHub Actions runs it on every push, on every
supported GNOME version:

| GNOME Shell | Runs on |
|---|---|
| 46 | Ubuntu 24.04 |
| 47, 48, 49, 50, 51 | Fedora 41, 42, 43, 44, 45 containers |

It also checks the zip with [Shexli](https://pypi.org/project/shexli/), the
analyzer extensions.gnome.org recommends before uploading.

```bash
tests/run-headless.sh
THEME=ZorinGrey-Dark tests/run-headless.sh   # also load a shell theme
```

The test needs `gnome-shell`, `gnome-shell-extension-prefs`,
`dbus-run-session` and `zenity` (used to open a test window).

## Linting

```bash
npm ci
npm run lint
```

CI runs ESLint on every push too.

## Releases

Bump `version-name` in `src/metadata.json`, then push a matching tag:

```bash
git tag v1.3 && git push origin v1.3
```

CI lints, runs the tests and attaches the tested zip,
`copy-first-screenshots@kvapca.github.io.shell-extension.zip`, to a GitHub
release. That zip is also the file to upload to extensions.gnome.org. A tag
that doesn't match `version-name` fails without a release. To build the zip
locally, run `./pack.sh`.

## License

GPL-2.0-or-later. The quick-shortcut handlers are adapted from GNOME Shell.
