#!/bin/bash
# Builds the extension zip from src/: the file that is installed, released and
# uploaded to extensions.gnome.org. Everything in src/ goes in, plus LICENSE.
#
#   ./pack.sh            # into this folder
#   ./pack.sh some/dir   # into some/dir
set -euo pipefail
out=$(realpath -m -- "${1:-.}")
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
repo=$PWD

# gnome-extensions pack adds extension.js, prefs.js, metadata.json and schemas/
# by itself; every other module has to be listed.
extra=(--extra-source="$repo/LICENSE")
for file in src/*.js; do
    case $(basename -- "$file") in
        extension.js|prefs.js) ;;
        *) extra+=(--extra-source="$(basename -- "$file")") ;;
    esac
done

# gnome-extensions pack crashes if the folder doesn't exist.
mkdir -p -- "$out"
gnome-extensions pack --force --out-dir="$out" "${extra[@]}" src
