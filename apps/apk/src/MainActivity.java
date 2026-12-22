package app.host39.chisel;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

public final class MainActivity extends Activity {
    private FrameLayout content;
    private Picker picker;
    private WebView client;
    private boolean connected;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        content = new FrameLayout(this);
        setContentView(content);
        if (Build.VERSION.SDK_INT >= 35) {
            // Android 15 enforces edge-to-edge for apps targeting API 35.
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets padding = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        CookieManager.getInstance().setAcceptCookie(false);
        WebView.setWebContentsDebuggingEnabled(false);
        picker = new Picker(this);
        open(Origin.APP + "/");
    }

    private void open(String page) {
        close();
        connected = Origin.server(page) != null;
        client = new WebView(this);
        client.setSaveEnabled(false);
        client.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings = client.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptEnabled(true);
        // Remembers which accounts are encrypted, so that a server cannot deny it later.
        settings.setDomStorageEnabled(true);
        client.setWebViewClient(new BundledClient(getAssets(), page, this::open));
        if (connected) client.setWebChromeClient(picker);
        content.addView(client);
        client.loadUrl(page);
    }

    @Override protected void onActivityResult(int request, int status, Intent data) {
        super.onActivityResult(request, status, data);
        picker.result(request, status, data);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (!connected) {
            finish();
            return;
        }
        if (client.canGoBack()) {
            client.goBack();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Leave this server?")
                .setMessage("Unsaved changes will be lost. To revoke your session, stay and sign out first.")
                .setNegativeButton("Stay", null)
                .setPositiveButton("Leave", (dialog, button) -> open(Origin.APP + "/"))
                .show();
    }

    private void close() {
        if (client == null) return;
        picker.clear();
        content.removeView(client);
        client.clearCache(true);
        client.destroy();
        client = null;
    }

    @Override protected void onDestroy() {
        close();
        super.onDestroy();
    }
}
