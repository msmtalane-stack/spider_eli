const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const assets = [
  'index.html',
  'eli-echo-geometry.js',
  'eli-echo-spatial.js',
  'eli-command-normalizer.js',
  'eli-gps-navigation.js',
  'app.js',
  'style.css',
  'rock3d.js',
  'eli3d.js',
  'eli-capabilities.js',
  'eli-evolution.js',
  'eli-learning.js',
  'eli-situation-engine.js',
  'eli-device-brain.js',
  'eli-intelligence.js',
  'eli-network.js',
  'eli-task-memory.js',
  'eli-learning-engine.js',
  'eli-environment-map.js',
  'eli-guardian.js',
  'eli-execution.js',
  'eli-mission-orchestrator.js',
  'eli-mission-planner.js',
  'eli-screen-agent.js',
  'eli-echo-calibration.js',
  'manifest.webmanifest',
  'icon.svg',
  'sw.js',
  'eli_hologram_talking.gif'
];

for (const name of assets) {
  const source = path.join(root, name);
  if (!fs.existsSync(source)) {
    throw new Error('Required ELI Android asset is missing: ' + name);
  }
  fs.copyFileSync(source, path.join(out, name));
}

const nativeSource = path.join(root, 'native', 'android', 'com', 'msm', 'eli');
const nativeTarget = path.join(root, 'android', 'app', 'src', 'main', 'java', 'com', 'msm', 'eli');
fs.mkdirSync(nativeTarget, { recursive: true });
for (const name of ['MainActivity.java', 'EliWakeWordPlugin.java', 'EliBiometricPlugin.java', 'EliWakeWordService.java', 'EliConnectivityPlugin.java', 'EliDeviceControlPlugin.java', 'EliAccessibilityService.java', 'EliNotificationListener.java', 'EliVoskModelManager.java']) {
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
    'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.ACCESS_WIFI_STATE',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.BLUETOOTH_CONNECT',
    'android.permission.VIBRATE'
  ];
  const launcherQueries = '    <queries><intent><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent></queries>\n';
  if (!xml.includes('<queries>')) xml = xml.replace('<application', launcherQueries + '    <application');
  const additions = permissions
    .filter(permission => !xml.includes('name="' + permission + '"'))
    .map(permission => '    <uses-permission android:name="' + permission + '" />')
    .join('\n');
  if (additions) xml = xml.replace('<application', additions + '\n    <application');
  xml = xml.replace(/android:label="[^"]*"/, 'android:label="ELI"');
  const serviceDeclaration = [
    '        <service',
    '            android:name=".EliWakeWordService"',
    '            android:enabled="true"',
    '            android:exported="false"',
    '            android:stopWithTask="false"',
    '            android:foregroundServiceType="microphone" />'
  ].join('\n');
  const notificationListener = '        <service android:name=".EliNotificationListener" android:label="ELI Notification Access" android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" android:exported="true"><intent-filter><action android:name="android.service.notification.NotificationListenerService" /></intent-filter></service>';
  if (!xml.includes('android:name=".EliNotificationListener"')) {
    xml = xml.replace('</application>', notificationListener + '\n    </application>');
  }
  if (!xml.includes('android:name=".EliWakeWordService"')) {
    xml = xml.replace('</application>', serviceDeclaration + '\n    </application>');
  }
  fs.writeFileSync(manifestPath, xml);
}
console.log('Eli web assets prepared for Android.');
