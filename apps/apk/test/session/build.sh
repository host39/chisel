#!/usr/bin/env bash
# Build the isolated instrumentation variant in an empty, temporary directory.
set -euo pipefail

work="${1:?Temporary directory required}"
tools="${ANDROID_HOME:?}/build-tools/35.0.0"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
folder=apps/apk/test/session
mkdir -p "$work"/{classes,res/raw}
cp -R apps/apk/res/. "$folder"/res/. "$work/res/"

# Android Network Security Config trusts this CA only in the test package.
openssl req -new -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Chisel emulator fixture' \
    -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout "$work/ca.key" -out "$work/res/raw/fixture_ca.pem" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=10.0.2.2' \
    -keyout "$work/localhost.key" -out "$work/localhost.csr" 2>/dev/null
openssl x509 -req -days 1 -in "$work/localhost.csr" -CA "$work/res/raw/fixture_ca.pem" \
    -CAkey "$work/ca.key" -set_serial 1 -out "$work/localhost.pem" \
    -extfile <(printf '%s\n' 'subjectAltName=IP:10.0.2.2' 'extendedKeyUsage=serverAuth')
rm "$work/ca.key"

# Use exactly the native classes and bundled assets from the normal APK.
unzip -q apps/apk/out/chisel-debug.apk 'assets/*' -d "$work"
javac -source 8 -target 8 -Xlint:all,-options -Werror \
    -bootclasspath "$platform:$tools/core-lambda-stubs.jar" -d "$work/classes" "$folder/SessionTest.java"
"$tools/d8" --min-api 29 --lib "$platform" --output "$work" \
    "$work"/classes/app/host39/chisel/sessiontest/*.class
unzip -p apps/apk/out/chisel-debug.apk classes.dex > "$work/classes2.dex"
"$tools/aapt2" compile --dir "$work/res" -o "$work/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest "$folder/AndroidManifest.xml" -A "$work/assets" \
    -o "$work/base.apk" "$work/resources.zip"
(cd "$work" && zip -q base.apk classes.dex classes2.dex)
"$tools/zipalign" -f 4 "$work/base.apk" "$work/aligned.apk"
keytool -genkeypair -keystore "$work/test.p12" -storepass android -alias test \
    -keyalg RSA -keysize 2048 -validity 1 -dname "CN=Chisel emulator test"
"$tools/apksigner" sign --ks "$work/test.p12" --ks-pass pass:android \
    --out "$work/session.apk" "$work/aligned.apk"
"$tools/apksigner" verify "$work/session.apk"
