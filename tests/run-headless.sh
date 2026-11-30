#!/bin/bash
# Runs the extension in a throwaway headless GNOME Shell and prints test results.
# Nothing touches your real session: HOME, XDG dirs, dconf and the session bus
# are all private to the test.
#
#   tests/run-headless.sh                 # default GNOME theme
#   THEME=ZorinGrey-Dark tests/run-headless.sh   # with a shell theme (user-theme)
#   TEST_HOME=/some/dir tests/run-headless.sh    # keep results/screenshots there
#   SHELL_TIMEOUT=300 tests/run-headless.sh      # seconds before the shell is stopped
set -euo pipefail

REPO=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
UUID=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["uuid"])' "$REPO/metadata.json")
DRIVER=copy-first-screenshots-test-driver@local

T=${TEST_HOME:-$(mktemp -d)}
rm -rf "$T/home"; mkdir -p "$T/home/.config" "$T/home/Pictures"
H=$T/home
echo 'XDG_PICTURES_DIR="$HOME/Pictures"' > "$H/.config/user-dirs.dirs"
EXT=$H/.local/share/gnome-shell/extensions
mkdir -p "$EXT/$DRIVER"
# Install from the same zip that gets uploaded, the way users install it.
gnome-extensions pack --force --extra-source=LICENSE --out-dir="$T" "$REPO"
HOME="$H" XDG_DATA_HOME="$H/.local/share" gnome-extensions install --force "$T/$UUID.shell-extension.zip"
cp "$REPO"/tests/driver/* "$EXT/$DRIVER/"

# The Wayland socket path must stay under 108 bytes, so keep the runtime dir short.
BASE=/run/user/$(id -u)
[ -w "$BASE" ] || BASE=/tmp
RUNTIME=$(mktemp -d "$BASE/cs.XXXX")
# Portal services keep FUSE mounts in it for a moment after the session ends.
cleanup() { for _ in 1 2 3 4 5; do rm -rf "$RUNTIME" 2>/dev/null && return; sleep 1; done; echo "could not remove $RUNTIME" >&2; }
trap cleanup EXIT

ENABLED="'$UUID', '$DRIVER'"
[ -n "${THEME:-}" ] && ENABLED="'user-theme@gnome-shell-extensions.gcampax.github.com', $ENABLED"

env -i PATH="$PATH" HOME="$H" XDG_CONFIG_HOME="$H/.config" XDG_DATA_HOME="$H/.local/share" \
    XDG_CACHE_HOME="$H/.cache" XDG_STATE_HOME="$H/.local/state" XDG_RUNTIME_DIR="$RUNTIME" \
    THEME="${THEME:-}" ENABLED="$ENABLED" SHELL_TIMEOUT="${SHELL_TIMEOUT:-180}" \
    SHOT_KEYS="['<Super>s']" WINDOW_KEYS="['<Control><Super>s']" \
    dbus-run-session -- bash -c '
        gsettings set org.gnome.shell disable-user-extensions false
        gsettings set org.gnome.shell enabled-extensions "[$ENABLED]"
        gsettings set org.gnome.shell welcome-dialog-last-shown-version "999"
        # The driver presses these; GNOME defaults are Shift+Print and Alt+Print.
        gsettings set org.gnome.shell.keybindings screenshot "$SHOT_KEYS"
        gsettings set org.gnome.shell.keybindings screenshot-window "$WINDOW_KEYS"
        # Super+S toggles Quick Settings by default; free it like Zorin does.
        gsettings set org.gnome.shell.keybindings toggle-quick-settings "[]"
        if [ -n "$THEME" ]; then
            gsettings set org.gnome.shell.extensions.user-theme name "$THEME"
            gsettings set org.gnome.desktop.interface color-scheme prefer-dark
        fi
        # Lets D-Bus-activated apps (the preferences window) find the test display.
        dbus-update-activation-environment WAYLAND_DISPLAY=wl-cs-test GDK_BACKEND=wayland
        timeout "$SHELL_TIMEOUT" gnome-shell --headless --wayland --no-x11 \
            --virtual-monitor 1280x800 --wayland-display=wl-cs-test
    ' > "$T/shell.log" 2>&1 || true

cat "$H/result.log" 2>/dev/null || { echo "no results; see $T/shell.log"; exit 1; }
echo "(log: $T/shell.log, screenshots: $H/*.png)"
! grep -q '^FAIL' "$H/result.log"
