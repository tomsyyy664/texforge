const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Window
  minimize: () => ipcRenderer.send('win-minimize'),
  maximize: () => ipcRenderer.send('win-maximize'),
  close:    () => ipcRenderer.send('win-close'),

  // Dialogs
  openFileDialog:   () => ipcRenderer.invoke('dialog-open-file'),
  openFolderDialog: () => ipcRenderer.invoke('dialog-open-folder'),
  saveFileDialog:   (name) => ipcRenderer.invoke('dialog-save-file', name),

  // File system
  readFile:  (p)       => ipcRenderer.invoke('fs-read-file', p),
  writeFile: (p, c)    => ipcRenderer.invoke('fs-write-file', p, c),
  readDir:   (p)       => ipcRenderer.invoke('fs-read-dir', p),
  renameFile:(p, n)    => ipcRenderer.invoke('fs-rename', p, n),
  deleteFile:(p)       => ipcRenderer.invoke('fs-delete', p),
  createFolder:(p, n)  => ipcRenderer.invoke('fs-mkdir', p, n),
  moveFile:  (s, d)    => ipcRenderer.invoke('fs-move', s, d),
  showInExplorer: (p)  => ipcRenderer.invoke('shell-show', p),
  openPdf:        (p)  => ipcRenderer.invoke('shell-open', p),

  // LaTeX
  checkLatex: ()       => ipcRenderer.invoke('latex-check'),
  compile:    (opts)   => ipcRenderer.invoke('latex-compile', opts),
  cleanAux:   (p)      => ipcRenderer.invoke('latex-clean', p),

  // Settings
  getSettings:  ()  => ipcRenderer.invoke('settings-get'),
  saveSettings: (s) => ipcRenderer.invoke('settings-save', s),

  saveLastWorkspace: (p) => ipcRenderer.invoke('save-last-workspace', p),
  getLastWorkspace:  ()  => ipcRenderer.invoke('get-last-workspace'),

  // Events from main process
  on: (channel, cb) => {
    const allowed = ['compile-log', 'compile-progress', 'window-state'];
    if (allowed.includes(channel)) {
      const handler = (_, ...args) => cb(...args);
      ipcRenderer.on(channel, handler);
      return () => ipcRenderer.removeListener(channel, handler);
    }
  }
});
