package com.msm.eli;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(
    name = "EliConnectivity",
    permissions = {
        @Permission(alias = "bluetoothConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "bluetoothScan", strings = { Manifest.permission.BLUETOOTH_SCAN }),
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
    }
)
public class EliConnectivityPlugin extends Plugin {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private BroadcastReceiver bluetoothReceiver;
    private BroadcastReceiver wifiReceiver;
    private PluginCall bluetoothScanCall;
    private PluginCall wifiScanCall;
    private final ArrayList<JSObject> nearbyBluetooth = new ArrayList<>();
    private Runnable bluetoothTimeout;
    private Runnable wifiTimeout;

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
            if (Build.VERSION.SDK_INT >= 28 && Build.VERSION.SDK_INT < 31) {
                LocationManager location = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
                if (location != null && !location.isLocationEnabled()) {
                    call.reject("برای جست‌وجوی بلوتوث در Android 11، موقعیت مکانی گوشی را روشن کن.");
                    return;
                }
            }
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            JSArray devices = new JSArray();
            if (adapter != null && adapter.isEnabled()) {
                for (BluetoothDevice device : adapter.getBondedDevices()) {
                    JSObject item = new JSObject();
                    item.put("name", safeDeviceName(device));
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
        } catch (Exception error) {
            call.reject("خواندن دستگاه‌های جفت‌شده ناموفق بود: " + error.getMessage(), error);
        }
    }

    private String safeDeviceName(BluetoothDevice device) {
        try {
            String name = device.getName();
            return name == null ? "دستگاه بدون نام" : name;
        } catch (SecurityException error) {
            return "دستگاه بلوتوث";
        }
    }

    @PluginMethod
    public void scanBluetoothDevices(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31) {
            if (getPermissionState("bluetoothScan") != PermissionState.GRANTED ||
                getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
                requestPermissionForAliases(new String[]{"bluetoothScan", "bluetoothConnect"}, call, "bluetoothScanPermissionCallback");
                return;
            }
        } else if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "bluetoothScanPermissionCallback");
            return;
        }
        beginBluetoothDiscovery(call);
    }

    @PermissionCallback
    private void bluetoothScanPermissionCallback(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT >= 31
            ? getPermissionState("bluetoothScan") == PermissionState.GRANTED &&
              getPermissionState("bluetoothConnect") == PermissionState.GRANTED
            : getPermissionState("location") == PermissionState.GRANTED;
        if (!granted) {
            call.reject("برای جست‌وجوی بلوتوث، مجوز دستگاه‌های نزدیک لازم است.");
            return;
        }
        beginBluetoothDiscovery(call);
    }

    private void beginBluetoothDiscovery(PluginCall call) {
        try {
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter == null || !adapter.isEnabled()) {
                call.reject("بلوتوث خاموش یا در این دستگاه در دسترس نیست.");
                return;
            }
            stopBluetoothDiscovery();
            bluetoothScanCall = call;
            nearbyBluetooth.clear();
            bluetoothReceiver = new BroadcastReceiver() {
                @Override public void onReceive(Context context, Intent intent) {
                    String action = intent.getAction();
                    if (BluetoothDevice.ACTION_FOUND.equals(action)) {
                        BluetoothDevice device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                        if (device != null) {
                            String address = "unknown";
                            try { address = device.getAddress(); } catch (SecurityException ignored) {}
                            boolean exists = false;
                            for (JSObject item : nearbyBluetooth) {
                                if (address.equals(item.optString("address"))) { exists = true; break; }
                            }
                            if (!exists) {
                                JSObject item = new JSObject();
                                item.put("name", safeDeviceName(device));
                                item.put("address", address);
                                item.put("bondState", device.getBondState());
                                nearbyBluetooth.add(item);
                            }
                        }
                    } else if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(action)) {
                        finishBluetoothDiscovery(false);
                    }
                }
            };
            IntentFilter filter = new IntentFilter();
            filter.addAction(BluetoothDevice.ACTION_FOUND);
            filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
            ContextCompat.registerReceiver(getContext(), bluetoothReceiver, filter, ContextCompat.RECEIVER_EXPORTED);
            if (!adapter.startDiscovery()) {
                try { if (bluetoothReceiver != null) getContext().unregisterReceiver(bluetoothReceiver); } catch (Exception ignored) {}
                bluetoothReceiver = null;
                bluetoothScanCall = null;
                call.reject("شروع جست‌وجوی بلوتوث توسط اندروید پذیرفته نشد.");
                return;
            }
            bluetoothTimeout = () -> finishBluetoothDiscovery(true);
            handler.postDelayed(bluetoothTimeout, 14000);
        } catch (Exception error) {
            finishBluetoothDiscovery(true);
            call.reject("جست‌وجوی دستگاه‌های بلوتوث ناموفق بود: " + error.getMessage(), error);
        }
    }

    private void finishBluetoothDiscovery(boolean timedOut) {
        if (bluetoothTimeout != null) handler.removeCallbacks(bluetoothTimeout);
        bluetoothTimeout = null;
        try {
            if (bluetoothReceiver != null) getContext().unregisterReceiver(bluetoothReceiver);
        } catch (Exception ignored) {}
        bluetoothReceiver = null;
        PluginCall call = bluetoothScanCall;
        bluetoothScanCall = null;
        try {
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter != null && adapter.isDiscovering()) adapter.cancelDiscovery();
        } catch (Exception ignored) {}
        if (call != null) {
            JSArray devices = new JSArray();
            for (JSObject item : nearbyBluetooth) devices.put(item);
            JSObject result = new JSObject();
            result.put("devices", devices);
            result.put("timedOut", timedOut);
            result.put("count", devices.length());
            call.resolve(result);
        }
    }

    private void stopBluetoothDiscovery() {
        if (bluetoothTimeout != null) handler.removeCallbacks(bluetoothTimeout);
        bluetoothTimeout = null;
        try { if (bluetoothReceiver != null) getContext().unregisterReceiver(bluetoothReceiver); } catch (Exception ignored) {}
        bluetoothReceiver = null;
        try {
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter != null && adapter.isDiscovering()) adapter.cancelDiscovery();
        } catch (Exception ignored) {}
        bluetoothScanCall = null;
    }

    @PluginMethod
    public void cancelBluetoothScan(PluginCall call) {
        if (bluetoothTimeout != null) handler.removeCallbacks(bluetoothTimeout);
        bluetoothTimeout = null;
        try { if (bluetoothReceiver != null) getContext().unregisterReceiver(bluetoothReceiver); } catch (Exception ignored) {}
        bluetoothReceiver = null;
        try {
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter != null && adapter.isDiscovering()) adapter.cancelDiscovery();
        } catch (Exception ignored) {}
        PluginCall pending = bluetoothScanCall;
        bluetoothScanCall = null;
        if (pending != null) {
            JSArray devices = new JSArray();
            for (JSObject item : nearbyBluetooth) devices.put(item);
            JSObject result = new JSObject();
            result.put("devices", devices);
            result.put("count", devices.length());
            result.put("cancelled", true);
            pending.resolve(result);
        }
        JSObject result = new JSObject();
        result.put("cancelled", true);
        call.resolve(result);
    }

    @PluginMethod
    public void cancelWifiScan(PluginCall call) {
        if (wifiTimeout != null) handler.removeCallbacks(wifiTimeout);
        wifiTimeout = null;
        try { if (wifiReceiver != null) getContext().unregisterReceiver(wifiReceiver); } catch (Exception ignored) {}
        wifiReceiver = null;
        PluginCall pending = wifiScanCall;
        wifiScanCall = null;
        if (pending != null) {
            JSObject result = new JSObject();
            result.put("networks", new JSArray());
            result.put("count", 0);
            result.put("cancelled", true);
            result.put("updated", false);
            pending.resolve(result);
        }
        JSObject result = new JSObject();
        result.put("cancelled", true);
        call.resolve(result);
    }

    @PluginMethod
    public void scanWifiNetworks(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "wifiScanPermissionCallback");
            return;
        }
        beginWifiScan(call);
    }

    @PermissionCallback
    private void wifiScanPermissionCallback(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("برای اسکن شبکه‌های وای‌فای، اجازه موقعیت مکانی اندروید لازم است.");
            return;
        }
        beginWifiScan(call);
    }

    private void beginWifiScan(PluginCall call) {
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null || !wifi.isWifiEnabled()) {
                call.reject("وای‌فای خاموش یا در دسترس نیست.");
                return;
            }
            if (Build.VERSION.SDK_INT >= 28 && !getContext().getSystemService(android.location.LocationManager.class).isLocationEnabled()) {
                call.reject("برای اسکن شبکه‌ها، موقعیت مکانی گوشی را از تنظیمات روشن کن.");
                return;
            }
            if (wifiReceiver != null) {
                try { getContext().unregisterReceiver(wifiReceiver); } catch (Exception ignored) {}
            }
            wifiScanCall = call;
            wifiReceiver = new BroadcastReceiver() {
                @Override public void onReceive(Context context, Intent intent) {
                    boolean updated = intent.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED, false);
                    finishWifiScan(updated);
                }
            };
            ContextCompat.registerReceiver(getContext(), wifiReceiver,
                new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION), ContextCompat.RECEIVER_EXPORTED);
            boolean started = wifi.startScan();
            if (!started) {
                finishWifiScan(false);
                return;
            }
            wifiTimeout = () -> finishWifiScan(false);
            handler.postDelayed(wifiTimeout, 10000);
        } catch (Exception error) {
            finishWifiScan(false);
            call.reject("اسکن وای‌فای ناموفق بود: " + error.getMessage(), error);
        }
    }

    private void finishWifiScan(boolean updated) {
        if (wifiTimeout != null) handler.removeCallbacks(wifiTimeout);
        wifiTimeout = null;
        try { if (wifiReceiver != null) getContext().unregisterReceiver(wifiReceiver); } catch (Exception ignored) {}
        wifiReceiver = null;
        PluginCall call = wifiScanCall;
        wifiScanCall = null;
        if (call == null) return;
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            JSArray networks = new JSArray();
            Set<String> seen = new HashSet<>();
            if (wifi != null) {
                for (ScanResult scan : wifi.getScanResults()) {
                    String key = scan.SSID + "|" + scan.BSSID;
                    if (!seen.add(key)) continue;
                    JSObject item = new JSObject();
                    item.put("ssid", scan.SSID == null || scan.SSID.isEmpty() ? "شبکه بدون نام" : scan.SSID);
                    item.put("bssid", scan.BSSID);
                    item.put("level", scan.level);
                    item.put("frequency", scan.frequency);
                    item.put("capabilities", scan.capabilities);
                    networks.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("networks", networks);
            result.put("updated", updated);
            result.put("count", networks.length());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("خواندن نتایج وای‌فای ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        try {
            Intent intent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? new Intent(Settings.Panel.ACTION_WIFI) : new Intent(Settings.ACTION_WIFI_SETTINGS);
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

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                android.net.Uri.fromParts("package", getContext().getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("بازکردن تنظیمات مجوزهای ELI ممکن نشد.", error);
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopBluetoothDiscovery();
        if (wifiTimeout != null) handler.removeCallbacks(wifiTimeout);
        try { if (wifiReceiver != null) getContext().unregisterReceiver(wifiReceiver); } catch (Exception ignored) {}
        wifiReceiver = null;
        wifiScanCall = null;
        super.handleOnDestroy();
    }
}
