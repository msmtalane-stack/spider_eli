package com.msm.eli;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(EliWakeWordPlugin.class);\n        registerPlugin(EliConnectivityPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
