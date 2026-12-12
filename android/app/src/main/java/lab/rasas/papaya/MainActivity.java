package lab.rasas.papaya;

import android.content.SharedPreferences;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "PapayaMainActivity";

    private void applyFlagSecureFromPrefs(String phase) {
        SharedPreferences prefs = getSharedPreferences(PapayaSecurityPlugin.PREFS, 0);
        // Default FALSE — screenshot block is OPT-IN. User turns it on from Settings when they want it.
        // (Previous default was TRUE which locked users out of taking any screenshots unless they could
        // navigate to Settings, which some users couldn't find.)
        boolean blockScreenshots = prefs.getBoolean(PapayaSecurityPlugin.KEY_SCREENSHOT_BLOCK, false);
        Log.i(TAG, phase + ": blockScreenshots=" + blockScreenshots);
        if (blockScreenshots) {
            getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE
            );
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PapayaSecurityPlugin.class);
        super.onCreate(savedInstanceState);
        applyFlagSecureFromPrefs("onCreate");
    }

    @Override
    public void onResume() {
        super.onResume();
        applyFlagSecureFromPrefs("onResume");
    }
}
