'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mantis', Object.freeze({
  isMantis: true,
  engine: 'chromium',
  app: Object.freeze({
    info: () => ipcRenderer.invoke('mantis:app:info'),
    quit: () => ipcRenderer.invoke('mantis:app:quit'),
  }),
  window: Object.freeze({
    setTitle: (title) => ipcRenderer.invoke('mantis:window:setTitle', title),
    minimize: () => ipcRenderer.invoke('mantis:window:minimize'),
    maximize: () => ipcRenderer.invoke('mantis:window:maximize'),
    unmaximize: () => ipcRenderer.invoke('mantis:window:unmaximize'),
    toggleMaximize: () => ipcRenderer.invoke('mantis:window:toggleMaximize'),
    close: () => ipcRenderer.invoke('mantis:window:close'),
    setFullscreen: (fullscreen) => ipcRenderer.invoke('mantis:window:setFullscreen', fullscreen),
    startDragging: () => Promise.resolve(),
  }),
  dialog: Object.freeze({
    openFile: (options) => ipcRenderer.invoke('mantis:dialog:openFile', options),
    saveFile: (options) => ipcRenderer.invoke('mantis:dialog:saveFile', options),
    message: (options) => ipcRenderer.invoke('mantis:dialog:message', options),
  }),
  clipboard: Object.freeze({
    readText: () => ipcRenderer.invoke('mantis:clipboard:readText'),
    writeText: (text) => ipcRenderer.invoke('mantis:clipboard:writeText', text),
  }),
  shell: Object.freeze({
    openExternal: (url) => ipcRenderer.invoke('mantis:shell:openExternal', url),
  }),
}));
