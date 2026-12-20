package app.host39.chisel;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Process;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.Toast;

import java.io.IOException;
import java.util.Arrays;

final class Picker extends WebChromeClient {
    private static final int CAPTURE = 1;
    private static final int BROWSE = 2;
    private static final int CAMERA_GRANT = Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_READ_URI_PERMISSION;

    private final Activity activity;
    private ValueCallback<Uri[]> pending;
    private Uri capture;

    Picker(Activity activity) {
        this.activity = activity;
    }

    @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                               FileChooserParams params) {
        if (pending != null) return false;
        clear();
        pending = callback;
        try {
            if (params.isCaptureEnabled()) {
                capture = PhotoProvider.create(activity);
                Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                        .putExtra(MediaStore.EXTRA_OUTPUT, capture)
                        .addFlags(CAMERA_GRANT);
                camera.setClipData(ClipData.newRawUri("Photo", capture));
                activity.startActivityForResult(camera, CAPTURE);
            } else {
                String[] types = Origin.documentTypes(params.getAcceptTypes());
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(types.length == 1 ? types[0]
                                : Arrays.asList(types).contains("application/pdf") ? "*/*" : "image/*")
                        .putExtra(Intent.EXTRA_MIME_TYPES, types);
                activity.startActivityForResult(picker, BROWSE);
            }
        } catch (ActivityNotFoundException | SecurityException | IOException unavailable) {
            clear();
            Toast.makeText(activity, "Couldn’t open the camera or file picker.", Toast.LENGTH_LONG).show();
        }
        return true;
    }

    void result(int request, int status, Intent data) {
        if (pending == null) return;
        Uri selected = null;
        if (request == CAPTURE && capture != null) {
            activity.revokeUriPermission(capture, CAMERA_GRANT);
            if (status == Activity.RESULT_OK && PhotoProvider.photo(activity, capture).length() > 0) {
                selected = capture;
            }
        } else if (request == BROWSE && status == Activity.RESULT_OK && data != null) {
            Uri uri = data.getData();
            if (uri != null && "content".equals(uri.getScheme())
                    && !(activity.getPackageName() + ".photo").equals(uri.getAuthority())
                    && activity.checkUriPermission(uri, Process.myPid(), Process.myUid(),
                            Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED) {
                selected = uri;
            }
        }
        if (selected == null) {
            clear();
            if (status == Activity.RESULT_OK) {
                Toast.makeText(activity, "Couldn’t read this file. Try another.", Toast.LENGTH_LONG).show();
            }
        } else {
            pending.onReceiveValue(new Uri[]{selected});
            pending = null;
        }
    }

    void clear() {
        if (pending != null) pending.onReceiveValue(null);
        pending = null;
        if (capture != null) {
            activity.revokeUriPermission(capture, CAMERA_GRANT);
            PhotoProvider.photo(activity, capture).delete();
            capture = null;
        }
    }
}
