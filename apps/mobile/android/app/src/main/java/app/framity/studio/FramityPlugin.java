package app.framity.studio;

import android.Manifest;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.WindowManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Framity's own native calls (client/src/features/platform/capacitor.js):
 *   saveToGallery({ path, name, mime })        → { uri, name, where: 'gallery' | 'downloads' }
 *   keepAwake() / allowSleep()                 the screen stays on during an export
 *   startWork / updateWork({ title, text, progress }) / stopWork()   ExportService
 *   notify({ title, body })                    a one-off notification ("Export finished")
 *   requestPermissions()                       { notifications, storage }
 */
@CapacitorPlugin(
    name = "Framity",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }),
    }
)
public class FramityPlugin extends Plugin {
    private static final String FOLDER = "Framity";
    private static int nextNotification = 100;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    // ---- saving to the Gallery / Downloads ------------------------------------------------------

    @PluginMethod
    public void saveToGallery(PluginCall call) {
        // Android 9 and older write to shared folders directly, which needs the storage permission
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "storageAnswered");
            return;
        }
        io.execute(() -> save(call));
    }

    @PermissionCallback
    private void storageAnswered(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) io.execute(() -> save(call));
        else call.reject("Storage permission is needed to save to the Gallery");
    }

    private void save(PluginCall call) {
        String path = call.getString("path");
        String name = call.getString("name", "Framity export");
        String mime = call.getString("mime", "application/octet-stream");
        if (path == null) {
            call.reject("No file to save");
            return;
        }
        File source = new File(Uri.parse(path).getPath());
        if (!source.isFile()) {
            call.reject("The file to save is missing");
            return;
        }
        boolean media = mime.startsWith("video/") || mime.startsWith("image/") || mime.startsWith("audio/");
        try {
            Uri saved = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? saveMediaStore(source, name, mime) : saveLegacy(source, name, mime);
            JSObject ret = new JSObject();
            ret.put("uri", saved.toString());
            ret.put("name", name);
            ret.put("where", media ? "gallery" : "downloads");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not save: " + e.getMessage(), e);
        }
    }

    private static String folderFor(String mime) {
        if (mime.startsWith("video/")) return Environment.DIRECTORY_MOVIES;
        if (mime.startsWith("image/")) return Environment.DIRECTORY_PICTURES;
        if (mime.startsWith("audio/")) return Environment.DIRECTORY_MUSIC;
        return Environment.DIRECTORY_DOWNLOADS;
    }

    /** Android 10+: through MediaStore, no permission needed for the app's own files. */
    private Uri saveMediaStore(File source, String name, String mime) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        Uri collection;
        if (mime.startsWith("video/")) collection = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        else if (mime.startsWith("image/")) collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        else if (mime.startsWith("audio/")) collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        else collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);

        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, folderFor(mime) + "/" + FOLDER);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri item = resolver.insert(collection, values);
        if (item == null) throw new IOException("Android refused to create the file");
        try (InputStream in = new FileInputStream(source); OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) throw new IOException("Android refused to open the file");
            copy(in, out);
        } catch (IOException e) {
            resolver.delete(item, null, null);
            throw e;
        }
        values.clear();
        values.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(item, values, null, null);
        return item;
    }

    /** Android 8 and 9: a file in the shared folder, then tell the media scanner. */
    @SuppressWarnings("deprecation")
    private Uri saveLegacy(File source, String name, String mime) throws IOException {
        File dir = new File(Environment.getExternalStoragePublicDirectory(folderFor(mime)), FOLDER);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Could not create " + dir);
        File target = new File(dir, name);
        String base = name.replaceFirst("\\.[^.]+$", "");
        String ext = name.length() > base.length() ? name.substring(base.length()) : "";
        for (int n = 2; target.exists(); n++) target = new File(dir, base + " (" + n + ")" + ext);
        try (InputStream in = new FileInputStream(source); OutputStream out = new FileOutputStream(target)) {
            copy(in, out);
        }
        MediaScannerConnection.scanFile(getContext(), new String[] { target.getAbsolutePath() }, new String[] { mime }, null);
        return Uri.fromFile(target);
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    // ---- screen and background work -------------------------------------------------------------

    @PluginMethod
    public void keepAwake(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @PluginMethod
    public void allowSleep(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    private Intent workIntent(PluginCall call) {
        return new Intent(getContext(), ExportService.class)
            .putExtra(ExportService.EXTRA_TITLE, call.getString("title", "Exporting"))
            .putExtra(ExportService.EXTRA_TEXT, call.getString("text", ""))
            .putExtra(ExportService.EXTRA_PROGRESS, call.getInt("progress", 0));
    }

    @PluginMethod
    public void startWork(PluginCall call) {
        try {
            ContextCompat.startForegroundService(getContext(), workIntent(call));
            call.resolve();
        } catch (Exception e) {
            // Android 12+ refuses when the app is already in the background: the export still runs
            call.reject("Could not start the background service: " + e.getMessage());
        }
    }

    @PluginMethod
    public void updateWork(PluginCall call) {
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(ExportService.NOTIFICATION_ID, ExportService.build(getContext(), call.getString("title", "Exporting"), call.getString("text", ""), call.getInt("progress", 0)));
        call.resolve();
    }

    @PluginMethod
    public void stopWork(PluginCall call) {
        getContext().stopService(new Intent(getContext(), ExportService.class));
        call.resolve();
    }

    @PluginMethod
    public void notify(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.resolve(); // not allowed: the in-app message is enough
            return;
        }
        ExportService.ensureChannel(getContext());
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(nextNotification++, new NotificationCompat.Builder(getContext(), ExportService.CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_framity)
            .setContentTitle(call.getString("title", "Framity"))
            .setContentText(call.getString("body", ""))
            .setAutoCancel(true)
            .build());
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        getContext().stopService(new Intent(getContext(), ExportService.class));
        io.shutdown();
    }
}
