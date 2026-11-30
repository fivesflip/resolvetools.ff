// Edit Tools for DaVinci Resolve Studio: Electron main process.
// Resolve can't dock third-party panels, so the panel behaves like a palette instead: a frameless,
// always-on-top window that is either a small round button (collapsed) or the full panel, and is
// only visible while Resolve (or the panel itself) is the frontmost app. Footage Sync keeps running
// in both states. Node is enabled in the panel (compatibility mode, see Resolve's
// CompatibleSamplePlugin), because Footage Sync and Interview Enhance need fs and child_process.
const { app, BrowserWindow, Menu, dialog, ipcMain, screen } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

// Developer machines: a local file ".debug" (not in the repo) opens Chrome DevTools remote debugging,
// so the panel can be driven and tested from outside (http://localhost:9229).
if (fs.existsSync(path.join(__dirname, '.debug'))) app.commandLine.appendSwitch('remote-debugging-port', process.env.EDITTOOLS_DEBUG_PORT || '9229');

const MINI = 52;                         // collapsed: round button, px
const FULL = { width: 380, height: 780 };
let win = null;
let state = { collapsed: false, x: null, y: null, width: FULL.width, height: FULL.height };
const stateFile = () => path.join(app.getPath('userData'), 'window.json');

function loadState() {
  try { Object.assign(state, JSON.parse(fs.readFileSync(stateFile(), 'utf8'))); } catch (e) {}
}
function saveState() {
  try { fs.writeFileSync(stateFile(), JSON.stringify(state)); } catch (e) {}
}

// Keeps a rectangle on a visible display (a monitor may have been unplugged).
function onScreen(b) {
  const area = screen.getDisplayMatching(b).workArea;
  return {
    x: Math.min(Math.max(b.x, area.x), area.x + area.width - b.width),
    y: Math.min(Math.max(b.y, area.y), area.y + area.height - b.height),
    width: b.width, height: b.height,
  };
}

// Collapsing and expanding keep the corner nearest to the screen edge in place, so the button sits
// where the panel's corner was and the panel opens towards the middle of the screen.
function setCollapsed(collapsed) {
  if (!win) return;
  const b = win.getBounds();
  if (!state.collapsed) { state.width = b.width; state.height = b.height; }
  const area = screen.getDisplayMatching(b).workArea;
  const right = b.x + b.width / 2 > area.x + area.width / 2;
  const bottom = b.y + b.height / 2 > area.y + area.height / 2;
  const size = collapsed ? { width: MINI, height: MINI } : { width: state.width, height: state.height };
  const next = onScreen({
    x: right ? b.x + b.width - size.width : b.x,
    y: bottom ? b.y + b.height - size.height : b.y,
    ...size,
  });
  state.collapsed = collapsed;
  win.setResizable(!collapsed);
  win.setBounds(next);
  state.x = next.x; state.y = next.y;
  saveState();
}

function createWindow() {
  loadState();
  const area = screen.getPrimaryDisplay().workArea;
  const size = state.collapsed ? { width: MINI, height: MINI } : { width: state.width, height: state.height };
  const b = onScreen({
    x: state.x ?? area.x + area.width - size.width - 24,
    y: state.y ?? area.y + 80,
    ...size,
  });
  win = new BrowserWindow({
    ...b,
    minWidth: MINI, minHeight: MINI,
    frame: false,
    transparent: true,
    hasShadow: true,
    resizable: !state.collapsed,
    fullscreenable: false,
    alwaysOnTop: true,
    type: 'panel',
    title: 'Edit Tools',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.on('moved', () => { const p = win.getBounds(); state.x = p.x; state.y = p.y; saveState(); });
  win.on('resized', () => { if (!state.collapsed) { const p = win.getBounds(); state.width = p.width; state.height = p.height; saveState(); } });
  win.on('close', () => app.quit());
  win.loadFile('index.html');
  if (app.dock) app.dock.hide();   // no second Dock icon: the panel belongs to Resolve
  followResolve();
}

// Shows the palette only while Resolve or the panel itself is the frontmost app.
// lsappinfo ships with macOS and needs no Accessibility or Automation permission.
function lsapp(args) {
  return new Promise(resolve => execFile('lsappinfo', args, { timeout: 2000 }, (err, out) => resolve(err ? '' : String(out))));
}
async function frontApp() {
  const asn = (await lsapp(['front'])).trim();
  if (!asn) return null;
  const info = await lsapp(['info', '-only', 'name', '-only', 'pid', asn]);
  const pid = +((/pid\s*=\s*(\d+)/.exec(info) || [])[1] || 0);
  const name = (/"([^"]+)"/.exec(info) || [])[1] || '';
  return pid || name ? { pid, name } : null;
}
let followTimer = null;
function followResolve() {
  clearInterval(followTimer);
  followTimer = setInterval(async () => {
    if (!win) return;
    const front = await frontApp();
    if (!front) return;                        // couldn't tell: leave it as it is
    const show = front.pid === process.pid || /DaVinci Resolve/.test(front.name);
    if (show && !win.isVisible()) win.showInactive();
    else if (!show && win.isVisible()) win.hide();
  }, 800);
}

ipcMain.handle('set-collapsed', (e, collapsed) => { setCollapsed(!!collapsed); return state.collapsed; });
ipcMain.handle('get-collapsed', () => state.collapsed);
ipcMain.handle('move-by', (e, dx, dy) => {
  if (!win) return;
  const b = win.getBounds();
  win.setPosition(Math.round(b.x + dx), Math.round(b.y + dy));
});

ipcMain.handle('pick-folder', async (e, start) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Projektordner wählen (mit 02_Footage / 03_Audio / 04_Graphics)',
    defaultPath: start || undefined,
    properties: ['openDirectory'],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('devtools', () => { if (win) win.webContents.openDevTools({ mode: 'detach' }); });

app.on('ready', () => {
  // Only an Edit menu (copy/paste in the fields). Electron's default menu has Reload (Cmd+R), and
  // reloading the panel hangs the bridge to Resolve.
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }]));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
