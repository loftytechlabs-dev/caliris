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

export interface MantisBridge {
  readonly isMantis: true;
  readonly engine: 'chromium';
  readonly app: {
    info(): Promise<MantisAppInfo>;
    getLaunchUrl(): Promise<string | null>;
    onOpenUrl(callback: (url: string) => void): Unsubscribe;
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
