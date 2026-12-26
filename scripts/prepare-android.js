const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const assets = [
  'index.html',
  'app.js',
  'style.css',
  'rock3d.js',
  'eli3d.js',
  'manifest.webmanifest',
  'sw.js',
  'eli_hologram_talking.gif'
];

for (const name of assets) {
  const source = path.join(root, name);
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(out, name));
}

const nativeSource = path.join(root, 'native', 'android', 'com', 'msm', 'eli');
const nativeTarget = path.join(root, 'android', 'app', 'src', 'main', 'java', 'com', 'msm', 'eli');
fs.mkdirSync(nativeTarget, { recursive: true });
for (const name of ['MainActivity.java', 'EliWakeWordPlugin.java', 'EliBiometricPlugin.java', 'EliWakeWordService.java', 'EliConnectivityPlugin.java', 'EliDeviceControlPlugin.java', 'EliAccessibilityService.java']) {
  const source = path.join(nativeSource, name);
  if (!fs.existsSync(source)) throw new Error('Missing native Android source: ' + name);
  fs.copyFileSync(source, path.join(nativeTarget, name));
}
\nconst nativeResXml = path.join(root, 'native', 'android', 'res', 'xml');
const androidResXml = path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml');
fs.mkdirSync(androidResXml, { recursive: true });
const accessibilityConfig = path.join(nativeResXml, 'eli_accessibility_service.xml');
if (!fs.existsSync(accessibilityConfig)) throw new Error('Missing ELI accessibility service configuration.');
fs.copyFileSync(accessibilityConfig, path.join(androidResXml, 'eli_accessibility_service.xml'));

const valuesDir = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values');
fs.mkdirSync(valuesDir, { recursive: true });
const stringsPath = path.join(valuesDir, 'strings.xml');
let stringsXml = fs.existsSync(stringsPath)
  ? fs.readFileSync(stringsPath, 'utf8')
  : '<?xml version="1.0" encoding="utf-8"?>\\n<resources>\\n</resources>\\n';
if (!stringsXml.includes('name="eli_accessibility_description"')) {
  stringsXml = stringsXml.replace('</resources>',
    '    <string name="eli_accessibility_description">ELI uses accessibility only when you enable it, to follow your spoken commands and interact with visible controls on your device.</string>\\n</resources>');
}
fs.writeFileSync(stringsPath, stringsXml);

const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  const permissions = [
    'android.permission.INTERNET',
    'android.permission.CAMERA',
    'android.permission.RECORD_AUDIO',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.ACCESS_WIFI_STATE',
    'android.permission.CHANGE_WIFI_STATE',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.BLUETOOTH_CONNECT',
    'android.permission.BLUETOOTH_SCAN',
    'android.permission.BLUETOOTH',
    'android.permission.BLUETOOTH_ADMIN',
    'android.permission.VIBRATE'
  ];
  const launcherQueries = [
    '    <queries>',
    '        <intent>',
    '            <action android:name="android.intent.action.MAIN" />',
    '            <category android:name="android.intent.category.LAUNCHER" />',
    '        </intent>',
    '    </queries>'
  ].join('\\n');
  if (!xml.includes('<queries>')) xml = xml.replace('<application', launcherQueries + '\\n    <application');
  const additions = permissions
    .filter(permission => !xml.includes('name="' + permission + '"'))
    .map(permission => '    <uses-permission android:name="' + permission + '" />')
    .join('\n');
  if (additions) xml = xml.replace('<application', additions + '\n    <application');
  xml = xml.replace(
    '<uses-permission android:name="android.permission.BLUETOOTH" />',
    '<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />'
  );
  xml = xml.replace(
    '<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" />',
    '<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />'
  );
  xml = xml.replace(/android:label="[^"]*"/, 'android:label="ELI"');
  const serviceDeclaration = [
    '        <service',
    '            android:name=".EliWakeWordService"',
    '            android:enabled="true"',
    '            android:exported="false"',
    '            android:stopWithTask="false"',
    '            android:foregroundServiceType="microphone" />'
  ].join('\n');
  if (!xml.includes('android:name=".EliWakeWordService"')) {
    xml = xml.replace('</application>', serviceDeclaration + '\n    </application>');
  }
  const accessibilityServiceDeclaration = [
    '        <service',
    '            android:name=".EliAccessibilityService"',
    '            android:label="ELI کنترل صوتی"',
    '            android:description="@string/eli_accessibility_description"',
    '            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"',
    '            android:exported="true">',
    '            <intent-filter>',
    '                <action android:name="android.accessibilityservice.AccessibilityService" />',
    '            </intent-filter>',
    '            <meta-data android:name="android.accessibilityservice" android:resource="@xml/eli_accessibility_service" />',
    '        </service>'
  ].join('\n');
  if (!xml.includes('android:name=".EliAccessibilityService"')) {
    xml = xml.replace('</application>', accessibilityServiceDeclaration + '\n    </application>');
  }
  fs.writeFileSync(manifestPath, xml);
}
console.log('Eli web assets prepared for Android.');
