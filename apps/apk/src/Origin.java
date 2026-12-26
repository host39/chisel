package app.host39.chisel;

import java.net.URI;

/** Rules shared by WebView navigation, local asset loading and network requests. */
final class Origin {
    static final String APP = "https://appassets.androidplatform.net";

    static String server(String url) {
        try {
            URI input = URI.create(url);
            if (!url.startsWith(APP + "/?server=") || input.getRawFragment() != null) {
                return null;
            }
            String query = input.getQuery();
            String value = query.substring("server=".length());
            if (!value.matches("https://[a-z0-9.-]+(:[0-9]{1,5})?")) {
                return null;
            }
            URI origin = URI.create(value);
            if (origin.getHost() == null || origin.getPort() == 0 || origin.getPort() > 65535
                    || origin.getHost().equals("appassets.androidplatform.net")) return null;
            return value;
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    static String document(String page, String url) {
        if (page.equals(url)) return "index.html";
        // A connected WebView may include the current hash route in a reload.
        // Match the entire original document and server query before the fragment.
        return url.startsWith(page + "#/") && server(page) != null ? "index.html" : null;
    }

    static String asset(String url) {
        if (!url.startsWith(APP + "/")) return null;
        String path = url.substring(APP.length() + 1);
        if (path.contains("..") || !path.matches("[A-Za-z0-9_./-]+")) return null;
        return path.startsWith("static/") || path.equals("favicon.ico")
                || path.equals("chisel-lockup.svg") ? path : null;
    }

    // WebView versions may group multiple accept types in one comma-separated entry.
    static String[] documentTypes(String[] accepted) {
        for (String group : accepted) {
            for (String value : group.split(",")) {
                switch (value.trim()) {
                    case ".svg":
                    case "image/svg+xml": return new String[]{"image/svg+xml"};
                    case "application/pdf":
                        return new String[]{"image/jpeg", "image/png", "image/webp", "application/pdf"};
                    default: break;
                }
            }
        }
        return new String[]{"image/jpeg", "image/png", "image/webp"};
    }

    static String policy(String server) {
        // The vault and design rules use fetch() for their bundled WebAssembly modules.
        String connections = server == null ? "'none'" : server + " " + APP + "/static/wasm/";
        return "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; "
                + "style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' blob: data:; "
                + "base-uri 'none'; frame-ancestors 'none'; form-action 'none'; "
                + "connect-src " + connections;
    }
}
