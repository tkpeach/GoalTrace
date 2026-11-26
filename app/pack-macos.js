import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') throw new Error('请在 macOS 上构建此应用包。');
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = process.execPath;
const dependencyLines = execFileSync('otool', ['-L', runtime], { encoding: 'utf8' }).trim().split('\n').slice(1);
if (dependencyLines.some((line) => !/^\s*(\/System\/Library\/|\/usr\/lib\/)/.test(line))) {
  throw new Error('构建需要自包含的 Node.js 二进制，例如 Node.js 官网或 nvm 安装的版本。');
}
await import('node:sqlite');
const output = join(root, 'dist', 'macos');
mkdirSync(output, { recursive: true });
const stage = mkdtempSync(join(output, '.build-'));
const app = join(stage, 'GoalTrace.app');
const contents = join(app, 'Contents');
const executables = join(contents, 'MacOS');
const workspace = join(contents, 'Resources', 'workspace');
const bundledRuntime = join(contents, 'Resources', 'runtime');
try {
  for (const path of [executables, workspace, join(workspace, 'app'), bundledRuntime]) mkdirSync(path, { recursive: true });
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const sdk = execFileSync('xcrun', ['--show-sdk-path'], { encoding: 'utf8' }).trim();
  const architecture = process.arch === 'x64' ? 'x86_64' : process.arch;
  const iconset = join(stage, 'GoalTrace.iconset');
  execFileSync('xcrun', [
    'swift', '-sdk', sdk, '-module-cache-path', join(stage, 'modules'),
    join(root, 'app/macos/Icon.swift'), iconset
  ], { stdio: 'inherit' });
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(contents, 'Resources', 'GoalTrace.icns')], { stdio: 'inherit' });
  execFileSync('xcrun', [
    'swiftc', '-O', '-sdk', sdk, '-target', architecture + '-apple-macosx14.0',
    '-module-cache-path', join(stage, 'modules'), join(root, 'app/macos/Launcher.swift'),
    '-o', join(executables, 'GoalTrace')
  ], { stdio: 'inherit' });
  cpSync(runtime, join(bundledRuntime, 'node'));
  const license = [join(dirname(dirname(runtime)), 'LICENSE'), join(dirname(dirname(runtime)), 'share/doc/node/LICENSE')]
    .find(existsSync);
  if (!license) throw new Error('无法找到所选 Node.js 运行时的许可证文件。');
  cpSync(license, join(bundledRuntime, 'LICENSE'));
  for (const name of ['cli.js', 'model.js', 'handbooks.js', 'handbook-tool.js', 'input-error.js', 'server.js', 'store.js']) {
    cpSync(join(root, 'app', name), join(workspace, 'app', name));
  }
  cpSync(join(root, 'public'), join(workspace, 'public'), { recursive: true });
  writeFileSync(join(workspace, 'package.json'), '{"type":"module"}\n');
  writeFileSync(join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>GoalTrace</string>
<key>CFBundleIdentifier</key><string>com.goaltrace.desktop</string>
<key>CFBundleName</key><string>GoalTrace</string>
<key>CFBundleIconFile</key><string>GoalTrace.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
`);
  execFileSync('codesign', ['--force', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  const defaultPath = join(output, 'GoalTrace.app');
  const versionedPath = join(output, 'GoalTrace-' + version + '.app');
  const destination = !existsSync(defaultPath) ? defaultPath : !existsSync(versionedPath)
    ? versionedPath
    : join(output, 'GoalTrace-' + version + '-' + Date.now() + '.app');
  renameSync(app, destination);
  console.log(destination);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
