#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
export MACOSX_DEPLOYMENT_TARGET=14.0
./scripts/cargo-local.sh build --release --locked
APP="$ROOT/dist/WebDesk.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp target/release/webdesk "$APP/Contents/MacOS/.WebDesk.next"
mv -f "$APP/Contents/MacOS/.WebDesk.next" "$APP/Contents/MacOS/WebDesk"
cp assets/Info.plist "$APP/Contents/Info.plist"
cp assets/webdesk-local.js "$APP/Contents/Resources/"
codesign --force --deep --sign "${WEBDESK_SIGN_IDENTITY:--}" --options runtime "$APP"
echo "$APP"
