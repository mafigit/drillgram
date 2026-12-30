#!/usr/bin/env bash
# `build-app.sh <version> <build> <folder>`: the app for iPad and iPhone as Drillgram.ipa, built for a
# device and not signed, and app.json, what the app itself says of its version. After
# apps/apple/bin/build-core and bin/icons, which `apps/apple/bin/check build` runs. On a Mac.
# What installs it signs it (docs/agents/apple.md). Only GitHub's builds are published: a build holds
# paths of the machine it was made on.
set -euo pipefail
version=$1
build=$2
mkdir -p "$3"
out=$(cd "$3" && pwd)
cd "$(dirname "$0")/../../apps/apple"

# Beside the simulator's build, not in it: `bin/check` packs that one whole.
xcodebuild build -quiet -jobs 4 -project Drillgram.xcodeproj -scheme Drillgram -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath build/Device \
  CODE_SIGNING_ALLOWED=NO DEPLOYMENT_POSTPROCESSING=YES MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build"

room=$(mktemp -d)
trap 'rm -rf "$room"' EXIT
mkdir "$room/Payload"
cp -R build/Device/Build/Products/Release-iphoneos/Drillgram.app "$room/Payload/"
info="$room/Payload/Drillgram.app/Info.plist"
fact() { plutil -extract "$1" raw -o - "$info"; }
# Built as told, for a device: an installer would find out otherwise only on the phone.
[ "$(fact CFBundleShortVersionString)" = "$version" ]
[ "$(fact CFBundleVersion)" = "$build" ]
[ "$(fact DTPlatformName)" = iphoneos ]
rm -f "$out/Drillgram.ipa"
(cd "$room" && zip -qry "$out/Drillgram.ipa" Payload)
printf '{ "bundleIdentifier": "%s", "version": "%s", "buildVersion": "%s", "minOSVersion": "%s" }\n' \
  "$(fact CFBundleIdentifier)" "$version" "$build" "$(fact MinimumOSVersion)" > "$out/app.json"
echo "built $out/Drillgram.ipa: $(($(stat -f %z "$out/Drillgram.ipa") / 1048576)) MB"
