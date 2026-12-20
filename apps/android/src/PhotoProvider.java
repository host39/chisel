package app.host39.chisel;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/** Private camera handoff. Only a temporary URI grant can open one of these files. */
public final class PhotoProvider extends ContentProvider {
    private static File directory(Context context) {
        return new File(context.getCacheDir(), "camera");
    }

    @Override public boolean onCreate() {
        // Remove leftovers after process death. The provider starts before the activity.
        File[] files = directory(getContext()).listFiles();
        if (files != null) for (File file : files) file.delete();
        return true;
    }

    static Uri create(Context context) throws IOException {
        File folder = directory(context);
        if (!folder.isDirectory() && !folder.mkdir()) throw new IOException("Camera cache unavailable");
        File file = File.createTempFile("photo", ".jpg", folder);
        return new Uri.Builder().scheme("content").authority(context.getPackageName() + ".photo")
                .appendPath(file.getName()).build();
    }

    static File photo(Context context, Uri uri) {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("photo[0-9]+\\.jpg") || uri.getPathSegments().size() != 1) {
            throw new IllegalArgumentException("Invalid photo");
        }
        return new File(directory(context), name);
    }

    @Override public String getType(Uri uri) {
        return "image/jpeg";
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = photo(getContext(), uri);
        if (!file.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode));
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        File file = photo(getContext(), uri);
        MatrixCursor cursor = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        cursor.addRow(new Object[]{file.getName(), file.length()});
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }
}
