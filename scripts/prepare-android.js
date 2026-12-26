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
  fs.writeFileSync(manifestPath, xml);
}
console.log('Eli web assets prepared for Android.');
