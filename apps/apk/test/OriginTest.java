package app.host39.chisel;

import java.util.Objects;

public final class OriginTest {
    private static void expect(String expected, String value) {
        if (!Objects.equals(expected, value)) throw new AssertionError("Unexpected value: " + value);
    }

    public static void main(String[] args) {
        String connect = Origin.APP + "/?server=";
        expect("https://home.example:8443", Origin.server(connect + "https%3A%2F%2Fhome.example%3A8443"));
        expect("https://192.168.10.2", Origin.server(connect + "https://192.168.10.2"));
        expect(null, Origin.server("https://remote.example/?server=https://home.example"));
        for (String value : new String[]{"", "http://home.example", "https://username@home.example",
                "https://home.example/path", "https://home.example%3Ftoken%3Dsecret",
                "https://home.example%20*", "https://home.example:0", "https://home.example:65536",
                Origin.APP, "https://home.example#redirect", "javascript:alert(1)"}) {
            expect(null, Origin.server(connect + value));
        }
        String chooser = Origin.APP + "/";
        String page = connect + "https%3A%2F%2Fhome.example%3A8443";
        expect("index.html", Origin.document(chooser, chooser));
        expect(null, Origin.document(chooser, chooser + "#/"));
        expect("index.html", Origin.document(page, page));
        expect("index.html", Origin.document(page, page + "#/"));
        expect("index.html", Origin.document(page, page + "#/homes/123/plan"));
        expect(null, Origin.server(page + "#/homes/123"));
        for (String value : new String[]{page + "#redirect", page + "&extra=1#/homes/123",
                connect + "https://other.example#/homes/123", page + "0#/",
                page.replace(Origin.APP, "https://remote.example"), page.replace("/?", "/other?")}) {
            expect(null, Origin.document(page, value));
        }
        expect("static/js/index.js", Origin.asset(Origin.APP + "/static/js/index.js"));
        expect("static/wasm/vault.module.wasm", Origin.asset(Origin.APP + "/static/wasm/vault.module.wasm"));
        for (String value : new String[]{"file:///private", "content://photos/test",
                Origin.APP + ".evil/static/js/index.js", Origin.APP + "/static/%2e%2e/test",
                Origin.APP + "/static/../secret", Origin.APP + "/index.html"}) {
            expect(null, Origin.asset(value));
        }
        expect("image/svg+xml", Origin.documentTypes(new String[]{".svg"})[0]);
        expect("application/pdf", Origin.documentTypes(new String[]{"image/jpeg, application/pdf"})[3]);
        expect("image/webp", Origin.documentTypes(new String[]{"image/*"})[2]);
        if (!Origin.policy(null).contains("worker-src 'self'")) throw new AssertionError();
        expect("'none'", Origin.policy(null).split("connect-src ")[1]);
        expect("https://home.example:8443 " + Origin.APP + "/static/wasm/",
                Origin.policy("https://home.example:8443").split("connect-src ")[1]);
    }
}
