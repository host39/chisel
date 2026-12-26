#!/usr/bin/env bash
# Run only against a fresh Android emulator dedicated to this job.
set -euo pipefail

sdk="${ANDROID_HOME:?Android SDK required}"
export PATH="$sdk/platform-tools:$sdk/emulator:$sdk/cmdline-tools/latest/bin:$PATH"
export ANDROID_SERIAL=emulator-5554
# Recent command-line tools and the emulator can use different default user directories.
export ANDROID_USER_HOME="$RUNNER_TEMP/chisel-android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-35;google_apis;x86_64'
sdkmanager 'emulator' 'platform-tools' "$image"
avdmanager create avd --name chisel-ci --package "$image" --device pixel_6 <<<no
test -s "$ANDROID_AVD_HOME/chisel-ci.ini"
emulator -list-avds | grep -Fx chisel-ci
emulator -avd chisel-ci -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim \
    -gpu swiftshader_indirect -camera-front none -camera-back none > "$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
fixtures=false
cleanup() {
    if [[ "$?" != 0 && "$fixtures" == false ]]; then
        tail -n 40 "$RUNNER_TEMP/emulator.log"
        timeout 10 adb logcat -d -b crash || true
    fi
    kill "$pid" 2>/dev/null || true
}
trap cleanup EXIT
for attempt in {1..50}; do
    kill -0 "$pid"
    if adb get-state 2>/dev/null | grep -qx device; then break; fi
    sleep 2
done
adb get-state | grep -qx device
timeout 240 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 3; done'
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb install apps/apk/out/chisel-debug.apk
adb shell am start -W -n app.host39.chisel/.MainActivity
# A running activity alone could be a blank WebView. Require visible app content.
for attempt in {1..10}; do
    if adb shell uiautomator dump /sdcard/window.xml >/dev/null &&
        adb exec-out cat /sdcard/window.xml | grep -F 'Connect to a Server' >/dev/null; then
        echo "Chisel opened its bundled server chooser on Android 15 (attempt $attempt)."
        # No diagnostic dumps after disposable account data enters the emulator.
        fixtures=true
        bash apps/apk/test/session/run.sh
        exit 0
    fi
    sleep 2
done
adb shell dumpsys activity top | grep -E 'ACTIVITY app.host39.chisel|android.webkit.WebView' || true
adb logcat -d -s chromium:E AndroidRuntime:E | tail -n 25
echo 'The server chooser did not appear.' >&2
exit 1
