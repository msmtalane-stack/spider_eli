package com.msm.eli;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private void setEliUiVisible(boolean visible) {
        getSharedPreferences("eli_wake_word", MODE_PRIVATE).edit()
            .putBoolean("ui_visible", visible).apply();
    }

    @Override
    public void onResume() {
        super.onResume();
        setEliUiVisible(true);
    }

    @Override
    public void onPause() {
        setEliUiVisible(false);
        super.onPause();
    }

    @Override
    public void onDestroy() {
        setEliUiVisible(false);
        super.onDestroy();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(EliWakeWordPlugin.class);
        registerPlugin(EliBiometricPlugin.class);
        registerPlugin(EliConnectivityPlugin.class);
        registerPlugin(EliDeviceControlPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
