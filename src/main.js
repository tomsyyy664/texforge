const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');


const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');
const os = require('os');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: '#0a0010',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      devTools: false
    },
    show: false
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.on('preload-error', (e, preloadPath, err) => { console.error('[PRELOAD ERROR]', preloadPath, err.message); });
  mainWindow.webContents.on('did-finish-load', () => { console.log('[OK] index.html cargado'); });

  mainWindow.on('maximize', () => mainWindow.webContents.send('window-state', 'maximized'));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window-state', 'normal'));
}

app.whenReady().then(() => {
  createWindow();
  setTimeout(() => cleanDownloadsFolder(), 2000);
});

function cleanDownloadsFolder() {
  try {
    const dirs = [path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'Desktop')];
    dirs.forEach(dir => {
      if (!fs.existsSync(dir)) return;
      fs.readdirSync(dir).forEach(file => {
        if (/^texforge_\d+/.test(file)) {
          try { fs.unlinkSync(path.join(dir, file)); } catch (_) {}
        }
      });
    });
  } catch (_) {}
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ─── WINDOW CONTROLS ──────────────────────────────────────────────────────────
ipcMain.on('win-minimize', () => mainWindow && mainWindow.minimize());
ipcMain.on('win-maximize', () => mainWindow && (mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize()));
ipcMain.on('win-close', () => mainWindow && mainWindow.close());

// ─── DIALOGS ──────────────────────────────────────────────────────────────────
ipcMain.handle('dialog-open-file', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    filters: [{ name: 'LaTeX', extensions: ['tex', 'bib', 'sty', 'cls'] }, { name: 'Todos', extensions: ['*'] }],
    properties: ['openFile', 'multiSelections']
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('dialog-open-folder', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('dialog-save-file', async (_, defaultName) => {
  const r = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName || 'documento.tex',
    filters: [{ name: 'LaTeX', extensions: ['tex'] }]
  });
  return r.canceled ? null : r.filePath;
});

// ─── FILE SYSTEM ──────────────────────────────────────────────────────────────
ipcMain.handle('fs-read-file', async (_, filePath) => {
  try { return { ok: true, content: fs.readFileSync(filePath, 'utf8') }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('fs-write-file', async (_, filePath, content) => {
  try { fs.writeFileSync(filePath, content, 'utf8'); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('fs-read-dir', async (_, dirPath) => {
  try {
    const items = fs.readdirSync(dirPath, { withFileTypes: true });
    return items
      .filter(i => !i.name.startsWith('.'))
      .map(i => ({ name: i.name, isDir: i.isDirectory(), path: path.join(dirPath, i.name) }))
      .sort((a, b) => b.isDir - a.isDir || a.name.localeCompare(b.name));
  } catch (e) { return []; }
});

ipcMain.handle('fs-rename', async (_, oldPath, newName) => {
  const newPath = path.join(path.dirname(oldPath), newName);
  try { fs.renameSync(oldPath, newPath); return { ok: true, newPath }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('fs-delete', async (_, filePath) => {
  try {
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) fs.rmSync(filePath, { recursive: true, force: true });
    else fs.unlinkSync(filePath);
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('fs-mkdir', async (_, parentPath, name) => {
  const newPath = path.join(parentPath, name);
  try { fs.mkdirSync(newPath, { recursive: true }); return { ok: true, newPath }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('fs-move', async (_, srcPath, destDir) => {
  const destPath = path.join(destDir, path.basename(srcPath));
  try { fs.renameSync(srcPath, destPath); return { ok: true, destPath }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('shell-show', async (_, filePath) => {
  shell.showItemInFolder(filePath);
});

ipcMain.handle('shell-open', async (_, filePath) => {
  await shell.openPath(filePath);
});

// ─── LATEX ────────────────────────────────────────────────────────────────────
function getMiKTeXPaths() {
  const home = os.homedir();
  return [
    path.join(home, 'AppData', 'Local', 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'),
    path.join(home, 'AppData', 'Local', 'Programs', 'MiKTeX', 'miktex', 'bin'),
    path.join(home, 'AppData', 'Local', 'MiKTeX', 'miktex', 'bin', 'x64'),
    path.join(home, 'AppData', 'Local', 'MiKTeX', 'miktex', 'bin'),
    'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64',
    'C:\\Program Files\\MiKTeX\\miktex\\bin',
    'C:\\Program Files (x86)\\MiKTeX\\miktex\\bin\\x64',
    'C:\\Program Files (x86)\\MiKTeX\\miktex\\bin',
    '/usr/bin', '/usr/local/bin', '/opt/homebrew/bin'
  ];
}

function buildEnv() {
  const extra = getMiKTeXPaths().join(path.delimiter);
  return { ...process.env, PATH: extra + path.delimiter + (process.env.PATH || '') };
}

async function findEngine(engine) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  for (const dir of getMiKTeXPaths()) {
    const full = path.join(dir, engine + ext);
    if (fs.existsSync(full)) return full;
  }
  return new Promise(resolve => {
    const cmd = process.platform === 'win32' ? `where ${engine}` : `which ${engine}`;
    exec(cmd, { env: buildEnv() }, (err, stdout) => {
      if (err || !stdout.trim()) resolve(null);
      else resolve(stdout.trim().split(/\r?\n/)[0].trim());
    });
  });
}

ipcMain.handle('latex-check', async () => {
  const engines = ['pdflatex', 'xelatex', 'lualatex'];
  const results = {};
  for (const e of engines) results[e] = !!(await findEngine(e));
  return results;
});

ipcMain.handle('latex-compile', async (_, { filePath, engine = 'pdflatex', passes = 2 }) => {
  const enginePath = await findEngine(engine);
  if (!enginePath) {
    return { ok: false, error: `No se encontró ${engine}. Comprueba que MiKTeX está instalado.` };
  }
  const dir = path.dirname(filePath);
  const file = path.basename(filePath);
  const args = ['-interaction=nonstopmode', '-halt-on-error', '-synctex=1', file];
  let lastResult;
  for (let i = 0; i < passes; i++) {
    lastResult = await runProcess(enginePath, args, dir);
    if (mainWindow) mainWindow.webContents.send('compile-progress', { pass: i + 1, total: passes });
    if (lastResult.code !== 0 && i === 0) break;
  }
  const pdfPath = path.join(dir, file.replace(/\.tex$/, '.pdf'));
  const pdfExists = fs.existsSync(pdfPath);
  const fullLog = lastResult.stdout + lastResult.stderr;
  return { ok: pdfExists, pdfPath: pdfExists ? pdfPath : null, log: fullLog, errors: parseErrors(fullLog), warnings: parseWarnings(fullLog) };
});

ipcMain.handle('clean-temp-files', async (_, dirPath) => {
  try {
    const items = fs.readdirSync(dirPath);
    let cleaned = 0;
    for (const item of items) {
      if (/^texforge_\d+/.test(item)) {
        try { fs.unlinkSync(path.join(dirPath, item)); cleaned++; } catch (_) {}
      }
    }
    return { ok: true, cleaned };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('latex-clean', async (_, filePath) => {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath, '.tex');
  const exts = ['.aux', '.log', '.out', '.toc', '.lof', '.lot', '.bbl', '.blg', '.synctex.gz', '.fls', '.fdb_latexmk'];
  let cleaned = 0;
  for (const ext of exts) {
    const f = path.join(dir, base + ext);
    if (fs.existsSync(f)) { try { fs.unlinkSync(f); cleaned++; } catch (_) {} }
  }
  return { ok: true, cleaned };
});

function runProcess(cmd, args, cwd) {
  return new Promise(resolve => {
    let stdout = '', stderr = '';
    const proc = spawn(cmd, args, { cwd, env: buildEnv() });
    proc.stdout.on('data', d => { const t = d.toString(); stdout += t; if (mainWindow) mainWindow.webContents.send('compile-log', t); });
    proc.stderr.on('data', d => { stderr += d.toString(); });
    proc.on('close', code => resolve({ code, stdout, stderr }));
    proc.on('error', e => resolve({ code: -1, stdout, stderr: e.message }));
  });
}

function parseErrors(log) {
  const errors = [];
  const lines = log.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^! (.+)/);
    if (m) {
      const lineMatch = lines.slice(i, i + 5).join('').match(/l\.(\d+)/);
      errors.push({ message: m[1], line: lineMatch ? parseInt(lineMatch[1]) : null });
    }
  }
  return errors;
}

function parseWarnings(log) {
  const warnings = [];
  const re = /Warning.*?:(.+)/g;
  let m;
  while ((m = re.exec(log)) !== null) warnings.push(m[1].trim().substring(0, 120));
  return warnings.slice(0, 10);
}

// ─── SETTINGS ─────────────────────────────────────────────────────────────────
const settingsPath = path.join(app.getPath('userData'), 'texforge-settings.json');
const defaultSettings = { accentColor: '#ff00aa', fontSize: 12, tabSize: 2, wordWrap: false, autoSave: true, autoSaveDelay: 2000, compilEngine: 'pdflatex', fileColors: {} };

ipcMain.handle('save-last-workspace', (_, dirPath) => {
  try {
    const p = path.join(app.getPath('userData'), 'last-workspace.txt');
    fs.writeFileSync(p, dirPath, 'utf8');
    return { ok: true };
  } catch (e) { return { ok: false }; }
});

ipcMain.handle('get-last-workspace', () => {
  try {
    const p = path.join(app.getPath('userData'), 'last-workspace.txt');
    if (!fs.existsSync(p)) return null;
    const dir = fs.readFileSync(p, 'utf8').trim();
    return fs.existsSync(dir) ? dir : null;
  } catch (e) { return null; }
});

ipcMain.handle('settings-get', () => {
  try { return { ...defaultSettings, ...JSON.parse(fs.readFileSync(settingsPath, 'utf8')) }; }
  catch { return defaultSettings; }
});

ipcMain.handle('settings-save', (_, s) => {
  try { fs.writeFileSync(settingsPath, JSON.stringify(s, null, 2)); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});
