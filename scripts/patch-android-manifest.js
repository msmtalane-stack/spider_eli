const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const manifest = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) throw new Error('AndroidManifest.xml not found after Capacitor sync.');
let xml = fs.readFileSync(manifest, 'utf8');
const permissions = [
  'android.permission.RECORD_AUDIO',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.WRITE_SETTINGS',
  'android.permission.WAKE_LOCK',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.CHANGE_WIFI_STATE',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.BLUETOOTH',
  'android.permission.BLUETOOTH_ADMIN',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.BLUETOOTH_SCAN'
];
for (const p of permissions) if (!xml.includes('android:name="' + p + '"')) xml = xml.replace('<application', '    <uses-permission android:name="' + p + '" />\n    <application');
const queryVisibility = '    <queries><intent><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent></queries>\n';
if (!xml.includes('<queries>')) xml = xml.replace('<application', queryVisibility + '    <application');
const service = '        <service android:name=".EliWakeWordService" android:enabled="true" android:exported="false" android:stopWithTask="false" android:foregroundServiceType="microphone" />';
if (!xml.includes('android:name=".EliWakeWordService"')) xml = xml.replace('</application>', service + '\n    </application>');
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
  if (!gradle.includes('androidx.biometric:biometric')) {
    if (!gradle.includes('dependencies {')) throw new Error('Android app dependencies block not found.');
    gradle = gradle.replace('dependencies {', ['dependencies {', '    // ELI biometric owner verification', "    implementation 'androidx.biometric:biometric:1.1.0'"].join(String.fromCharCode(10)));
    fs.writeFileSync(appGradle, gradle);
  }
} else {
  throw new Error('Android app build.gradle not found after Capacitor sync.');
}
console.log('ELI Android permissions and accessibility service configured.');
