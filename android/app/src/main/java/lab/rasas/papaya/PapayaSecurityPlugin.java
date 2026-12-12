package lab.rasas.papaya;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PapayaSecurity")
public class PapayaSecurityPlugin extends Plugin {

    public static final String PREFS = "papaya_security";
    public static final String KEY_SCREENSHOT_BLOCK = "screenshot_block";
    private static final int REQ_PERMISSIONS = 0x9191;

    @PluginMethod
    public void setScreenshotBlock(PluginCall call) {
        final boolean enabled = call.getBoolean("enabled", true);
        final Activity act = getActivity();
        if (act == null) { call.reject("No activity"); return; }
        SharedPreferences prefs = act.getSharedPreferences(PREFS, 0);
        prefs.edit().putBoolean(KEY_SCREENSHOT_BLOCK, enabled).apply();
        act.runOnUiThread(() -> {
            if (enabled) {
                act.getWindow().setFlags(
                    WindowManager.LayoutParams.FLAG_SECURE,
                    WindowManager.LayoutParams.FLAG_SECURE
                );
            } else {
                act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
            JSObject r = new JSObject();
            r.put("enabled", enabled);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void getScreenshotBlock(PluginCall call) {
        final Activity act = getActivity();
        if (act == null) { call.reject("No activity"); return; }
        SharedPreferences prefs = act.getSharedPreferences(PREFS, 0);
        boolean enabled = prefs.getBoolean(KEY_SCREENSHOT_BLOCK, false);
        JSObject r = new JSObject();
        r.put("enabled", enabled);
        call.resolve(r);
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Activity act = getActivity();
        if (act == null) { call.reject("No activity"); return; }

        JSObject r = new JSObject();
        r.put("camera", check(Manifest.permission.CAMERA));
        r.put("biometric", "granted"); // install-time
        r.put("vibrate", "granted");   // install-time
        r.put("internet", "granted");  // install-time
        if (Build.VERSION.SDK_INT >= 33) {
            r.put("notifications", check(Manifest.permission.POST_NOTIFICATIONS));
            r.put("mediaImages", check(Manifest.permission.READ_MEDIA_IMAGES));
            r.put("mediaVideo", check(Manifest.permission.READ_MEDIA_VIDEO));
            r.put("mediaAudio", check(Manifest.permission.READ_MEDIA_AUDIO));
        } else {
            r.put("notifications", "granted");
            String mediaKey = check(Manifest.permission.READ_EXTERNAL_STORAGE);
            r.put("mediaImages", mediaKey);
            r.put("mediaVideo", mediaKey);
            r.put("mediaAudio", mediaKey);
        }
        call.resolve(r);
    }

    private String check(String perm) {
        Activity act = getActivity();
        if (act == null) return "unknown";
        int g = ContextCompat.checkSelfPermission(act, perm);
        return g == PackageManager.PERMISSION_GRANTED ? "granted" : "denied";
    }

    @PluginMethod
    public void requestAllPermissions(PluginCall call) {
        Activity act = getActivity();
        if (act == null) { call.reject("No activity"); return; }
        java.util.List<String> perms = new java.util.ArrayList<>();
        perms.add(Manifest.permission.CAMERA);
        if (Build.VERSION.SDK_INT >= 33) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS);
            perms.add(Manifest.permission.READ_MEDIA_IMAGES);
            perms.add(Manifest.permission.READ_MEDIA_VIDEO);
            perms.add(Manifest.permission.READ_MEDIA_AUDIO);
        } else {
            perms.add(Manifest.permission.READ_EXTERNAL_STORAGE);
        }
        // Filter to only those not yet granted
        java.util.List<String> toRequest = new java.util.ArrayList<>();
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(act, p) != PackageManager.PERMISSION_GRANTED) {
                toRequest.add(p);
            }
        }
        if (toRequest.isEmpty()) {
            JSObject r = new JSObject();
            r.put("requested", 0);
            r.put("alreadyGranted", true);
            call.resolve(r);
            return;
        }
        act.runOnUiThread(() -> {
            ActivityCompat.requestPermissions(
                act,
                toRequest.toArray(new String[0]),
                REQ_PERMISSIONS
            );
            JSObject r = new JSObject();
            r.put("requested", toRequest.size());
            r.put("alreadyGranted", false);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Activity act = getActivity();
        if (act == null) { call.reject("No activity"); return; }
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", act.getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Couldn't open app settings: " + e.getMessage());
        }
    }
}
