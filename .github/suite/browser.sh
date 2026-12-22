#!/bin/bash
# Chromium and the fonts, from the cache when the workflow restored one, else installed with Playwright's own
# list of system packages (Ubuntu's mirror takes 20 seconds or 3 minutes for those). Run in the app's folder.
# browser.sh [a fontconfig file beside this one, fonts.conf if not given]
set -euo pipefail
here=$(dirname "$(realpath "$0")")
fonts=~/.local/share/fonts/suite
install() {
  npx --no-install playwright install --with-deps chromium
  mkdir -p "$fonts"
  cp -r /usr/share/fonts/. "$fonts/"
}
[ -d "$fonts" ] && [ -d ~/.cache/ms-playwright ] || install
# What monospace, sans-serif and system-ui mean here.
mkdir -p ~/.config/fontconfig
cp "$here/${1:-fonts.conf}" ~/.config/fontconfig/fonts.conf
fc-cache
fc-match monospace
# The browser tests skip themselves without a browser, so make sure it starts.
node "$here/browser.mjs" || { echo 'It did not start: installing the system packages too.'; install; fc-cache; node "$here/browser.mjs"; }
