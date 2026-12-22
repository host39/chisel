package app.host39.chisel;

import android.content.res.AssetManager;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;

/** Serve the packaged SPA under a secure origin, never a remote HTML page. */
final class BundledClient extends WebViewClient {
    private final AssetManager assets;
    private final String page;
    private final String server;
    private final Consumer<String> connect;

    BundledClient(AssetManager assets, String page, Consumer<String> connect) {
        this.assets = assets;
        this.page = page;
        this.server = Origin.server(page);
        this.connect = connect;
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        String url = request.getUrl().toString();
        if (server == null && request.isForMainFrame() && Origin.server(url) != null) {
            view.post(() -> connect.accept(url));
        }
        // The activity loads a fresh, server-scoped WebView for an accepted address.
        return true;
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        String url = request.getUrl().toString();
        if (!request.isForMainFrame() && server != null && url.startsWith(server + "/")) {
            return null; // Network and TLS stay with WebView. CSP also limits redirects.
        }
        if (!"GET".equals(request.getMethod())) return blocked();
        String path = request.isForMainFrame()
                ? (page.equals(url) ? "index.html" : null)
                : Origin.asset(url);
        if (path == null) return blocked();

        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", Origin.policy(server));
        headers.put("Referrer-Policy", "no-referrer");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        try {
            return new WebResourceResponse(type(path), null, 200, "OK", headers, assets.open(path));
        } catch (IOException missing) {
            return blocked();
        }
    }

    private static String type(String path) {
        String extension = path.substring(path.lastIndexOf('.') + 1);
        switch (extension) {
            case "mjs":
            case "js": return "text/javascript";
            case "wasm": return "application/wasm";
            case "svg": return "image/svg+xml";
            default: return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
        }
    }

    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", null, null);
    }
}
