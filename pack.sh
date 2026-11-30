#!/bin/bash
# Builds the extension zip: the file that is installed, released and uploaded
# to extensions.gnome.org.
#
#   ./pack.sh            # into this folder
#   ./pack.sh some/dir   # into some/dir
set -euo pipefail
out=$(realpath -m -- "${1:-.}")
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
# gnome-extensions pack crashes if the folder doesn't exist.
mkdir -p -- "$out"
gnome-extensions pack --force --out-dir="$out" \
    --extra-source=LICENSE \
    --extra-source=feedback.js \
    --extra-source=saveBlocker.js \
    --extra-source=saveButton.js \
    .
