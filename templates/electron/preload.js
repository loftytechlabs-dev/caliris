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
    isMaximized: () => ipcRenderer.invoke('mantis:window:isMaximized'),
    isFocused: () => ipcRenderer.invoke('mantis:window:isFocused'),
    isFullscreen: () => ipcRenderer.invoke('mantis:window:isFullscreen'),
    onFocus: (callback) => subscribe('mantis:window:focus', callback),
    onBlur: (callback) => subscribe('mantis:window:blur', callback),
    onMaximizeChange: (callback) => subscribe('mantis:window:maximize-change', callback),
    startDragging: () => Promise.resolve(),
  }),
  windows: Object.freeze({
    open: (options) => ipcRenderer.invoke('mantis:windows:open', options),
    list: () => ipcRenderer.invoke('mantis:windows:list'),
    focus: (id) => ipcRenderer.invoke('mantis:windows:focus', id),
    close: (id) => ipcRenderer.invoke('mantis:windows:close', id),
    send: (targetId, channel, payload) => ipcRenderer.invoke('mantis:windows:send', targetId, channel, payload),
    onMessage: (callback) => subscribe('mantis:windows:message', callback),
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
  notifications: Object.freeze({
    isSupported: () => ipcRenderer.invoke('mantis:notifications:isSupported'),
    show: (options) => ipcRenderer.invoke('mantis:notifications:show', options),
    onClick: (callback) => subscribe('mantis:notification-click', callback),
  }),
  fs: Object.freeze({
    userDataPath: () => ipcRenderer.invoke('mantis:fs:userDataPath'),
    exists: (filePath) => ipcRenderer.invoke('mantis:fs:exists', filePath),
    readText: (filePath) => ipcRenderer.invoke('mantis:fs:readText', filePath),
    writeText: (filePath, content) => ipcRenderer.invoke('mantis:fs:writeText', filePath, content),
    readBytes: (filePath) => ipcRenderer.invoke('mantis:fs:readBytes', filePath),
    writeBytes: (filePath, data) => ipcRenderer.invoke('mantis:fs:writeBytes', filePath, data),
    remove: (filePath) => ipcRenderer.invoke('mantis:fs:remove', filePath),
    list: (dirPath) => ipcRenderer.invoke('mantis:fs:list', dirPath),
  }),
  tray: Object.freeze({
    setTooltip: (tooltip) => ipcRenderer.invoke('mantis:tray:setTooltip', tooltip),
    onClick: (callback) => subscribe('mantis:tray:click', callback),
    onMenuClick: (callback) => subscribe('mantis:tray:menu-click', callback),
  }),
  updater: Object.freeze({
    check: () => ipcRenderer.invoke('mantis:updater:check'),
    download: () => ipcRenderer.invoke('mantis:updater:download'),
    install: () => ipcRenderer.invoke('mantis:updater:install'),
    openDownload: () => ipcRenderer.invoke('mantis:updater:openDownload'),
    onAvailable: (callback) => subscribe('mantis:update-available', callback),
    onNotAvailable: (callback) => subscribe('mantis:updater:not-available', callback),
    onProgress: (callback) => subscribe('mantis:updater:progress', callback),
    onDownloaded: (callback) => subscribe('mantis:updater:downloaded', callback),
    onError: (callback) => subscribe('mantis:updater:error', callback),
  }),
}));
