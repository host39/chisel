#!/usr/bin/env bash
# Build the bundled web client and an installable, debug-only APK with the Android SDK.
set -euo pipefail

cd "$(dirname "$0")/../.."
sdk="${ANDROID_HOME:?Set ANDROID_HOME to an Android SDK with platform 35 and Build Tools 35.0.0}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
test -f "$platform" && test -x "$tools/d8" || {
    echo 'Install platforms;android-35 and build-tools;35.0.0 in ANDROID_HOME.' >&2
    exit 1
}

make wasm
pnpm --filter @chisel/web build
cd apps/apk
mkdir -p out
work="$(mktemp -d "$PWD/out/build.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{classes,tests,res/drawable-nodpi}
cp -R res/. "$work/res/"
cp ../../docs/brand/icons/android-chrome-192.png "$work/res/drawable-nodpi/chisel.png"

javac -d "$work/tests" src/Origin.java test/OriginTest.java
java -cp "$work/tests" app.host39.chisel.OriginTest
javac -source 8 -target 8 -Xlint:all,-options -Werror \
    -bootclasspath "$platform:$tools/core-lambda-stubs.jar" -d "$work/classes" src/*.java
"$tools/d8" --min-api 29 --lib "$platform" --output "$work" "$work"/classes/app/host39/chisel/*.class
"$tools/aapt2" compile --dir "$work/res" -o "$work/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest AndroidManifest.xml -A ../web/dist \
    -o "$work/base.apk" "$work/resources.zip"
(cd "$work" && zip -q base.apk classes.dex)
"$tools/zipalign" -f 4 "$work/base.apk" "$work/aligned.apk"

# Android requires a certificate even for local debug installs. Discard this key after each build.
keytool -genkeypair -keystore "$work/debug.p12" -storepass android -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 365 -dname "CN=Android Debug,O=Android,C=US"
"$tools/apksigner" sign --ks "$work/debug.p12" --ks-pass pass:android \
    --out "$work/chisel-debug.apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose "$work/chisel-debug.apk"
"$tools/zipalign" -c 4 "$work/chisel-debug.apk"
mv "$work/chisel-debug.apk" out/chisel-debug.apk
