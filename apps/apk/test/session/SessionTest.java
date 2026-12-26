package app.host39.chisel.sessiontest;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebView;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** Drives the real bundled client. Only boolean assertions come back from the WebView. */
public final class SessionTest extends Instrumentation {
    private static final String SIGN_IN = "document.querySelector('input[name=username]')"
            + " && document.querySelector('input[name=password]')"
            + " && document.querySelector('form button[type=submit]:enabled')";
    private static final String HOME = "document.querySelector('.home-grid button.new-home')";
    private Activity activity;
    private Bundle fixtures;
    private String stage = "launch";

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        fixtures = arguments;
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            Intent intent = new Intent().setClassName(getTargetContext(), "app.host39.chisel.MainActivity")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity = startActivitySync(intent);
            waitFor("chooser", "document.querySelector('input[name=server]')");
            act("connect", "const field = document.querySelector('input[name=server]');"
                    + "field.value = 'https://10.0.2.2:8443'; setTimeout(() => field.form.requestSubmit(), 50);");
            exercise("first");
            exercise("second");
            result.putString("chisel", "passed");
            finish(Activity.RESULT_OK, result);
        } catch (Exception | AssertionError failure) {
            // No page contents, scripts, credentials or WebView diagnostics in CI output.
            result.putString("chisel", "failed at " + stage);
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private void exercise(String name) throws Exception {
        String password = fixtures.getString(name, "");
        if (!password.matches("[0-9a-f]{48}")) throw new AssertionError();
        waitFor("sign in", SIGN_IN);
        act("submit sign in", "const field = document.querySelector('input[name=username]');"
                + "field.value = '" + name + "';"
                + "document.querySelector('input[name=password]').value = '" + password + "';"
                + "field.form.requestSubmit();");
        waitFor("empty gallery", HOME + " && !document.querySelector('a.home-card')");
        act("new home", HOME + ".click();");
        waitFor("editor", "document.querySelector('input[name=name]')");
        act("save home", "const field = document.querySelector('input[name=name]');"
                + "field.value = '" + name + " garden'; field.form.requestSubmit();");
        String workspace = "location.hash.startsWith('#/homes/')"
                + " && document.querySelector('h1')?.textContent === '" + name + " garden'";
        waitFor("open workspace", workspace);
        reload("restore nested workspace", workspace);
        act("return to gallery", "document.querySelector('a[aria-label=\"Your Homes\"]').click();");
        waitFor("own home only", HOME + " && document.querySelectorAll('a.home-card').length === 1"
                + " && document.querySelector('a.home-card').textContent.includes('" + name + " garden')");
        act("sign out", "document.querySelector('details').open = true;"
                + "[...document.querySelectorAll('details button')]"
                + ".find(button => button.textContent.trim() === 'Sign Out').click();");
        waitFor("signed out", SIGN_IN);
        reload("stay signed out", SIGN_IN);
    }

    private void reload(String step, String expected) throws Exception {
        // The pre-reload DOM must never satisfy the post-reload check.
        act(step, "window.chiselBeforeReload = true;");
        runOnMainSync(() -> client().reload());
        waitFor(step + " document", "!window.chiselBeforeReload && document.getElementById('root')");
        waitFor(step, expected);
    }

    private WebView client() {
        // The chooser is replaced by another WebView when connecting.
        ViewGroup root = activity.findViewById(android.R.id.content);
        ViewGroup content = (ViewGroup) root.getChildAt(0);
        return (WebView) content.getChildAt(0);
    }

    private boolean evaluate(String script) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        runOnMainSync(() -> client().evaluateJavascript(script, result::complete));
        return "true".equals(result.get(10, TimeUnit.SECONDS));
    }

    private void act(String step, String body) throws Exception {
        stage = step;
        if (!evaluate("(() => {" + body + " return true;})()")) throw new AssertionError();
    }

    private void waitFor(String step, String condition) throws Exception {
        stage = step;
        long deadline = SystemClock.elapsedRealtime() + 45000;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (evaluate("Boolean(" + condition + ")")) return;
            SystemClock.sleep(250);
        }
        throw new AssertionError();
    }
}
