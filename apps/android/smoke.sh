#!/usr/bin/env bash
# Run only against a fresh Android emulator dedicated to this job.
set -euo pipefail

sdk="${ANDROID_HOME:?Android SDK required}"
export PATH="$sdk/platform-tools:$sdk/emulator:$sdk/cmdline-tools/latest/bin:$PATH"
export ANDROID_SERIAL=emulator-5554
image='system-images;android-35;google_apis;x86_64'
sdkmanager 'emulator' 'platform-tools' "$image"
avdmanager create avd --name chisel-ci --package "$image" --device pixel_6 <<<no
emulator -avd chisel-ci -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim \
    -gpu swiftshader_indirect -camera-front none -camera-back none > "$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
cleanup() {
    if [[ "$?" != 0 ]]; then
        tail -n 40 "$RUNNER_TEMP/emulator.log"
        timeout 10 adb logcat -d -b crash || true
    fi
    kill "$pid" 2>/dev/null || true
}
trap cleanup EXIT
timeout 100 adb wait-for-device
timeout 240 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 3; done'
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb install apps/android/out/chisel-debug.apk
adb shell am start -W -n app.host39.chisel/.MainActivity
# A running activity alone could be a blank WebView. Require visible app content.
for attempt in {1..10}; do
    if adb shell uiautomator dump /sdcard/window.xml >/dev/null &&
        adb exec-out cat /sdcard/window.xml | grep -F 'Connect to a Server' >/dev/null; then
        echo "Chisel opened its bundled server chooser on Android 15 (attempt $attempt)."
        exit 0
    fi
    sleep 2
done
echo 'The server chooser did not appear.' >&2
exit 1
