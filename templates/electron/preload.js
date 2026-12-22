'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') throw new Error('Listener must be a function');
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('caliris', Object.freeze({
  isCaliris: true,
  engine: 'chromium',
  app: Object.freeze({
    info: () => ipcRenderer.invoke('caliris:app:info'),
    getLaunchUrl: () => ipcRenderer.invoke('caliris:app:getLaunchUrl'),
    onOpenUrl: (callback) => subscribe('caliris:open-url', callback),
    getLaunchFile: () => ipcRenderer.invoke('caliris:app:getLaunchFile'),
    onOpenFile: (callback) => subscribe('caliris:open-file', callback),
    getAutoLaunch: () => ipcRenderer.invoke('caliris:app:getAutoLaunch'),
    setAutoLaunch: (enabled) => ipcRenderer.invoke('caliris:app:setAutoLaunch', enabled),
    setBadgeCount: (count) => ipcRenderer.invoke('caliris:app:setBadgeCount', count),
    quit: () => ipcRenderer.invoke('caliris:app:quit'),
  }),
  window: Object.freeze({
    setTitle: (title) => ipcRenderer.invoke('caliris:window:setTitle', title),
    minimize: () => ipcRenderer.invoke('caliris:window:minimize'),
    maximize: () => ipcRenderer.invoke('caliris:window:maximize'),
    unmaximize: () => ipcRenderer.invoke('caliris:window:unmaximize'),
    toggleMaximize: () => ipcRenderer.invoke('caliris:window:toggleMaximize'),
    close: () => ipcRenderer.invoke('caliris:window:close'),
    setFullscreen: (fullscreen) => ipcRenderer.invoke('caliris:window:setFullscreen', fullscreen),
    setProgressBar: (progress) => ipcRenderer.invoke('caliris:window:setProgressBar', progress),
    isMaximized: () => ipcRenderer.invoke('caliris:window:isMaximized'),
    isFocused: () => ipcRenderer.invoke('caliris:window:isFocused'),
    isFullscreen: () => ipcRenderer.invoke('caliris:window:isFullscreen'),
    onFocus: (callback) => subscribe('caliris:window:focus', callback),
    onBlur: (callback) => subscribe('caliris:window:blur', callback),
    onMaximizeChange: (callback) => subscribe('caliris:window:maximize-change', callback),
    startDragging: () => Promise.resolve(),
  }),
  windows: Object.freeze({
    open: (options) => ipcRenderer.invoke('caliris:windows:open', options),
    list: () => ipcRenderer.invoke('caliris:windows:list'),
    focus: (id) => ipcRenderer.invoke('caliris:windows:focus', id),
    close: (id) => ipcRenderer.invoke('caliris:windows:close', id),
    send: (targetId, channel, payload) => ipcRenderer.invoke('caliris:windows:send', targetId, channel, payload),
    onMessage: (callback) => subscribe('caliris:windows:message', callback),
  }),
  dialog: Object.freeze({
    openFile: (options) => ipcRenderer.invoke('caliris:dialog:openFile', options),
    saveFile: (options) => ipcRenderer.invoke('caliris:dialog:saveFile', options),
    message: (options) => ipcRenderer.invoke('caliris:dialog:message', options),
  }),
  clipboard: Object.freeze({
    readText: () => ipcRenderer.invoke('caliris:clipboard:readText'),
    writeText: (text) => ipcRenderer.invoke('caliris:clipboard:writeText', text),
  }),
  shell: Object.freeze({
    openExternal: (url) => ipcRenderer.invoke('caliris:shell:openExternal', url),
  }),
  store: Object.freeze({
    get: (key) => ipcRenderer.invoke('caliris:store:get', key),
    set: (key, value) => ipcRenderer.invoke('caliris:store:set', key, value),
    delete: (key) => ipcRenderer.invoke('caliris:store:delete', key),
    clear: () => ipcRenderer.invoke('caliris:store:clear'),
    keys: () => ipcRenderer.invoke('caliris:store:keys'),
    all: () => ipcRenderer.invoke('caliris:store:all'),
  }),
  secureStore: Object.freeze({
    isAvailable: () => ipcRenderer.invoke('caliris:secureStore:isAvailable'),
    get: (key) => ipcRenderer.invoke('caliris:secureStore:get', key),
    set: (key, value) => ipcRenderer.invoke('caliris:secureStore:set', key, value),
    delete: (key) => ipcRenderer.invoke('caliris:secureStore:delete', key),
    keys: () => ipcRenderer.invoke('caliris:secureStore:keys'),
    clear: () => ipcRenderer.invoke('caliris:secureStore:clear'),
  }),
  db: Object.freeze({
    query: (sql, params, dbName) => ipcRenderer.invoke('caliris:db:query', sql, params, dbName),
    get: (sql, params, dbName) => ipcRenderer.invoke('caliris:db:get', sql, params, dbName),
    run: (sql, params, dbName) => ipcRenderer.invoke('caliris:db:run', sql, params, dbName),
    exec: (sql, dbName) => ipcRenderer.invoke('caliris:db:exec', sql, dbName),
    transaction: (statements, dbName) => ipcRenderer.invoke('caliris:db:transaction', statements, dbName),
    tables: (dbName) => ipcRenderer.invoke('caliris:db:tables', dbName),
    migrate: (migrations, dbName) => ipcRenderer.invoke('caliris:db:migrate', migrations, dbName),
  }),
  menu: Object.freeze({
    set: (items) => ipcRenderer.invoke('caliris:menu:set', items),
    onClick: (callback) => subscribe('caliris:menu:click', callback),
  }),
  theme: Object.freeze({
    get: () => ipcRenderer.invoke('caliris:theme:get'),
    setSource: (source) => ipcRenderer.invoke('caliris:theme:setSource', source),
    onChange: (callback) => subscribe('caliris:theme:change', callback),
  }),
  power: Object.freeze({
    preventDisplaySleep: (enabled) => ipcRenderer.invoke('caliris:power:preventDisplaySleep', enabled),
    onSuspend: (callback) => subscribe('caliris:power:suspend', callback),
    onResume: (callback) => subscribe('caliris:power:resume', callback),
    onLockScreen: (callback) => subscribe('caliris:power:lock', callback),
    onUnlockScreen: (callback) => subscribe('caliris:power:unlock', callback),
  }),
  shortcuts: Object.freeze({
    register: (accelerator, id) => ipcRenderer.invoke('caliris:shortcuts:register', accelerator, id),
    unregister: (accelerator) => ipcRenderer.invoke('caliris:shortcuts:unregister', accelerator),
    unregisterAll: () => ipcRenderer.invoke('caliris:shortcuts:unregisterAll'),
    isRegistered: (accelerator) => ipcRenderer.invoke('caliris:shortcuts:isRegistered', accelerator),
    onTrigger: (callback) => subscribe('caliris:shortcuts:trigger', callback),
  }),
  notifications: Object.freeze({
    isSupported: () => ipcRenderer.invoke('caliris:notifications:isSupported'),
    show: (options) => ipcRenderer.invoke('caliris:notifications:show', options),
    onClick: (callback) => subscribe('caliris:notification-click', callback),
  }),
  fs: Object.freeze({
    userDataPath: () => ipcRenderer.invoke('caliris:fs:userDataPath'),
    exists: (filePath) => ipcRenderer.invoke('caliris:fs:exists', filePath),
    readText: (filePath) => ipcRenderer.invoke('caliris:fs:readText', filePath),
    writeText: (filePath, content) => ipcRenderer.invoke('caliris:fs:writeText', filePath, content),
    readBytes: (filePath) => ipcRenderer.invoke('caliris:fs:readBytes', filePath),
    writeBytes: (filePath, data) => ipcRenderer.invoke('caliris:fs:writeBytes', filePath, data),
    remove: (filePath) => ipcRenderer.invoke('caliris:fs:remove', filePath),
    list: (dirPath) => ipcRenderer.invoke('caliris:fs:list', dirPath),
  }),
  tray: Object.freeze({
    setTooltip: (tooltip) => ipcRenderer.invoke('caliris:tray:setTooltip', tooltip),
    setMenu: (items) => ipcRenderer.invoke('caliris:tray:setMenu', items),
    onClick: (callback) => subscribe('caliris:tray:click', callback),
    onMenuClick: (callback) => subscribe('caliris:tray:menu-click', callback),
  }),
  updater: Object.freeze({
    check: () => ipcRenderer.invoke('caliris:updater:check'),
    download: () => ipcRenderer.invoke('caliris:updater:download'),
    install: () => ipcRenderer.invoke('caliris:updater:install'),
    openDownload: () => ipcRenderer.invoke('caliris:updater:openDownload'),
    onAvailable: (callback) => subscribe('caliris:update-available', callback),
    onNotAvailable: (callback) => subscribe('caliris:updater:not-available', callback),
    onProgress: (callback) => subscribe('caliris:updater:progress', callback),
    onDownloaded: (callback) => subscribe('caliris:updater:downloaded', callback),
    onError: (callback) => subscribe('caliris:updater:error', callback),
  }),
}));
