import { app, BrowserWindow, dialog, Menu, session } from 'electron';
import { startWorkspace } from './server.js';

let activeWorkspace;
let window;

async function chooseWorkspace() {
  const choice = await dialog.showMessageBox({
    type: 'question', title: 'GoalTrace', message: '选择个人工作区',
    detail: '工作内容存放在你选择的数据文件中。', buttons: ['打开工作区', '新建工作区', '退出'], cancelId: 2
  });
  if (choice.response === 0) {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'], filters: [{ name: 'GoalTrace 工作区', extensions: ['goaltrace'] }]
    });
    return result.filePaths[0];
  }
  if (choice.response === 1) {
    const result = await dialog.showSaveDialog({
      defaultPath: '个人工作区.goaltrace', filters: [{ name: 'GoalTrace 工作区', extensions: ['goaltrace'] }]
    });
    return result.filePath;
  }
}

async function openWindow() {
  const explicitPath = process.argv.find((arg) => arg.startsWith('--workspace='));
  const filename = explicitPath ? explicitPath.slice('--workspace='.length) : await chooseWorkspace();
  if (!filename) {
    app.quit();
    return;
  }
  activeWorkspace = await startWorkspace({ filename });
  const localSession = session.fromPartition('goaltrace-workspace');
  localSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  window = new BrowserWindow({
    width: 1260, height: 850, minWidth: 420, minHeight: 550, show: false, title: 'GoalTrace',
    webPreferences: { session: localSession, sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== activeWorkspace.address) event.preventDefault();
  });
  window.once('ready-to-show', () => window.show());
  await window.loadURL(activeWorkspace.address);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), { role: 'editMenu' }
    ]));
    return openWindow();
  }).catch(() => {
    dialog.showErrorBox('GoalTrace', '无法启动。请确认工作区文件可读写。');
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { activeWorkspace?.close().catch(() => {}); });
}
