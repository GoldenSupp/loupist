#!/bin/bash
set -euo pipefail

# The owner's ICNS and ICO are the master Loupist artwork.
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -r "$work"' EXIT
iconutil -c iconset build/icon.icns -o "$work/icon.iconset"
cp "$work/icon.iconset/icon_512x512@2x.png" build/icon.png
cp "$work/icon.iconset/icon_256x256.png" icon.png
cp icon.png icon-dev.png
cp icon.png icon-dev-mac.png

logos=build/msix
mkdir -p "$logos"
for size in 44 150; do
  magick build/icon.png -resize "${size}x${size}" "$logos/Square${size}x${size}Logo.png"
done
magick build/icon.png -resize 50x50 "$logos/StoreLogo.png"
magick build/icon.png -resize 150x150 -gravity center -background none -extent 310x150 "$logos/Wide310x150Logo.png"
