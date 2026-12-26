# Chisel for Android

## Install the Debug Build

1. Open a successful [Android workflow run](https://github.com/host39/chisel/actions/workflows/android.yml). Download the `chisel-android-debug` artifact and extract `chisel-debug.apk`.
2. Use Android 10 or later with an up-to-date Android System WebView. Open the APK from your file manager, or install it on a connected test device with `adb install chisel-debug.apk`.
3. Android requires a certificate even for a test install. Each build uses a fresh, disposable debug key. To replace a previous test build, sign out, check your saved changes in the browser and uninstall the old APK first. Uninstalling removes local app data. Saved homes remain on the server.

The workflow keeps artifacts for 14 days. It does not publish a release or deploy a server.

## Connect to Your Server

1. Configure the [API](./env.md#authentication) behind HTTPS with a certificate trusted by Android. Add `https://appassets.androidplatform.net` to `CORS_ALLOWED_ORIGINS` alongside your web origin and restart the API. For example, set `CORS_ALLOWED_ORIGINS=https://studio.example.com,https://appassets.androidplatform.net`. The Android origin identifies the bundled page. Access to projects still requires the user's session.
2. Open Chisel and enter the **API** origin, such as `https://api.example.com` or `https://home.example.com:8443`. Use a reachable hostname or IPv4 address. It has to be the `AUTH_PUBLIC_URL` of the server, or sign-in fails. Leave out paths, credentials, query parameters and fragments. The phone's `localhost` points to the phone.
3. Check the displayed server address and sign in with the same account as on the web. Open the same home and select a saved option. To switch servers, sign out and use Android Back, then **Leave**. Android Back first returns through the pages you opened, so go back to **Your Homes** before leaving. A reload in the same WebView checks your sign-in and reopens the vault when possible. Leaving destroys that WebView but cannot revoke a session on the server.

If the connection fails, check the API address, TLS certificate and exact CORS origin. Confirm that the device can reach the server on its current network. Retry or use Back to change the address. Reopening the app after the process ends starts at server selection.

The app opens [encrypted homes](./env.md#end-to-end-encryption) with the sign-in password, passphrase or recovery key. Security keys work in the browser only.

## Check the Phone Workflow

- Save an option in the browser. Open it on the phone and check the same rooms, dimensions and changes. Rotate the phone and inspect the scene by touch.
- Open a room photo and use Android Back. It returns to the home.
- Use **Take Photo** on a plan or reference, cancel and retry, then confirm the picture in the camera app. Chisel receives the photo through a temporary private file. The camera app controls any copies it makes. **Choose File** uses the Android document picker. Chisel requests neither camera nor storage permission.
- Reopen the home in the browser to check the saved upload. Sign out on Android and check that access requires signing in again.

## Build Locally

Use Linux with Node.js from `.nvmrc`, the repository's pnpm version, JDK 21, Rust stable, `zip` and the Android SDK command-line tools. Set `ANDROID_HOME` to the SDK root. Run these commands from the repository root.

```bash
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platforms;android-35" "build-tools;35.0.0"
pnpm install --frozen-lockfile
make tools
bash apps/apk/build.sh
```

The [build script](../apps/apk/build.sh) builds the web client, checks origin handling, compiles the Java host and verifies the APK certificate and alignment. The result is `apps/apk/out/chisel-debug.apk`. See [ADR-011](./adr/011-android-client.md) for the application boundary.

## CI Installation Check

The Android workflow starts a fresh Android 15 emulator, installs the debug APK and checks that the server chooser appears in the accessibility tree. A separate instrumentation build uses the same native classes and bundled app. It trusts a temporary certificate authority for a local HTTPS API. The test signs in with two disposable accounts, reloads a home and checks that sign-out survives a reload. The downloadable APK includes neither the test trust configuration nor the instrumentation.

You can also run the Android workflow manually. Test the camera, document picker and a shared home on a device with a trusted server before rollout.
