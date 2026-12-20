# ADR-011: Android Client

## Status

Accepted

## Context

A person opening Chisel on a phone needs the same saved home, options and renders as in the browser. The shared web client already handles sign-in, project access and design review. Android needs a way to choose the API server, take photos and select files.

## Decision

Package the production web bundle inside a small Java activity with Android System WebView. Build the [debug APK](../android.md) with the Android SDK. The app uses the existing Chisel APIs and RSAuth client. A native WebView host meets the current requirements using the platform SDK. The proposed Tauri shell would add a Rust mobile toolchain and a plugin boundary for the same three tasks.

- Serve bundled HTML and assets from `https://appassets.androidplatform.net` inside the app. Before connection, the page has no network access. Accept one HTTPS API origin per session and limit requests to it. Block remote navigation, file access, mixed content and third-party scripts. Expose no JavaScript bridge.
- Keep the address and bearer token in memory. A new WebView starts each connection. The app uses the shared web sign-out action to revoke a session.
- Use Android's camera intent with a temporary URI grant and the system document picker. Only Internet access appears in the permission list.

## Consequences

The APK and browser use one rendering and editing implementation. Web changes require rebuilding the APK. The server must allow the bundled origin in CORS. Android System WebView and device GPU support determine available 3D features. Immersive viewing remains a separate [research decision](./010-walkthrough-and-immersive-navigation.md).
