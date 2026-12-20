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
        expect("static/js/index.js", Origin.asset(Origin.APP + "/static/js/index.js"));
        for (String value : new String[]{"file:///private", "content://photos/test",
                Origin.APP + ".evil/static/js/index.js", Origin.APP + "/static/%2e%2e/test",
                Origin.APP + "/static/../secret", Origin.APP + "/index.html"}) {
            expect(null, Origin.asset(value));
        }
        expect("image/svg+xml", Origin.documentTypes(new String[]{".svg"})[0]);
        expect("application/pdf", Origin.documentTypes(new String[]{"image/jpeg, application/pdf"})[3]);
        if (Origin.documentTypes(new String[]{"image/*"}).length != 2) throw new AssertionError();
        if (!Origin.policy(null).contains("worker-src 'self'")) throw new AssertionError();
        if (!Origin.policy(null).contains("connect-src 'none'")) throw new AssertionError();
    }
}
