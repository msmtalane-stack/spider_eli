const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const manifest = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifest)) {
  console.log('Capacitor Android project already exists.');
  process.exit(0);
}
if (fs.existsSync(path.join(root, 'android'))) {
  throw new Error('The android folder exists but is incomplete. Back it up, then remove the incomplete folder and rerun this command.');
}
const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const result = spawnSync(command, ['cap', 'add', 'android'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32'
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
if (!fs.existsSync(manifest)) throw new Error('Capacitor did not generate AndroidManifest.xml.');
console.log('Capacitor Android project created.');
