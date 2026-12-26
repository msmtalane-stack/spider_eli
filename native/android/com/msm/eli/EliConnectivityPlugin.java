package com.msm.eli;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "EliConnectivity",
    permissions = {
        @Permission(alias = "bluetoothConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT })
    }
)
public class EliConnectivityPlugin extends Plugin {
    @PluginMethod
    public void getStatus(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothConnect", call, "bluetoothConnectPermissionCallback");
            return;
        }
        resolveStatus(call, true);
    }

    @PermissionCallback
    private void bluetoothConnectPermissionCallback(PluginCall call) {
        resolveStatus(call, getPermissionState("bluetoothConnect") == PermissionState.GRANTED);
    }

    private void resolveStatus(PluginCall call, boolean bluetoothPermissionGranted) {
        JSObject result = new JSObject();
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            result.put("wifiEnabled", wifi != null && wifi.isWifiEnabled());
            result.put("wifiStatusAvailable", wifi != null);
        } catch (Exception error) {
            result.put("wifiEnabled", false);
            result.put("wifiStatusAvailable", false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !bluetoothPermissionGranted) {
            result.put("bluetoothEnabled", false);
            result.put("bluetoothStatusAvailable", false);
            result.put("bluetoothPermissionRequired", true);
        } else {
            try {
                BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
                BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
                result.put("bluetoothEnabled", adapter != null && adapter.isEnabled());
                result.put("bluetoothStatusAvailable", adapter != null);
            } catch (SecurityException error) {
                result.put("bluetoothEnabled", false);
                result.put("bluetoothStatusAvailable", false);
                result.put("bluetoothPermissionRequired", true);
            } catch (Exception error) {
                result.put("bluetoothEnabled", false);
                result.put("bluetoothStatusAvailable", false);
            }
        }
        result.put("native", true);
        call.resolve(result);
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                intent = new Intent(Settings.Panel.ACTION_WIFI);
            } else {
                intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (Exception error) {
            try {
                Intent fallback = new Intent(Settings.ACTION_WIFI_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                JSObject result = new JSObject();
                result.put("opened", true);
                result.put("fallback", true);
                call.resolve(result);
            } catch (Exception fallbackError) {
                call.reject("بازکردن تنظیمات وای‌فای ممکن نشد.", fallbackError);
            }
        }
    }

    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("بازکردن تنظیمات بلوتوث ممکن نشد.", error);
        }
    }
}
