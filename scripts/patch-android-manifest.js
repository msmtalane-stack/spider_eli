const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const manifest = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) throw new Error('AndroidManifest.xml not found after Capacitor sync.');
let xml = fs.readFileSync(manifest, 'utf8');
const permissions = [
  { name: 'android.permission.RECORD_AUDIO' },
  { name: 'android.permission.MODIFY_AUDIO_SETTINGS' },
  { name: 'android.permission.CAMERA' },
  { name: 'android.permission.CALL_PHONE' },
  { name: 'android.permission.SEND_SMS' },
  // Foreground GPS access for the map and navigation workspace; no background tracking permission.
  { name: 'android.permission.ACCESS_COARSE_LOCATION' },
  { name: 'android.permission.ACCESS_FINE_LOCATION' },
  { name: 'android.permission.POST_NOTIFICATIONS' },
  { name: 'android.permission.FOREGROUND_SERVICE' },
  { name: 'android.permission.FOREGROUND_SERVICE_MICROPHONE' },
  { name: 'android.permission.WRITE_SETTINGS' },
  { name: 'android.permission.ACCESS_NOTIFICATION_POLICY' },
  { name: 'android.permission.ACCESS_WIFI_STATE' },
  { name: 'android.permission.CHANGE_WIFI_STATE' },
  { name: 'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS' },
  { name: 'android.permission.WAKE_LOCK' },
  // Android 12+ requires nearby-device scan and connect runtime permissions.
  { name: 'android.permission.BLUETOOTH_SCAN' },
  { name: 'android.permission.BLUETOOTH_CONNECT' },
  // Legacy Bluetooth permissions are limited to Android 11 and below.
  { name: 'android.permission.BLUETOOTH', maxSdkVersion: 30 },
  { name: 'android.permission.BLUETOOTH_ADMIN', maxSdkVersion: 30 }
];
for (const permission of permissions) {
  const marker = 'android:name="' + permission.name + '"';
  if (!xml.includes(marker)) {
    const maxSdk = permission.maxSdkVersion ? ' android:maxSdkVersion="' + permission.maxSdkVersion + '"' : '';
    const declaration = '    <uses-permission android:name="' + permission.name + '"' + maxSdk + ' />\n';
    if (!xml.includes('<application')) throw new Error('AndroidManifest.xml application tag not found.');
    xml = xml.replace('<application', declaration + '    <application');
  }
}
const queryVisibility = '    <queries><intent><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent></queries>\n';
if (!xml.includes('<queries>')) xml = xml.replace('<application', queryVisibility + '    <application');
const service = '        <service android:name=".EliWakeWordService" android:enabled="true" android:exported="false" android:stopWithTask="false" android:foregroundServiceType="microphone" />';
if (!xml.includes('android:name=".EliWakeWordService"')) xml = xml.replace('</application>', service + '\n    </application>');
const notificationListener = '        <service android:name=".EliNotificationListener" android:label="ELI Notification Access" android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" android:exported="true"><intent-filter><action android:name="android.service.notification.NotificationListenerService" /></intent-filter></service>';
if (!xml.includes('android:name=".EliNotificationListener"')) xml = xml.replace('</application>', notificationListener + '\n    </application>');
const access = '        <service android:name=".EliAccessibilityService" android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE" android:exported="false"><intent-filter><action android:name="android.accessibilityservice.AccessibilityService" /></intent-filter><meta-data android:name="android.accessibilityservice" android:resource="@xml/eli_accessibility_service" /></service>';
if (!xml.includes('android:name=".EliAccessibilityService"')) xml = xml.replace('</application>', access + '\n    </application>');
fs.writeFileSync(manifest, xml);
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
const xmlDir = path.join(res, 'xml');
fs.mkdirSync(xmlDir, { recursive: true });
fs.copyFileSync(path.join(root, 'native', 'android', 'res', 'xml', 'eli_accessibility_service.xml'), path.join(xmlDir, 'eli_accessibility_service.xml'));
const valuesDir = path.join(res, 'values');
fs.mkdirSync(valuesDir, { recursive: true });
const stringsFile = path.join(valuesDir, 'strings.xml');
let strings = fs.existsSync(stringsFile) ? fs.readFileSync(stringsFile, 'utf8') : '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n';
if (!strings.includes('eli_accessibility_description')) strings = strings.replace('</resources>', '    <string name="eli_accessibility_description">سرویس اختیاری ELI برای اجرای فرمان‌های مجاز و درخواستی کاربر در رابط گوشی؛ محتوا فقط هنگام اجرای فرمان خوانده می‌شود.</string>\n</resources>');
fs.writeFileSync(stringsFile, strings);
const appGradle = path.join(root, 'android', 'app', 'build.gradle');
if (fs.existsSync(appGradle)) {
  let gradle = fs.readFileSync(appGradle, 'utf8');
  if (!gradle.includes('dependencies {')) throw new Error('Android app dependencies block not found.');
  const additions = [];
  if (!gradle.includes('androidx.biometric:biometric')) {
    additions.push('    // ELI biometric owner verification');
    additions.push("    implementation 'androidx.biometric:biometric:1.1.0'");
  }
  if (!gradle.includes('androidx.work:work-runtime')) {
    additions.push('    // Persistent 15-minute quota recovery checks');
    additions.push("    implementation 'androidx.work:work-runtime:2.10.1'");
  }
  if (!gradle.includes('com.alphacephei:vosk-android')) {
    additions.push('    // Continuous offline Persian speech recognition');
    additions.push("    implementation 'com.alphacephei:vosk-android:0.3.75'");
  }
  if (additions.length) {
    gradle = gradle.replace('dependencies {', ['dependencies {', ...additions].join(String.fromCharCode(10)));
    fs.writeFileSync(appGradle, gradle);
  }
} else {
  throw new Error('Android app build.gradle not found after Capacitor sync.');
}
console.log('ELI Android permissions and accessibility service configured.');
