// Edit Tools for DaVinci Resolve Studio: Electron main process. Opens the panel window and offers
// a folder picker and "keep on top" to the panel. Node is enabled in the panel (compatibility mode,
// see Resolve's CompatibleSamplePlugin), because Footage Sync and Interview Enhance need fs and
// child_process.
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('path');

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 380,
    height: 780,
    minWidth: 320,
    useContentSize: true,
    title: 'Edit Tools',
    backgroundColor: '#0D0D0D',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  win.setMenu(null);
  win.on('close', () => app.quit());
  win.loadFile('index.html');
}

ipcMain.handle('pick-folder', async (e, start) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Projektordner wählen (mit 02_Footage / 03_Audio / 04_Graphics)',
    defaultPath: start || undefined,
    properties: ['openDirectory'],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('set-on-top', (e, on) => {
  if (win) win.setAlwaysOnTop(!!on, 'floating');
  return !!on;
});

ipcMain.handle('devtools', () => { if (win) win.webContents.openDevTools({ mode: 'detach' }); });

app.on('ready', createWindow);
app.on('window-all-closed', () => app.quit());
