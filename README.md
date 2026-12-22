<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/assets/caliris-logo.png" alt="Caliris logo" width="140" />
</p>

<h1 align="center">Caliris</h1>

<p align="center">
  <strong>Zero-boilerplate CLI to turn any web or full-stack Node.js project into a Chromium desktop app — with live mobile LAN/QR preview.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/npm/v/caliris?style=flat-square&color=3ddc97" alt="npm version" />
  <img src="https://img.shields.io/badge/Node.js-22.12%2B-3ddc97?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.12+" />
  <img src="https://img.shields.io/badge/Electron-45.8.2-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45.8.2" />
  <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-1f2937?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/Tests-31%20passing-3ddc97?style=flat-square" alt="31 passing tests" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

Caliris packages plain HTML/CSS/JS, frontend frameworks (React, Vue, Vite, SvelteKit, Remix, Astro, Next.js), and full-stack Node.js apps (Express, Fastify, Koa, Hono, `node:sqlite`) into hardened Chromium desktop apps **without writing `main.js`, `preload.js`, IPC boilerplate, or `electron-builder` configs**. You only need **Node.js 22.12+**.

<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/assets/screenshots/caliris-notes-desktop.png" alt="Caliris Notes running as a desktop app" width="880" />
</p>

---

## Live Preview: Desktop + Phone in One CLI

Run your app in a Chromium desktop window, or forward it to your phone over Wi-Fi with a QR code, remote phone logs, and live reload — no native mobile SDK required during web development.

<table>
  <tr>
    <td width="56%" valign="top">
      <p align="center"><strong><code>caliris mobile</code> — LAN Port Forwarding &amp; QR</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/assets/screenshots/cli-mobile-qr.png" alt="caliris mobile terminal QR output" />
    </td>
    <td width="44%" valign="top">
      <p align="center"><strong>Phone View (Responsive + Mobile Bridge)</strong></p>
      <p align="center">
        <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/assets/screenshots/caliris-notes-mobile.png" alt="Caliris Notes on mobile viewport" width="290" />
      </p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/assets/screenshots/cli-doctor-build.png" alt="caliris doctor and caliris build CLI output" width="860" />
</p>

---

## Quick Start

### Install

```sh
npm install -g caliris
```

*(Or run directly with `npx caliris <command>`, or from GitHub via `npm install -g github:loftytechlabs-dev/caliris`.)*

### Run, Preview on Phone, or Package

```sh
# 1. Run any web or Node project as a live Chromium desktop app
caliris dev ./my-app

# 2. Test the same app live on your phone (prints LAN URL + QR code + streams phone logs)
caliris mobile ./my-app
caliris dev ./my-app --mobile        # Desktop window + phone forwarding together

# 3. Package a production desktop app (+ OS installer)
caliris build ./my-app --installer
```

---

## How Caliris Works

```mermaid
flowchart LR
  P["Your Web / Full-Stack Project"] --> C{"Caliris CLI"}
  C -->|"Static / Vite / Next / Astro"| S["app://caliris/ inside app.asar<br/>(Persistent localStorage & IndexedDB)"]
  C -->|"Node / Python / Binary Sidecar"| B["esbuild or Sidecar + Native Addons<br/>(app.asar.unpacked/backend)"]
  B -->|"Localhost + Auth Token"| G["127.0.0.1:$PORT + caliris-guard.cjs<br/>($PORT env + backend.log)"]
  C -->|"caliris mobile / --mobile"| M["0.0.0.0:4173 + QR + /__caliris Dashboard<br/>(WS/HMR Proxy + Live Phone Logs)"]
  S --> W["Fused & Hardened BrowserWindow<br/>(window.caliris: db, secureStore, fs, shortcuts)"]
  G --> W
```

---

## Benchmarks

Measured cleanly after a full cache wipe (with prebuilt Electron binary cached locally and default `locales: ["en"]` pruning + `@electron/fuses` enabled) on **macOS (`x64`)**, **Intel Core i7-9750H (2.60 GHz)**, **16 GB RAM**, **Node v25.9.0**, **Electron 45.8.2**:

| Target | Stack | Build Time | `.app` Size (`du -sh`) | Installer / Backend Bundle | Cold → Warm Launch |
|---|---|---:|---:|---|---:|
| [examples/plain](examples/plain) | Static HTML/CSS/JS | `5.94s` | `259M` | — (`app.asar` + `app://caliris`) | `5.10s` → `1.07s` |
| [examples/react-vite](examples/react-vite) | React 19 + Vite 7 | `6.65s` | `260M` | — (includes `844ms` `vite build`) | `4.32s` → `0.92s` |
| [examples/express](examples/express) | Express 5 server | `4.91s` | `261M` | `caliris-server.cjs`: `1.14 MB` (vs `3.9M` `node_modules`) | `4.19s` → `1.08s` |
| [examples/notes](examples/notes) | Full-stack Notes + DMG | `15.40s` | `261M` | `.dmg`: `132.4 MB`; `caliris-server.cjs`: `1.15 MB` (vs `3.9M` `node_modules`) | `4.59s` → `0.89s` |
| `caliris create --template python` | Python HTTP Sidecar (`backend.command`) | `4.80s` | `259M` | `python3 server.py --port $PORT` | `5.00s` → `1.30s` |

- **Runtime & Storage Benchmarks (inside Electron 45):**
  - **Built-in SQLite (`window.caliris.db`, `node:sqlite` + WAL):** `500`-row parameterized `transaction()` in **`7.4ms`**; `100`-row parameterized `query()` over IPC in **`134.3ms`**.
  - **Encrypted Keychain (`window.caliris.secureStore`, `safeStorage`):** encrypt + persist + decrypt roundtrip in **`68.3ms`**.
- **Size & Security Highlights:**
  - **Locale pruning** trims unused `.lproj`/`.pak` locales by default (`locales: ["en"]`), keeping packaged macOS `.app` bundles at `259–261M` and `.dmg` installers at `132.4 MB`.
  - **Backend bundling** compacts Express dependencies from `3.9M` `node_modules` into a single `1.14–1.15 MB` `caliris-server.cjs` while unpacking native `.node` addons in `app.asar.unpacked/backend`.
  - **Security fuses (`@electron/fuses`):** Verified on every built `.app` — `EnableCookieEncryption`, `EnableEmbeddedAsarIntegrityValidation`, and `OnlyLoadAppFromAsar` enabled; `EnableNodeOptionsEnvironmentVariable` and `EnableNodeCliInspectArguments` disabled; `RunAsNode` disabled for frontend-only and sidecar apps (enabled only for Node `backend.entry` workers).
  - **Automated verification:** **31/31 unit/CLI tests** (`npm test` in `~3.8s`) + packaged smoke tests across all examples (`scripts/ci-smoke.cjs`) pass.

---

## Commands

```sh
caliris create <dir> [--template plain|react-vite|express-sqlite|python] [--force]
                                                # Scaffold a starter app (TS/JSON config, Express/SQLite, or Python)
caliris dev [dir] [--url <url>] [--devtools] [--mobile] [--port <port>] [--tunnel] [--no-desktop]
                                                # Run live Chromium desktop dev mode (+ optional phone LAN forwarding & /__caliris dashboard)
caliris mobile [dir] [--port <port>] [--tunnel] [--url <url>] [--desktop]
                                                # Forward the app over LAN with QR code to view on your phone
caliris build [dir] [--out <dir>] [--platform <os>] [--arch <arch>] [--installer]
                                                # Package desktop app into ./caliris-dist/
caliris preview [dir] [--out <dir>] [--rebuild]  # Launch the built desktop app (builds first if missing)
caliris prepare [dir]                            # Generate app shell in .caliris/generated without packaging
caliris eject [dir] [--out <dir>] [--force]      # Export standalone Electron project into ./caliris-ejected/
caliris init [dir] [--force]                     # Scaffold caliris.config.json (and caliris-env.d.ts for TS)
caliris doctor [dir]                             # Check Node, Electron runtime, config, icons, and addons
caliris setup                                    # Verify / pre-download the prebuilt Chromium runtime
caliris init-ci [dir]                            # Create .github/workflows/caliris-release.yml for all 3 OSes
```

- `--platform`: `darwin` (`macos`), `win32` (`windows`), or `linux`
- `--arch`: `x64`, `arm64`, `ia32`, `armv7l`, or `universal` (macOS only)
- `--tunnel`: opens an off-LAN HTTPS tunnel via `cloudflared` or `ngrok` if installed, printing a second QR code in the terminal

---

## Supported Stacks & Databases

- **Plain HTML/CSS/JS:** Only `index.html` is required (no `package.json` needed). Served from a fixed `app://caliris/` origin inside `app.asar` so `localStorage`, `IndexedDB`, and cookies persist across launches. See [examples/plain](examples/plain).
- **Frontend Frameworks:** Auto-detects Vite, React, Vue, SvelteKit, Remix, React Router (`:5173`), Astro (`:4321`), and Next.js (`:3000`); any other bundler works via `buildCommand`, `devCommand`, and `frontendDist`. See [examples/react-vite](examples/react-vite).
- **Full-Stack Node.js:** Auto-detects **Express**, **Fastify**, **Koa**, **Hono**, and **Next.js `output: "standalone"`**, or any custom Node server via `backend.entry` (CJS, ESM with top-level `await`, or TypeScript). Supports hybrid frontend dev server + Node backend in `caliris dev` and `caliris mobile` (auto-switching `backend.port` if busy). See [examples/express](examples/express) and [examples/notes](examples/notes).
- **Non-Node Backends / Sidecars (Python, Go, Rust, Binaries):** Run any non-Node server via `backend.command` (e.g. `["python3", "server.py", "--port", "$PORT"]`). Caliris injects `$PORT`, `$HOST`, and `CALIRIS_AUTH_TOKEN`, logs stdout/stderr, auto-reloads on file changes in `caliris dev`, and proxies through `caliris mobile`.
- **Databases:**
  - **Built-in Zero-Config SQLite (`window.caliris.db`):** Powered directly by Electron 45's built-in `node:sqlite` (`DatabaseSync`) with WAL mode, foreign keys, and parameterized queries/transactions stored in `userData/caliris-databases/*.db` — zero native builds, zero Express required, works even across OS builds.
  - **Backend SQL & Remote DBs:** `node:sqlite`, `better-sqlite3`, `@libsql/client`, `pg`, `mysql2`, `mongodb`, Prisma, or Drizzle work cleanly in Node/sidecar backends.
  - **Encrypted Secrets (`window.caliris.secureStore`):** OS keychain / DPAPI / libsecret encrypted secret storage backed by Electron `safeStorage`.

### Current Limitations
- **Cross-OS native addons & installers:** Packaging with `--platform`/`--arch` works across OSes for pure-JS apps, while native `.node` addons and OS-native installers (`.dmg` on macOS, NSIS `.exe` on Windows, `.deb` on Linux) require building on the matching target OS. Use `caliris init-ci` to build all three via GitHub Actions. When building installers with `updater` configured, Caliris also generates `latest-mac.yml`, `latest.yml`, or `latest-linux.yml` with SHA-512 checksums.
- **Verification status:** Built and runtime-tested on **macOS (`x64`)**; Windows NSIS and Linux `.deb`/headless runtime behavior are wired in CI ([.github/workflows/build-examples.yml](.github/workflows/build-examples.yml)) and need matrix verification ([RELEASE.md](RELEASE.md)).
- **Not yet supported:** Bundled external DB server daemons (Postgres/MySQL/MongoDB) and multiple simultaneous backend processes.

---

## Caliris vs Raw Electron

| Area | Raw Electron | Caliris |
|---|---|---|
| **Setup** | Maintain `main.js`, `preload.js`, IPC channels, icon converters, `electron-builder` configs | Zero boilerplate; optional `caliris.config.json` (`caliris init`) |
| **Static Apps** | `file://` quirks or custom HTTP server | Built-in `app://caliris/` protocol + SPA fallback + Range streaming |
| **Node Backends** | Manual bundling, port picking, `ELECTRON_RUN_AS_NODE=1`, log rotation, localhost auth | Auto-bundled CJS/ESM + unpacked `.node` addons + `caliris-guard.cjs` + `backend.log` + splash |
| **Desktop APIs** | Write every bridge from scratch | Ready-to-use `window.caliris` + [types/caliris.d.ts](types/caliris.d.ts) + window state persistence |
| **Phone Testing** | Manual IP/proxy setup | `caliris mobile` LAN/QR forwarding + WebSocket HMR proxy + phone log streaming |
| **Escape Hatch** | Full low-level control | `electron.main` / `electron.preload` hooks + `caliris eject` when you want raw Electron |

---

## Desktop Bridge (`window.caliris`)

Every Caliris app runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`, Electron security fuses (`EnableCookieEncryption`, `EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false`), default-deny web/device permissions (opt-in via `permissions`), origin-checked IPC restricted to your app's own local origin, and a navigation guard locked to your app origin plus any configured `allowedOrigins` (with optional sandboxed `allowPopups: true` for OAuth flows). External links open in the user's default browser. Window size/position is remembered across launches (`window-state.json`), native right-click context menus are wired automatically, and macOS configures standard `appMenu`, `editMenu`, and `windowMenu` entries.

TypeScript declarations and `defineConfig` typing are included at [types/caliris.d.ts](types/caliris.d.ts) (`caliris/types`) for both `window.caliris` and `caliris.config.ts` (Caliris supports `.json`, `.ts`, `.mts`, `.mjs`, `.cjs`, and `.js` config files).

- **App, Auto-Launch & File Associations (`window.caliris.app`):** `info()`, `getLaunchUrl()`, `onOpenUrl(cb)`, `getLaunchFile()`, `onOpenFile(cb)`, `getAutoLaunch()`, `setAutoLaunch(bool)`, `setBadgeCount(n)`, `quit()` *(files opened via OS "Open With" are automatically granted scoped `window.caliris.fs` read/write access)*
- **Application Menu (`window.caliris.menu`):** `set(items)`, `onClick(cb)` *(configurable in `caliris.config` or dynamically at runtime)*
- **Theme Sync (`window.caliris.theme`):** `get()`, `setSource('system'|'light'|'dark')`, `onChange(cb)` *(synced with Electron `nativeTheme`)*
- **Power & Sleep (`window.caliris.power`):** `preventDisplaySleep(bool)`, `onSuspend(cb)`, `onResume(cb)`, `onLockScreen(cb)`, `onUnlockScreen(cb)`
- **Window (`window.caliris.window`):** `setTitle(title)`, `minimize()`, `maximize()`, `unmaximize()`, `toggleMaximize()`, `close()`, `setFullscreen(bool)`, `isMaximized()`, `isFocused()`, `isFullscreen()`, `setProgressBar(progress)`, `onFocus(cb)`, `onBlur(cb)`, `onMaximizeChange(cb)` *(for frameless window dragging in Chromium, use CSS `-webkit-app-region: drag`; `startDragging()` is kept as a compatibility no-op)*
- **Multi-Window (`window.caliris.windows`):** `open(options)`, `list()`, `focus(id)`, `close(id)`, `send(targetId, channel, payload)`, `onMessage(cb)` *(shares `window.caliris` across same-origin secondary windows and supports `'main'`, `<id>`, or `'all'` messaging)*
- **SQLite Database (`window.caliris.db`):** `exec(sql, dbName?)`, `query(sql, params?, dbName?)`, `get(sql, params?, dbName?)`, `run(sql, params?, dbName?)`, `transaction(statements, dbName?)`, `tables(dbName?)`, `migrate(migrations, dbName?)` *(powered by Electron 45 `node:sqlite`, WAL mode, `PRAGMA user_version` migrations or automatic `migrations/*.sql` runner via `db.migrationsDir`, `/__caliris` DB table/row inspector in dev mode, `ATTACH DATABASE` blocked)*
- **Encrypted Keychain (`window.caliris.secureStore`):** `isAvailable()`, `get(key)`, `set(key, value)`, `delete(key)`, `keys()`, `clear()` *(uses Electron `safeStorage` OS encryption)*
- **Global Shortcuts (`window.caliris.shortcuts`):** `register(accelerator, id?)`, `unregister(accelerator)`, `unregisterAll()`, `isRegistered(accelerator)`, `onTrigger(cb)`
- **Dialogs (`window.caliris.dialog`):** `openFile(options)`, `saveFile(options)`, `message(options)`
- **Scoped File System (`window.caliris.fs`):** `userDataPath()`, `exists(path)`, `readText(path)`, `writeText(path, content)`, `readBytes(path)`, `writeBytes(path, data)`, `remove(path)`, `list(dirPath)` *(relative paths are jailed to `userData/files`; absolute paths require prior consent via `dialog.openFile` or `dialog.saveFile`)*
- **Notifications (`window.caliris.notifications`):** `isSupported()`, `show({ title, body, subtitle, silent })`, `onClick(cb)`
- **Clipboard (`window.caliris.clipboard`):** `readText()`, `writeText(text)`
- **Shell (`window.caliris.shell`):** `openExternal(url)` (`http`/`https` only)
- **Persistent KV Store (`window.caliris.store`):** `get(key)`, `set(key, value)`, `delete(key)`, `clear()`, `keys()`, `all()` (stored atomically in `userData/caliris-store.json`)
- **Tray (`window.caliris.tray`):** `setTooltip(tooltip)`, `setMenu(items)`, `onClick(cb)`, `onMenuClick(cb)`
- **Auto-Updater (`window.caliris.updater`):** `check()`, `download()`, `install()`, `openDownload()`, `onAvailable(cb)`, `onNotAvailable(cb)`, `onProgress(cb)`, `onDownloaded(cb)`, `onError(cb)` *(uses `electron-updater` in packaged apps with graceful release-API fallback)*

---

## Configuration (`caliris.config.json` / `caliris.config.ts`)

Most projects need zero configuration. Run `caliris init`, `caliris create`, or add `caliris.config.json` / `caliris.config.ts` (using `defineConfig` from `caliris`) — Caliris also loads `.mts`, `.mjs`, `.cjs`, and `.js` configs (validated against [schemas/caliris.config.schema.json](schemas/caliris.config.schema.json)):

```json
{
  "name": "My App",
  "version": "1.0.0",
  "identifier": "com.example.myapp",
  "icon": "assets/icon.svg",
  "frontendDist": "web-output",
  "buildCommand": ["npm", "run", "build"],
  "devCommand": ["npm", "run", "dev"],
  "devUrl": "http://localhost:5173",
  "singleInstance": true,
  "protocol": "myapp",
  "fileAssociations": [
    { "ext": ["md", "markdown"], "name": "Markdown Document", "role": "Editor" }
  ],
  "menu": [
    { "label": "File", "submenu": [{ "label": "New", "id": "new", "accelerator": "CmdOrCtrl+N" }, { "label": "Quit", "action": "quit" }] },
    { "role": "editMenu" }
  ],
  "db": {
    "name": "app",
    "migrationsDir": "migrations"
  },
  "installer": true,
  "locales": ["en"],
  "signing": {
    "enabled": true,
    "identity": "Developer ID Application: Example Corp",
    "hardenedRuntime": true
  },
  "splash": {
    "message": "Starting My App…",
    "backgroundColor": "#111418",
    "color": "#eef2f6",
    "delayMs": 500
  },
  "tray": {
    "icon": "assets/tray.svg",
    "tooltip": "My App",
    "hideOnClose": true,
    "menu": [
      { "label": "Show / Hide", "action": "toggle" },
      { "label": "Sync Now", "action": "event", "id": "sync" },
      { "type": "separator" },
      { "label": "Quit", "action": "quit" }
    ]
  },
  "updater": {
    "github": "owner/my-app",
    "autoCheck": true,
    "autoDownload": true,
    "autoInstallOnAppQuit": true
  },
  "window": {
    "title": "My App",
    "width": 1200,
    "height": 800,
    "minWidth": 640,
    "minHeight": 480,
    "maxWidth": 1920,
    "maxHeight": 1080,
    "resizable": true,
    "fullscreen": false,
    "decorations": true,
    "center": true,
    "alwaysOnTop": false,
    "rememberState": true,
    "backgroundColor": "#111418",
    "titleBarStyle": "hiddenInset",
    "titleBarOverlay": {
      "color": "#111418",
      "symbolColor": "#ffffff",
      "height": 36
    },
    "vibrancy": "under-window",
    "backgroundMaterial": "mica"
  },
  "backend": {
    "entry": "server.js",
    "assets": ["public", "views", "dist"],
    "bundle": true,
    "format": "cjs",
    "port": 3000,
    "watch": true,
    "auth": true
  },
  "allowedOrigins": ["https://api.example.com"],
  "allowPopups": false,
  "permissions": ["clipboard-read"],
  "electron": {
    "main": "electron/main.js",
    "preload": "electron/preload.js"
  }
}
```

*(Or use `"backend": { "command": ["python3", "server.py", "--port", "$PORT"] }` for Python/Go/Rust/binary sidecars, or `"backend": false` to skip backend auto-detection. If `backend.port` is busy in `caliris dev`, Caliris automatically switches to an available free port.)*

See [RELEASE.md](RELEASE.md) for signing, notarization, and release verification gates before distributing apps publicly.
