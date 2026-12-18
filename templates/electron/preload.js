'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') throw new Error('Listener must be a function');
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('mantis', Object.freeze({
  isMantis: true,
  engine: 'chromium',
  app: Object.freeze({
    info: () => ipcRenderer.invoke('mantis:app:info'),
    getLaunchUrl: () => ipcRenderer.invoke('mantis:app:getLaunchUrl'),
    onOpenUrl: (callback) => subscribe('mantis:open-url', callback),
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
  store: Object.freeze({
    get: (key) => ipcRenderer.invoke('mantis:store:get', key),
    set: (key, value) => ipcRenderer.invoke('mantis:store:set', key, value),
    delete: (key) => ipcRenderer.invoke('mantis:store:delete', key),
    clear: () => ipcRenderer.invoke('mantis:store:clear'),
    keys: () => ipcRenderer.invoke('mantis:store:keys'),
    all: () => ipcRenderer.invoke('mantis:store:all'),
  }),
  updater: Object.freeze({
    check: () => ipcRenderer.invoke('mantis:updater:check'),
    openDownload: () => ipcRenderer.invoke('mantis:updater:openDownload'),
    onAvailable: (callback) => subscribe('mantis:update-available', callback),
  }),
}));
