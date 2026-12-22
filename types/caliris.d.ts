export type Unsubscribe = () => void;

export interface CalirisAppInfo {
  name: string;
  version: string;
  platform: NodeJS.Platform;
  arch: string;
}

export interface CalirisOpenDialogOptions {
  title?: string;
  properties?: Array<'openFile' | 'openDirectory' | 'multiSelections' | 'showHiddenFiles'>;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface CalirisOpenDialogResult {
  canceled: boolean;
  filePaths: string[];
}

export interface CalirisSaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface CalirisSaveDialogResult {
  canceled: boolean;
  filePath?: string;
}

export interface CalirisMessageBoxOptions {
  type?: 'none' | 'info' | 'error' | 'question' | 'warning';
  title?: string;
  message: string;
  detail?: string;
  buttons?: string[];
}

export interface CalirisMessageBoxResult {
  response: number;
  checkboxChecked: boolean;
}

export interface CalirisNotificationOptions {
  id?: string;
  title?: string;
  body?: string;
  subtitle?: string;
  silent?: boolean;
}

export interface CalirisNotificationResult {
  shown: boolean;
  id: string | null;
}

export interface CalirisFsEntry {
  name: string;
  isDirectory: boolean;
  size: number;
}

export interface CalirisUpdateInfo {
  configured: boolean;
  available: boolean;
  inAppSupported?: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string | null;
  notes?: string;
}

export interface CalirisUpdateProgress {
  percent: number;
  bytesPerSecond: number;
  transferred: number;
  total: number;
}

export interface CalirisWindowOpenOptions {
  id?: string;
  path?: string;
  url?: string;
  title?: string;
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  resizable?: boolean;
  frame?: boolean;
  modal?: boolean;
  parent?: boolean;
  backgroundColor?: string;
}

export interface CalirisWindowSummary {
  id: string;
  title: string;
  focused: boolean;
}

export interface CalirisDbRunResult {
  changes: number;
  lastInsertRowid: number | string;
}

export interface CalirisDbStatement {
  sql: string;
  params?: unknown[] | Record<string, unknown>;
}

export interface CalirisDbMigration {
  version: number;
  sql: string;
  name?: string;
}

export interface CalirisDbMigrateResult {
  previousVersion: number;
  currentVersion: number;
  applied: number[];
}

export interface CalirisFileAssociation {
  ext: string | string[];
  name?: string;
  role?: 'Editor' | 'Viewer' | 'Shell' | 'None';
}

export interface CalirisMenuItem {
  id?: string;
  label?: string;
  type?: 'normal' | 'separator' | 'checkbox' | 'radio' | 'submenu';
  role?: string;
  accelerator?: string;
  enabled?: boolean;
  checked?: boolean;
  action?: 'quit' | 'reload' | 'devtools' | 'toggleFullscreen' | 'minimize' | 'close' | 'event';
  submenu?: CalirisMenuItem[];
}

export interface CalirisThemeState {
  shouldUseDarkColors: boolean;
  themeSource: 'system' | 'light' | 'dark';
}

export interface CalirisShortcutEvent {
  accelerator: string;
  id: string;
}

export interface CalirisTrayMenuItem {
  type?: 'normal' | 'separator' | 'checkbox' | 'radio' | 'submenu';
  label?: string;
  action?: 'toggle' | 'show' | 'hide' | 'quit' | 'event';
  id?: string;
  accelerator?: string;
  enabled?: boolean;
  checked?: boolean;
  submenu?: CalirisTrayMenuItem[];
}

export interface CalirisConfig {
  $schema?: string;
  name?: string;
  version?: string;
  identifier?: string;
  icon?: string;
  frontendDist?: string;
  buildCommand?: string[];
  devCommand?: string[];
  devUrl?: string;
  singleInstance?: boolean;
  protocol?: string;
  fileAssociations?: CalirisFileAssociation[];
  menu?: CalirisMenuItem[];
  db?: {
    name?: string;
    migrationsDir?: string;
  };
  installer?: boolean;
  allowedOrigins?: string[];
  splash?: boolean | {
    title?: string;
    message?: string;
    backgroundColor?: string;
    color?: string;
    delayMs?: number;
  };
  tray?: boolean | {
    icon?: string;
    tooltip?: string;
    hideOnClose?: boolean;
    menu?: CalirisTrayMenuItem[];
  };
  updater?: {
    github?: string;
    url?: string;
    autoCheck?: boolean;
    autoDownload?: boolean;
    autoInstallOnAppQuit?: boolean;
  };
  window?: {
    title?: string;
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
    maxWidth?: number;
    maxHeight?: number;
    resizable?: boolean;
    fullscreen?: boolean;
    decorations?: boolean;
    center?: boolean;
    alwaysOnTop?: boolean;
    rememberState?: boolean;
    backgroundColor?: string;
    titleBarStyle?: 'default' | 'hidden' | 'hiddenInset' | 'customButtonsOnHover';
    titleBarOverlay?: boolean | { color?: string; symbolColor?: string; height?: number };
    vibrancy?: string;
    backgroundMaterial?: 'auto' | 'none' | 'mica' | 'acrylic' | 'tabbed';
  };
  backend?: false | {
    entry?: string;
    command?: string | string[];
    assets?: string[];
    bundle?: boolean;
    format?: 'cjs' | 'esm';
    port?: number;
    watch?: boolean;
    auth?: boolean;
  };
  locales?: '*' | string[];
  signing?: boolean | {
    enabled?: boolean;
    identity?: string;
    entitlements?: string;
    hardenedRuntime?: boolean;
  };
  allowPopups?: boolean;
  permissions?: string[];
  electron?: {
    main?: string;
    preload?: string;
  };
}

export declare function defineConfig(config: CalirisConfig): CalirisConfig;

export interface CalirisBridge {
  readonly isCaliris: true;
  readonly engine: 'chromium';
  readonly app: {
    info(): Promise<CalirisAppInfo>;
    getLaunchUrl(): Promise<string | null>;
    onOpenUrl(callback: (url: string) => void): Unsubscribe;
    getLaunchFile(): Promise<string | null>;
    onOpenFile(callback: (filePath: string) => void): Unsubscribe;
    getAutoLaunch(): Promise<boolean>;
    setAutoLaunch(enabled: boolean): Promise<boolean>;
    setBadgeCount(count: number): Promise<boolean>;
    quit(): Promise<void>;
  };
  readonly window: {
    setTitle(title: string): Promise<void>;
    minimize(): Promise<void>;
    maximize(): Promise<void>;
    unmaximize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    close(): Promise<void>;
    setFullscreen(fullscreen: boolean): Promise<void>;
    isMaximized(): Promise<boolean>;
    isFocused(): Promise<boolean>;
    isFullscreen(): Promise<boolean>;
    setProgressBar(progress: number): Promise<boolean>;
    onFocus(callback: (payload: { focused: boolean }) => void): Unsubscribe;
    onBlur(callback: (payload: { focused: boolean }) => void): Unsubscribe;
    onMaximizeChange(callback: (payload: { maximized: boolean }) => void): Unsubscribe;
    startDragging(): Promise<void>;
  };
  readonly windows: {
    open(options?: CalirisWindowOpenOptions): Promise<{ id: string; title: string }>;
    list(): Promise<CalirisWindowSummary[]>;
    focus(id: string): Promise<boolean>;
    close(id: string): Promise<boolean>;
    send(targetId: string, channel: string, payload?: unknown): Promise<boolean>;
    onMessage(callback: (msg: { fromId: string; channel: string; payload: unknown }) => void): Unsubscribe;
  };
  readonly dialog: {
    openFile(options?: CalirisOpenDialogOptions): Promise<CalirisOpenDialogResult>;
    saveFile(options?: CalirisSaveDialogOptions): Promise<CalirisSaveDialogResult>;
    message(options: CalirisMessageBoxOptions): Promise<CalirisMessageBoxResult>;
  };
  readonly clipboard: {
    readText(): Promise<string>;
    writeText(text: string): Promise<void>;
  };
  readonly shell: {
    openExternal(url: string): Promise<void>;
  };
  readonly store: {
    get<T = unknown>(key: string): Promise<T | null>;
    set(key: string, value: unknown): Promise<boolean>;
    delete(key: string): Promise<boolean>;
    clear(): Promise<boolean>;
    keys(): Promise<string[]>;
    all(): Promise<Record<string, unknown>>;
  };
  readonly secureStore: {
    isAvailable(): Promise<boolean>;
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<boolean>;
    delete(key: string): Promise<boolean>;
    keys(): Promise<string[]>;
    clear(): Promise<boolean>;
  };
  readonly db: {
    query<T = Record<string, unknown>>(sql: string, params?: unknown[] | Record<string, unknown>, dbName?: string): Promise<T[]>;
    get<T = Record<string, unknown>>(sql: string, params?: unknown[] | Record<string, unknown>, dbName?: string): Promise<T | null>;
    run(sql: string, params?: unknown[] | Record<string, unknown>, dbName?: string): Promise<CalirisDbRunResult>;
    exec(sql: string, dbName?: string): Promise<boolean>;
    transaction(statements: CalirisDbStatement[], dbName?: string): Promise<CalirisDbRunResult[]>;
    tables(dbName?: string): Promise<string[]>;
    migrate(migrations: CalirisDbMigration[], dbName?: string): Promise<CalirisDbMigrateResult>;
  };
  readonly menu: {
    set(items: CalirisMenuItem[]): Promise<boolean>;
    onClick(callback: (payload: { id: string; label: string; checked?: boolean }) => void): Unsubscribe;
  };
  readonly theme: {
    get(): Promise<CalirisThemeState>;
    setSource(source: 'system' | 'light' | 'dark'): Promise<CalirisThemeState>;
    onChange(callback: (state: CalirisThemeState) => void): Unsubscribe;
  };
  readonly power: {
    preventDisplaySleep(enabled: boolean): Promise<boolean>;
    onSuspend(callback: () => void): Unsubscribe;
    onResume(callback: () => void): Unsubscribe;
    onLockScreen(callback: () => void): Unsubscribe;
    onUnlockScreen(callback: () => void): Unsubscribe;
  };
  readonly shortcuts: {
    register(accelerator: string, id?: string): Promise<boolean>;
    unregister(accelerator: string): Promise<boolean>;
    unregisterAll(): Promise<boolean>;
    isRegistered(accelerator: string): Promise<boolean>;
    onTrigger(callback: (event: CalirisShortcutEvent) => void): Unsubscribe;
  };
  readonly notifications: {
    isSupported(): Promise<boolean>;
    show(options: CalirisNotificationOptions): Promise<CalirisNotificationResult>;
    onClick(callback: (payload: { id: string }) => void): Unsubscribe;
  };
  readonly fs: {
    userDataPath(): Promise<string>;
    exists(filePath: string): Promise<boolean>;
    readText(filePath: string): Promise<string>;
    writeText(filePath: string, content: string): Promise<boolean>;
    readBytes(filePath: string): Promise<Uint8Array>;
    writeBytes(filePath: string, data: Uint8Array | ArrayBuffer | number[]): Promise<boolean>;
    remove(filePath: string): Promise<boolean>;
    list(dirPath?: string): Promise<CalirisFsEntry[]>;
  };
  readonly tray: {
    setTooltip(tooltip: string): Promise<boolean>;
    setMenu(items: CalirisTrayMenuItem[]): Promise<boolean>;
    onClick(callback: (payload: Record<string, never>) => void): Unsubscribe;
    onMenuClick(callback: (payload: { id: string; label: string }) => void): Unsubscribe;
  };
  readonly updater: {
    check(): Promise<CalirisUpdateInfo>;
    download(): Promise<boolean>;
    install(): Promise<boolean>;
    openDownload(): Promise<boolean>;
    onAvailable(callback: (info: CalirisUpdateInfo) => void): Unsubscribe;
    onNotAvailable(callback: (info: CalirisUpdateInfo) => void): Unsubscribe;
    onProgress(callback: (progress: CalirisUpdateProgress) => void): Unsubscribe;
    onDownloaded(callback: (info: { version: string; notes: string }) => void): Unsubscribe;
    onError(callback: (err: { message: string }) => void): Unsubscribe;
  };
}

declare global {
  interface Window {
    caliris?: CalirisBridge;
  }
}

export {};
