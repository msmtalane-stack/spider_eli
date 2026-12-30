package com.msm.eli;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothDevice;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.LinkedHashMap;
import java.util.Map;

@CapacitorPlugin(name = "EliConnectivity", permissions = {
    @Permission(alias = "bluetoothConnect", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
    @Permission(alias = "bluetoothScan", strings = { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT }),
    @Permission(alias = "bluetoothLocation", strings = { Manifest.permission.ACCESS_FINE_LOCATION }),
    @Permission(alias = "wifiScanLocation", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
})
public class EliConnectivityPlugin extends Plugin {
    private final Handler scanHandler = new Handler(Looper.getMainLooper());
    private BroadcastReceiver discoveryReceiver;
    private PluginCall activeScanCall;
    private final Map<String, JSObject> discoveredDevices = new LinkedHashMap<>();
    private boolean receiverRegistered = false;
    private BroadcastReceiver wifiScanReceiver;
    private PluginCall activeWifiScanCall;
    private final Handler wifiScanHandler = new Handler(Looper.getMainLooper());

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
        } catch (SecurityException error) {
            call.reject("مجوز نمایش دستگاه‌های جفت‌شده صادر نشده است.", error);
        } catch (Exception error) {
            call.reject("خواندن دستگاه‌های جفت‌شده ناموفق بود: " + error.getMessage(), error);
        }
    }

    private String safeDeviceName(BluetoothDevice device) {
        try { return device.getName() == null ? "دستگاه بدون نام" : device.getName(); }
        catch (SecurityException error) { return "دستگاه بدون نام"; }
    }

    @PluginMethod
    public void scanDevices(PluginCall call) {
        if (activeScanCall != null) {
            call.reject("اسکن بلوتوث دیگری در حال اجراست؛ کمی صبر کن.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 31) {
            if (getPermissionState("bluetoothScan") != PermissionState.GRANTED) {
                requestPermissionForAlias("bluetoothScan", call, "scanBluetoothPermissionCallback");
                return;
            }
        } else if (getPermissionState("bluetoothLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothLocation", call, "scanBluetoothLocationPermissionCallback");
            return;
        }
        beginBluetoothScan(call);
    }

    @PermissionCallback
    private void scanBluetoothPermissionCallback(PluginCall call) {
        if (getPermissionState("bluetoothScan") != PermissionState.GRANTED) {
            call.reject("برای جست‌وجوی بلوتوث، مجوز اسکن و اتصال لازم است.");
            return;
        }
        beginBluetoothScan(call);
    }

    @PermissionCallback
    private void scanBluetoothLocationPermissionCallback(PluginCall call) {
        if (getPermissionState("bluetoothLocation") != PermissionState.GRANTED) {
            call.reject("در اندروید ۱۱ برای جست‌وجوی بلوتوث، اجازه موقعیت مکانی لازم است.");
            return;
        }
        beginBluetoothScan(call);
    }

    private void beginBluetoothScan(PluginCall call) {
        try {
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter == null) { call.reject("بلوتوث در این دستگاه در دسترس نیست."); return; }
            if (!adapter.isEnabled()) { call.reject("بلوتوث خاموش است؛ ابتدا آن را روشن کن."); return; }
            discoveredDevices.clear();
            activeScanCall = call;
            discoveryReceiver = new BroadcastReceiver() {
                @Override public void onReceive(Context context, Intent intent) {
                    String action = intent.getAction();
                    if (BluetoothDevice.ACTION_FOUND.equals(action)) {
                        BluetoothDevice device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                        if (device != null) {
                            try {
                                JSObject item = new JSObject();
                                item.put("name", safeDeviceName(device));
                                item.put("address", device.getAddress());
                                item.put("type", device.getType());
                                item.put("bondState", device.getBondState());
                                short rssi = intent.getShortExtra(BluetoothDevice.EXTRA_RSSI, Short.MIN_VALUE);
                                if (rssi != Short.MIN_VALUE) item.put("rssi", rssi);
                                discoveredDevices.put(device.getAddress(), item);
                            } catch (SecurityException ignored) { }
                        }
                    } else if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(action)) {
                        finishBluetoothScan(null);
                    }
                }
            };
            IntentFilter filter = new IntentFilter();
            filter.addAction(BluetoothDevice.ACTION_FOUND);
            filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
            ContextCompat.registerReceiver(getContext(), discoveryReceiver, filter, ContextCompat.RECEIVER_EXPORTED);
            receiverRegistered = true;
            if (!adapter.startDiscovery()) {
                finishBluetoothScan("شروع جست‌وجوی بلوتوث توسط اندروید پذیرفته نشد.");
                return;
            }
            scanHandler.postDelayed(() -> finishBluetoothScan(null), 15000);
        } catch (SecurityException error) {
            finishBluetoothScan("مجوز لازم برای اسکن بلوتوث صادر نشده است.");
        } catch (Exception error) {
            finishBluetoothScan("اسکن بلوتوث ناموفق بود: " + error.getMessage());
        }
    }

    private void finishBluetoothScan(String error) {
        scanHandler.removeCallbacksAndMessages(null);
        if (receiverRegistered && discoveryReceiver != null) {
            try { getContext().unregisterReceiver(discoveryReceiver); } catch (Exception ignored) { }
        }
        receiverRegistered = false;
        discoveryReceiver = null;
        PluginCall call = activeScanCall;
        activeScanCall = null;
        if (call == null) return;
        if (error != null) { call.reject(error); return; }
        JSArray devices = new JSArray();
        for (JSObject item : discoveredDevices.values()) devices.put(item);
        JSObject result = new JSObject();
        result.put("devices", devices);
        result.put("count", discoveredDevices.size());
        result.put("available", true);
        result.put("scanWindowMs", 15000);
        call.resolve(result);
    }

    @PluginMethod
    public void pairDevice(PluginCall call) {
        String address = call.getString("address", "").trim();
        if (!address.matches("(?i)^([0-9A-F]{2}:){5}[0-9A-F]{2}$")) {
            call.reject("شناسه دستگاه بلوتوث معتبر نیست.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetoothConnect", call, "pairBluetoothPermissionCallback");
            return;
        }
        beginPairing(call, address);
    }

    @PermissionCallback
    private void pairBluetoothPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetoothConnect") != PermissionState.GRANTED) {
            call.reject("برای جفت‌سازی دستگاه، اجازه بلوتوث لازم است.");
            return;
        }
        beginPairing(call, call.getString("address", "").trim());
    }

    private void beginPairing(PluginCall call, String address) {
        try {
            BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter == null || !adapter.isEnabled()) { call.reject("بلوتوث در دسترس یا روشن نیست."); return; }
            BluetoothDevice device = adapter.getRemoteDevice(address);
            if (device.getBondState() == BluetoothDevice.BOND_BONDED) {
                JSObject result = new JSObject(); result.put("accepted", true); result.put("alreadyPaired", true); result.put("bondState", device.getBondState()); call.resolve(result); return;
            }
            boolean accepted = device.createBond();
            JSObject result = new JSObject();
            result.put("accepted", accepted);
            result.put("systemConfirmationRequired", true);
            result.put("bondState", device.getBondState());
            result.put("message", accepted ? "درخواست جفت‌سازی به اندروید ارسال شد؛ تأیید را در پنجره سیستم انجام بده." : "اندروید درخواست جفت‌سازی را نپذیرفت.");
            call.resolve(result);
        } catch (SecurityException error) {
            call.reject("مجوز جفت‌سازی بلوتوث صادر نشده است.", error);
        } catch (Exception error) {
            call.reject("درخواست جفت‌سازی ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void scanWifiNetworks(PluginCall call) {
        if (activeWifiScanCall != null) {
            call.reject("اسکن وای‌فای دیگری در حال اجراست؛ کمی صبر کن.");
            return;
        }
        if (getPermissionState("wifiScanLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("wifiScanLocation", call, "wifiScanLocationPermissionCallback");
            return;
        }
        beginWifiScan(call);
    }

    @PermissionCallback
    private void wifiScanLocationPermissionCallback(PluginCall call) {
        if (getPermissionState("wifiScanLocation") != PermissionState.GRANTED) {
            call.reject("برای مشاهده شبکه‌های اطراف، اجازه موقعیت مکانی هنگام استفاده لازم است.");
            return;
        }
        beginWifiScan(call);
    }

    private void beginWifiScan(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                Settings.Secure.getInt(getContext().getContentResolver(), Settings.Secure.LOCATION_MODE, 0)
                    == Settings.Secure.LOCATION_MODE_OFF) {
                call.reject("برای اسکن شبکه‌های وای‌فای، سرویس موقعیت مکانی گوشی باید روشن باشد.");
                return;
            }
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) { call.reject("سرویس وای‌فای در این دستگاه در دسترس نیست."); return; }
            if (!wifi.isWifiEnabled()) { call.reject("وای‌فای خاموش است؛ ابتدا آن را روشن کن."); return; }
            activeWifiScanCall = call;
            wifiScanReceiver = new BroadcastReceiver() {
                @Override public void onReceive(Context context, Intent intent) {
                    if (WifiManager.SCAN_RESULTS_AVAILABLE_ACTION.equals(intent.getAction())) {
                        boolean updated = intent.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED, false);
                        finishWifiScan(null, updated);
                    }
                }
            };
            ContextCompat.registerReceiver(getContext(), wifiScanReceiver,
                new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION), ContextCompat.RECEIVER_EXPORTED);
            boolean started = wifi.startScan();
            if (!started) {
                // Android 10+ throttles background scans. Return the OS-provided cached list,
                // clearly marked as cached instead of claiming a fresh scan.
                wifiScanHandler.postDelayed(() -> finishWifiScan(null, false), 1200);
            } else {
                wifiScanHandler.postDelayed(() -> finishWifiScan(null, false), 12000);
            }
        } catch (SecurityException error) {
            finishWifiScan("مجوز یا دسترسی لازم برای اسکن وای‌فای صادر نشده است.", false);
        } catch (Exception error) {
            finishWifiScan("اسکن وای‌فای ناموفق بود: " + error.getMessage(), false);
        }
    }

    private void finishWifiScan(String error, boolean updated) {
        wifiScanHandler.removeCallbacksAndMessages(null);
        if (wifiScanReceiver != null) {
            try { getContext().unregisterReceiver(wifiScanReceiver); } catch (Exception ignored) { }
        }
        wifiScanReceiver = null;
        PluginCall call = activeWifiScanCall;
        activeWifiScanCall = null;
        if (call == null) return;
        if (error != null) { call.reject(error); return; }
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            JSArray networks = new JSArray();
            if (wifi != null) {
                for (android.net.wifi.ScanResult network : wifi.getScanResults()) {
                    if (network == null) continue;
                    JSObject item = new JSObject();
                    item.put("ssid", network.SSID == null || network.SSID.isEmpty() ? "شبکه پنهان" : network.SSID);
                    item.put("bssid", network.BSSID == null ? "" : network.BSSID);
                    item.put("rssi", network.level);
                    item.put("frequencyMhz", network.frequency);
                    item.put("capabilities", network.capabilities == null ? "" : network.capabilities);
                    item.put("secure", network.capabilities != null && !network.capabilities.contains("[ESS]") ||
                        (network.capabilities != null && (network.capabilities.contains("WPA") || network.capabilities.contains("WEP") || network.capabilities.contains("SAE") || network.capabilities.contains("EAP"))));
                    networks.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("networks", networks);
            result.put("count", networks.length());
            result.put("freshResults", updated);
            result.put("scanLimitNotice", "اندروید ممکن است اسکن را محدود کند؛ نتیجه می‌تواند از حافظه قبلی سیستم باشد.");
            call.resolve(result);
        } catch (SecurityException error) {
            call.reject("اندروید اجازه خواندن نتایج اسکن وای‌فای را نداد.", error);
        } catch (Exception error) {
            call.reject("خواندن شبکه‌های وای‌فای ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        try {
            Intent intent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? new Intent(Settings.Panel.ACTION_WIFI) : new Intent(Settings.ACTION_WIFI_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
        } catch (Exception error) {
            try {
                Intent fallback = new Intent(Settings.ACTION_WIFI_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                JSObject result = new JSObject(); result.put("opened", true); result.put("fallback", true); call.resolve(result);
            } catch (Exception fallbackError) { call.reject("بازکردن تنظیمات وای‌فای ممکن نشد.", fallbackError); }
        }
    }

    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject result = new JSObject(); result.put("opened", true); call.resolve(result);
        } catch (Exception error) { call.reject("بازکردن تنظیمات بلوتوث ممکن نشد.", error); }
    }

    @Override
    protected void handleOnDestroy() {
        if (activeScanCall != null) finishBluetoothScan("اسکن با بسته‌شدن صفحه متوقف شد.");
        if (activeWifiScanCall != null) finishWifiScan("اسکن وای‌فای با بسته‌شدن صفحه متوقف شد.", false);
        super.handleOnDestroy();
    }
}
