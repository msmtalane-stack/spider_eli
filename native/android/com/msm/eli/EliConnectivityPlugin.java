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
import android.content.IntentFilter;
import android.content.BroadcastReceiver;
import android.location.LocationManager;
import android.net.wifi.WifiManager;
import android.net.wifi.ScanResult;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "EliConnectivity", permissions = {
    @Permission(alias = "bluetoothConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
    @Permission(alias = "bluetoothScan", strings = { Manifest.permission.BLUETOOTH_SCAN }),
    @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
})
public class EliConnectivityPlugin extends Plugin {
    private BroadcastReceiver activeDiscoveryReceiver;
    private BluetoothAdapter activeDiscoveryAdapter;
    private boolean activeDiscoveryCancelled;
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
    public void getWifiNetworks(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "wifiLocationPermissionCallback");
            return;
        }
        resolveWifiNetworks(call);
    }

    @PermissionCallback
    private void wifiLocationPermissionCallback(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("برای اسکن شبکه‌های وای‌فای در اندروید ۱۱، اجازه موقعیت مکانی لازم است.");
            return;
        }
        resolveWifiNetworks(call);
    }

    private boolean isLocationEnabled() {
        try {
            LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (manager == null) return false;
            if (Build.VERSION.SDK_INT >= 28) return manager.isLocationEnabled();
            return manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (Exception error) {
            return false;
        }
    }

    private void resolveWifiNetworks(PluginCall call) {
        try {
            if (!isLocationEnabled()) {
                call.reject("برای اسکن وای‌فای، سرویس موقعیت مکانی گوشی را روشن کن.");
                return;
            }
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null || !wifi.isWifiEnabled()) {
                call.reject("ابتدا وای‌فای گوشی را روشن کن.");
                return;
            }
            boolean scanRequested = false;
            try { scanRequested = wifi.startScan(); } catch (SecurityException ignored) {}
            List<ScanResult> scanResults = wifi.getScanResults();
            JSArray networks = new JSArray();
            for (ScanResult scan : scanResults) {
                if (scan.SSID == null || scan.SSID.trim().isEmpty()) continue;
                JSObject item = new JSObject();
                item.put("ssid", scan.SSID);
                item.put("bssid", scan.BSSID == null ? "" : scan.BSSID);
                item.put("level", scan.level);
                item.put("frequency", scan.frequency);
                item.put("capabilities", scan.capabilities == null ? "" : scan.capabilities);
                networks.put(item);
            }
            JSObject result = new JSObject();
            result.put("networks", networks);
            result.put("scanRequested", scanRequested);
            result.put("count", networks.length());
            result.put("note", scanRequested
                ? "درخواست اسکن ثبت شد؛ ممکن است فهرست فعلی شامل نتایج ذخیره‌شده اندروید باشد."
                : "اندروید ممکن است به‌دلیل محدودیت دفعات اسکن، نتایج ذخیره‌شده را برگردانده باشد.");
            call.resolve(result);
        } catch (SecurityException error) {
            call.reject("مجوز موقعیت مکانی برای خواندن شبکه‌ها کافی نیست.", error);
        } catch (Exception error) {
            call.reject("اسکن شبکه‌های وای‌فای ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void discoverBluetoothDevices(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31) {
            if (getPermissionState("bluetoothScan") != PermissionState.GRANTED) {
                requestPermissionForAlias("bluetoothScan", call, "discoveryScanPermissionCallback");
                return;
            }
            continueBluetoothDiscoveryPermission(call);
        } else if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "discoveryLocationPermissionCallback");
        } else {
            beginBluetoothDiscovery(call);
        }
    }

    @PermissionCallback
    private void discoveryScanPermissionCallback(PluginCall call) {
        if (getPermissionState("bluetoothScan") != PermissionState.GRANTED) {
            call.reject("برای جست‌وجوی دستگاه‌های اطراف، اجازه اسکن بلوتوث لازم است.");
            return;
        }
        continueBluetoothDiscoveryPermission(call);
    }

    private void continueBluetoothDiscoveryPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothConnect", call, "discoveryConnectPermissionCallback");
            return;
        }
        beginBluetoothDiscovery(call);
    }

    @PermissionCallback
    private void discoveryConnectPermissionCallback(PluginCall call) {
        if (getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            call.reject("برای نمایش نام دستگاه‌های پیدا‌شده، اجازه اتصال بلوتوث لازم است.");
            return;
        }
        beginBluetoothDiscovery(call);
    }

    @PermissionCallback
    private void discoveryLocationPermissionCallback(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("برای جست‌وجوی دستگاه‌های بلوتوث اطراف در اندروید ۱۱، اجازه موقعیت مکانی لازم است.");
            return;
        }
        beginBluetoothDiscovery(call);
    }

    private void beginBluetoothDiscovery(final PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT < 31 && !isLocationEnabled()) {
                call.reject("برای جست‌وجوی دستگاه‌های بلوتوث اطراف، سرویس موقعیت مکانی گوشی را روشن کن.");
                return;
            }
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            final BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter == null) {
                call.reject("بلوتوث روی این دستگاه در دسترس نیست.");
                return;
            }
            if (!adapter.isEnabled()) {
                call.reject("ابتدا بلوتوث گوشی را روشن کن.");
                return;
            }
            if (adapter.isDiscovering()) adapter.cancelDiscovery();
            final JSArray devices = new JSArray();
            final ArrayList<String> seen = new ArrayList<>();
            final Handler handler = new Handler(Looper.getMainLooper());
            final boolean[] finished = { false };
            final BroadcastReceiver receiver = new BroadcastReceiver() {
                private void finish(boolean timedOut) {
                    if (finished[0]) return;
                    finished[0] = true;
                    handler.removeCallbacksAndMessages(null);
                    try { EliConnectivityPlugin.this.getContext().unregisterReceiver(this); } catch (Exception ignored) {}
                    try { if (adapter.isDiscovering()) adapter.cancelDiscovery(); } catch (Exception ignored) {}
                    JSObject result = new JSObject();
                    result.put("devices", devices);
                    result.put("available", true);
                    result.put("timedOut", timedOut);
                    result.put("cancelled", activeDiscoveryCancelled);
                    result.put("count", devices.length());
                    if (activeDiscoveryReceiver == this) {
                        activeDiscoveryReceiver = null;
                        activeDiscoveryAdapter = null;
                        activeDiscoveryCancelled = false;
                    }
                    call.resolve(result);
                }
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null) return;
                    String action = intent.getAction();
                    if ("eli.bluetooth.discovery.timeout".equals(action)) {
                        finish(true);
                    } else if ("eli.bluetooth.discovery.cancel".equals(action)) {
                        finish(false);
                    } else if (BluetoothDevice.ACTION_FOUND.equals(action)) {
                        BluetoothDevice device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                        if (device == null) return;
                        try {
                            String address = device.getAddress();
                            if (address == null || seen.contains(address)) return;
                            seen.add(address);
                            JSObject item = new JSObject();
                            item.put("name", device.getName() == null ? "دستگاه بدون نام" : device.getName());
                            item.put("address", address);
                            item.put("bondState", device.getBondState());
                            item.put("rssi", intent.getShortExtra(BluetoothDevice.EXTRA_RSSI, (short) 0));
                            devices.put(item);
                        } catch (SecurityException ignored) {}
                    } else if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(action)) {
                        finish(false);
                    }
                }
            };
            activeDiscoveryReceiver = receiver;
            activeDiscoveryAdapter = adapter;
            activeDiscoveryCancelled = false;
            IntentFilter filter = new IntentFilter();
            filter.addAction(BluetoothDevice.ACTION_FOUND);
            filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
            if (Build.VERSION.SDK_INT >= 33) {
                getContext().registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                getContext().registerReceiver(receiver, filter);
            }
            handler.postDelayed(new Runnable() {
                @Override public void run() { receiver.onReceive(getContext(), new Intent("eli.bluetooth.discovery.timeout")); }
            }, 15000);
            if (!adapter.startDiscovery()) {
                try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
                handler.removeCallbacksAndMessages(null);
                activeDiscoveryReceiver = null;
                activeDiscoveryAdapter = null;
                call.reject("شروع جست‌وجوی بلوتوث ممکن نشد؛ وضعیت بلوتوث و مجوزها را بررسی کن.");
            }
        } catch (SecurityException error) {
            call.reject("مجوز جست‌وجوی بلوتوث صادر نشده است.", error);
        } catch (Exception error) {
            call.reject("جست‌وجوی دستگاه‌های بلوتوث ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void stopBluetoothDiscovery(PluginCall call) {
        BroadcastReceiver receiver = activeDiscoveryReceiver;
        if (receiver == null) {
            JSObject result = new JSObject();
            result.put("stopped", false);
            result.put("active", false);
            call.resolve(result);
            return;
        }
        activeDiscoveryCancelled = true;
        try {
            receiver.onReceive(getContext(), new Intent("eli.bluetooth.discovery.cancel"));
            JSObject result = new JSObject();
            result.put("stopped", true);
            result.put("active", false);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("توقف جست‌وجوی بلوتوث ممکن نشد: " + error.getMessage(), error);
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