#!/usr/bin/env bash
set -euo pipefail
source_dir=$(cd "$(dirname "$0")" && pwd)
sdk=${ANDROID_HOME:?Set ANDROID_HOME to an Android SDK with platform 34}
tools=${ANDROID_BUILD_TOOLS:-$sdk/build-tools/34.0.0}
platform=$sdk/platforms/android-34/android.jar
aapt=${AAPT:-$tools/aapt}
align=${ZIPALIGN:-$tools/zipalign}
keystore=${MYCOST_KEYSTORE:?Set MYCOST_KEYSTORE to your private release keystore}
passfile=${MYCOST_PASSWORD_FILE:?Set MYCOST_PASSWORD_FILE to a protected password file}
target=${1:?Usage: bash android/build.sh /absolute/path/to/output.apk}
temp=$(mktemp -d)
trap 'rm -r -- "$temp"' EXIT
mkdir -p "$temp/classes" "$(dirname "$target")"
"$aapt" package -f -M "$source_dir/AndroidManifest.xml" -S "$source_dir/res" -I "$platform" -F "$temp/package.apk"
javac --release 8 -encoding UTF-8 -cp "$platform" -d "$temp/classes" "$source_dir/src/love/qirin/mycost/LedgerActivity.java"
jar cf "$temp/program.jar" -C "$temp/classes" .
java -Xmx256m -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --lib "$platform" --min-api 26 --output "$temp" "$temp/program.jar"
(cd "$temp" && zip -q package.apk classes.dex)
"$align" -f 4 "$temp/package.apk" "$temp/aligned.apk"
java -jar "$tools/lib/apksigner.jar" sign --ks "$keystore" --ks-key-alias mycost --ks-pass "file:$passfile" --v4-signing-enabled false --out "$target" "$temp/aligned.apk"
java -jar "$tools/lib/apksigner.jar" verify --verbose --print-certs "$target"
"$aapt" dump badging "$target"
