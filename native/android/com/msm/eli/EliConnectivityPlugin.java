package com.msm.eli;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothDevice;
import android.Manifest;
import android.content.pm.PackageManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;
import android.content.Context;
import android.content.Intent;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "EliConnectivity", permissions = { @Permission(alias = "bluetoothConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT }) })
public class EliConnectivityPlugin extends Plugin {
    @PluginMethod
    public void getStatus(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothConnect", call, "statusBluetoothPermissionCallback");
            return;
        }
        resolveStatus(call, true);
    }

    @PermissionCallback
    private void statusBluetoothPermissionCallback(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT < 31 ||
            getPermissionState("bluetoothConnect") == PermissionState.GRANTED;
        resolveStatus(call, granted);
    }

    private void resolveStatus(PluginCall call, boolean canReadBluetooth) {
        JSObject result = new JSObject();
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            result.put("wifiEnabled", wifi != null && wifi.isWifiEnabled());
            result.put("wifiStatusAvailable", wifi != null);
        } catch (Exception error) {
            result.put("wifiEnabled", false);
            result.put("wifiStatusAvailable", false);
        }
        if (!canReadBluetooth) {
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
            } catch (Exception error) {
                result.put("bluetoothEnabled", false);
                result.put("bluetoothStatusAvailable", false);
            }
        }
        result.put("native", true);
        call.resolve(result);
    }


    @PluginMethod
    public void getPairedDevices(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothConnect", call, "pairedBluetoothPermissionCallback");
            return;
        }
        resolvePairedDevices(call);
    }

    @PermissionCallback
    private void pairedBluetoothPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            call.reject("برای نمایش دستگاه‌های جفت‌شده، اجازه بلوتوث لازم است.");
            return;
        }
        resolvePairedDevices(call);
    }

    private void resolvePairedDevices(PluginCall call) {
        try {
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            JSArray devices = new JSArray();
            if (adapter != null && adapter.isEnabled()) {
                for (BluetoothDevice device : adapter.getBondedDevices()) {
                    JSObject item = new JSObject();
                    item.put("name", device.getName() == null ? "دستگاه بدون نام" : device.getName());
                    item.put("address", device.getAddress());
                    item.put("type", device.getType());
                    item.put("bondState", device.getBondState());
                    devices.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("devices", devices);
            result.put("available", adapter != null);
            call.resolve(result);
        } catch (SecurityException error) {
            call.reject("مجوز نمایش دستگاه‌های جفت‌شده صادر نشده است.", error);
        } catch (Exception error) {
            call.reject("خواندن دستگاه‌های جفت‌شده ناموفق بود: " + error.getMessage(), error);
        }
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
