export type Unsubscribe = () => void;

export interface MantisAppInfo {
  name: string;
  version: string;
  platform: NodeJS.Platform;
  arch: string;
}

export interface MantisOpenDialogOptions {
  title?: string;
  properties?: Array<'openFile' | 'openDirectory' | 'multiSelections' | 'showHiddenFiles'>;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface MantisOpenDialogResult {
  canceled: boolean;
  filePaths: string[];
}

export interface MantisSaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface MantisSaveDialogResult {
  canceled: boolean;
  filePath?: string;
}

export interface MantisMessageBoxOptions {
  type?: 'none' | 'info' | 'error' | 'question' | 'warning';
  title?: string;
  message: string;
  detail?: string;
  buttons?: string[];
}

export interface MantisMessageBoxResult {
  response: number;
  checkboxChecked: boolean;
}

export interface MantisNotificationOptions {
  id?: string;
  title?: string;
  body?: string;
  subtitle?: string;
  silent?: boolean;
}

export interface MantisNotificationResult {
  shown: boolean;
  id: string | null;
}

export interface MantisFsEntry {
  name: string;
  isDirectory: boolean;
  size: number;
}

export interface MantisUpdateInfo {
  configured: boolean;
  available: boolean;
  inAppSupported?: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string | null;
  notes?: string;
}

export interface MantisUpdateProgress {
  percent: number;
  bytesPerSecond: number;
  transferred: number;
  total: number;
}

export interface MantisWindowOpenOptions {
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

export interface MantisWindowSummary {
  id: string;
  title: string;
  focused: boolean;
}

export interface MantisDbRunResult {
  changes: number;
  lastInsertRowid: number | string;
}

export interface MantisDbStatement {
  sql: string;
  params?: unknown[] | Record<string, unknown>;
}

export interface MantisDbMigration {
  version: number;
  sql: string;
  name?: string;
}

export interface MantisDbMigrateResult {
  previousVersion: number;
  currentVersion: number;
  applied: number[];
}

export interface MantisFileAssociation {
  ext: string | string[];
  name?: string;
  role?: 'Editor' | 'Viewer' | 'Shell' | 'None';
}

export interface MantisMenuItem {
  id?: string;
  label?: string;
  type?: 'normal' | 'separator' | 'checkbox' | 'radio' | 'submenu';
  role?: string;
  accelerator?: string;
  enabled?: boolean;
  checked?: boolean;
  action?: 'quit' | 'reload' | 'devtools' | 'toggleFullscreen' | 'minimize' | 'close' | 'event';
  submenu?: MantisMenuItem[];
}

export interface MantisThemeState {
  shouldUseDarkColors: boolean;
  themeSource: 'system' | 'light' | 'dark';
}

export interface MantisShortcutEvent {
  accelerator: string;
  id: string;
}

export interface MantisTrayMenuItem {
  type?: 'normal' | 'separator' | 'checkbox' | 'radio' | 'submenu';
  label?: string;
  action?: 'toggle' | 'show' | 'hide' | 'quit' | 'event';
  id?: string;
  accelerator?: string;
  enabled?: boolean;
  checked?: boolean;
  submenu?: MantisTrayMenuItem[];
}

export interface MantisConfig {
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
  fileAssociations?: MantisFileAssociation[];
  menu?: MantisMenuItem[];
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
    menu?: MantisTrayMenuItem[];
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

export declare function defineConfig(config: MantisConfig): MantisConfig;

export interface MantisBridge {
  readonly isMantis: true;
  readonly engine: 'chromium';
  readonly app: {
    info(): Promise<MantisAppInfo>;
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
    open(options?: MantisWindowOpenOptions): Promise<{ id: string; title: string }>;
    list(): Promise<MantisWindowSummary[]>;
    focus(id: string): Promise<boolean>;
    close(id: string): Promise<boolean>;
    send(targetId: string, channel: string, payload?: unknown): Promise<boolean>;
    onMessage(callback: (msg: { fromId: string; channel: string; payload: unknown }) => void): Unsubscribe;
  };
  readonly dialog: {
    openFile(options?: MantisOpenDialogOptions): Promise<MantisOpenDialogResult>;
    saveFile(options?: MantisSaveDialogOptions): Promise<MantisSaveDialogResult>;
    message(options: MantisMessageBoxOptions): Promise<MantisMessageBoxResult>;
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
    run(sql: string, params?: unknown[] | Record<string, unknown>, dbName?: string): Promise<MantisDbRunResult>;
    exec(sql: string, dbName?: string): Promise<boolean>;
    transaction(statements: MantisDbStatement[], dbName?: string): Promise<MantisDbRunResult[]>;
    tables(dbName?: string): Promise<string[]>;
    migrate(migrations: MantisDbMigration[], dbName?: string): Promise<MantisDbMigrateResult>;
  };
  readonly menu: {
    set(items: MantisMenuItem[]): Promise<boolean>;
    onClick(callback: (payload: { id: string; label: string; checked?: boolean }) => void): Unsubscribe;
  };
  readonly theme: {
    get(): Promise<MantisThemeState>;
    setSource(source: 'system' | 'light' | 'dark'): Promise<MantisThemeState>;
    onChange(callback: (state: MantisThemeState) => void): Unsubscribe;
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
    onTrigger(callback: (event: MantisShortcutEvent) => void): Unsubscribe;
  };
  readonly notifications: {
    isSupported(): Promise<boolean>;
    show(options: MantisNotificationOptions): Promise<MantisNotificationResult>;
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
    list(dirPath?: string): Promise<MantisFsEntry[]>;
  };
  readonly tray: {
    setTooltip(tooltip: string): Promise<boolean>;
    setMenu(items: MantisTrayMenuItem[]): Promise<boolean>;
    onClick(callback: (payload: Record<string, never>) => void): Unsubscribe;
    onMenuClick(callback: (payload: { id: string; label: string }) => void): Unsubscribe;
  };
  readonly updater: {
    check(): Promise<MantisUpdateInfo>;
    download(): Promise<boolean>;
    install(): Promise<boolean>;
    openDownload(): Promise<boolean>;
    onAvailable(callback: (info: MantisUpdateInfo) => void): Unsubscribe;
    onNotAvailable(callback: (info: MantisUpdateInfo) => void): Unsubscribe;
    onProgress(callback: (progress: MantisUpdateProgress) => void): Unsubscribe;
    onDownloaded(callback: (info: { version: string; notes: string }) => void): Unsubscribe;
    onError(callback: (err: { message: string }) => void): Unsubscribe;
  };
}

declare global {
  interface Window {
    mantis?: MantisBridge;
  }
}

export {};
