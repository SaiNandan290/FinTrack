#!/bin/sh
# One-time (and repeatable) Android setup. Needs Node 20+, JDK 17+, and Android Studio / Android SDK.
set -e
cd "$(dirname "$0")/.."
npm run build
[ -d android ] || npx cap add android
PKG=android/app/src/main/java/app/fintrack/mobile
mkdir -p "$PKG"
cp android-plugin/*.java "$PKG/"
python3 scripts/patch_manifest.py
npx cap sync android
echo "Done. Open with: npx cap open android   (or build: cd android && ./gradlew assembleDebug)"
