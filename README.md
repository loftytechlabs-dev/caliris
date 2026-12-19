<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/mantis/main/assets/mantis-logo.png" alt="Mantis logo" width="140" />
</p>

<h1 align="center">Mantis</h1>

<p align="center">
  <strong>Zero-boilerplate CLI to turn any web or full-stack Node.js project into a Chromium desktop app — with live mobile LAN/QR preview.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/npm/v/mantis-desktop?style=flat-square&color=3ddc97" alt="npm version" />
  <img src="https://img.shields.io/badge/Node.js-22.12%2B-3ddc97?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.12+" />
  <img src="https://img.shields.io/badge/Electron-45.8.2-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45.8.2" />
  <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-1f2937?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/Tests-25%20passing-3ddc97?style=flat-square" alt="25 passing tests" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

Mantis packages plain HTML/CSS/JS, frontend frameworks (React, Vue, Vite, SvelteKit, Remix, Astro, Next.js), and full-stack Node.js apps (Express, Fastify, Koa, Hono, `node:sqlite`) into hardened Chromium desktop apps **without writing `main.js`, `preload.js`, IPC boilerplate, or `electron-builder` configs**. You only need **Node.js 22.12+**.

<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/mantis/main/assets/screenshots/mantis-notes-desktop.png" alt="Mantis Notes running as a desktop app" width="880" />
</p>

---

## Live Preview: Desktop + Phone in One CLI

Run your app in a Chromium desktop window, or forward it to your phone over Wi-Fi with a QR code, remote phone logs, and live reload — no native mobile SDK required during web development.

<table>
  <tr>
    <td width="56%" valign="top">
      <p align="center"><strong><code>mantis mobile</code> — LAN Port Forwarding &amp; QR</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/mantis/main/assets/screenshots/cli-mobile-qr.png" alt="mantis mobile terminal QR output" />
    </td>
    <td width="44%" valign="top">
      <p align="center"><strong>Phone View (Responsive + Mobile Bridge)</strong></p>
      <p align="center">
        <img src="https://raw.githubusercontent.com/loftytechlabs-dev/mantis/main/assets/screenshots/mantis-notes-mobile.png" alt="Mantis Notes on mobile viewport" width="290" />
      </p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/mantis/main/assets/screenshots/cli-doctor-build.png" alt="mantis doctor and mantis build CLI output" width="860" />
</p>

---

## Quick Start

### Install

```sh
npm install -g mantis-desktop
```

*(Or run directly with `npx mantis-desktop <command>`, or from GitHub via `npm install -g github:loftytechlabs-dev/mantis`.)*

### Run, Preview on Phone, or Package

```sh
# 1. Run any web or Node project as a live Chromium desktop app
mantis dev ./my-app

# 2. Test the same app live on your phone (prints LAN URL + QR code + streams phone logs)
mantis mobile ./my-app
mantis dev ./my-app --mobile        # Desktop window + phone forwarding together

# 3. Package a production desktop app (+ OS installer)
mantis build ./my-app --installer
```

---

## How Mantis Works

```mermaid
flowchart LR
  P["Your Web / Full-Stack Project"] --> C{"Mantis CLI"}
  C -->|"Static / Vite / Next / Astro"| S["app://mantis/ inside app.asar<br/>(Persistent localStorage & IndexedDB)"]
  C -->|"Express / Fastify / Koa / Hono"| B["esbuild Bundle + Native Addons<br/>(app.asar.unpacked/backend)"]
  B -->|"ELECTRON_RUN_AS_NODE=1"| G["127.0.0.1:$PORT + mantis-guard.cjs<br/>(Per-launch x-mantis-token + backend.log)"]
  C -->|"mantis mobile / --mobile"| M["0.0.0.0:4173 + QR + WS/HMR Proxy<br/>(Phone Shim + Remote Console Logs)"]
  S --> W["Hardened BrowserWindow<br/>(window.mantis Bridge)"]
  G --> W
```

---

## Benchmarks

Measured on **macOS (`x64`)**, **Intel Core i7-9750H (2.60 GHz)**, **16 GB RAM**, **Node v25.9.0**, **Electron 45.8.2** (with the prebuilt Electron binary cached locally and default `locales: ["en"]` pruning enabled):

| Example | Stack | Build Time | `.app` Size (`du -sh`) | Installer / Backend Bundle | Cold → Warm Launch |
|---|---|---:|---:|---|---:|
| [examples/plain](examples/plain) | Static HTML/CSS/JS | `4.63s` | `258M` | — (`app.asar` + `app://mantis`) | `5.45s` → `1.43s` |
| [examples/react-vite](examples/react-vite) | React 19 + Vite 7 | `6.37s` | `259M` | — (includes `801ms` `vite build`) | `6.85s` → `1.33s` |
| [examples/express](examples/express) | Express 5 server | `5.12s` | `260M` | `mantis-server.cjs`: `1.14 MB` (vs `3.9M` `node_modules`) | `6.11s` → `2.25s` |
| [examples/notes](examples/notes) | Full-stack Notes + DMG | `17.12s` | `260M` | `.dmg`: `132.1 MB`; `mantis-server.cjs`: `1.15 MB` (vs `3.9M` `node_modules`) | `6.02s` → `1.94s` |

- **Highlights:**
  - **Locale pruning** trims unused `.lproj`/`.pak` files by default (`locales: ["en"]`), reducing uncompressed `.app` size from `~268–269M` down to `258–260M` and compressed `.dmg` down to `132.1 MB`.
  - **Backend bundling** shrinks Express dependencies from `3.9M` `node_modules` into a single `1.14–1.15 MB` `mantis-server.cjs` while keeping any native `.node` addons unpacked in `app.asar.unpacked/backend`.
  - **Automated test suite (`npm test`):** **25/25 tests** run in `~3.6s`.

---

## Commands

```sh
mantis dev [dir] [--url <url>] [--devtools] [--mobile] [--port <port>] [--tunnel] [--no-desktop]
                                                # Run live Chromium desktop dev mode (+ optional phone LAN forwarding)
mantis mobile [dir] [--port <port>] [--tunnel] [--url <url>] [--desktop]
                                                # Forward the app over LAN with QR code to view on your phone
mantis build [dir] [--out <dir>] [--platform <os>] [--arch <arch>] [--installer]
                                                # Package desktop app into ./mantis-dist/
mantis preview [dir] [--out <dir>] [--rebuild]  # Launch the built desktop app (builds first if missing)
mantis prepare [dir]                            # Generate app shell in .mantis/generated without packaging
mantis eject [dir] [--out <dir>] [--force]      # Export standalone Electron project into ./mantis-ejected/
mantis init [dir] [--force]                     # Scaffold mantis.config.json (and mantis-env.d.ts for TS)
mantis doctor [dir]                             # Check Node, Electron runtime, config, icons, and addons
mantis setup                                    # Verify / pre-download the prebuilt Chromium runtime
mantis init-ci [dir]                            # Create .github/workflows/mantis-release.yml for all 3 OSes
```

- `--platform`: `darwin` (`macos`), `win32` (`windows`), or `linux`
- `--arch`: `x64`, `arm64`, `ia32`, `armv7l`, or `universal` (macOS only)
- `--tunnel`: opens an off-LAN HTTPS tunnel via `cloudflared` or `ngrok` if installed, printing a second QR code in the terminal

---

## Supported Stacks & Databases

- **Plain HTML/CSS/JS:** Only `index.html` is required (no `package.json` needed). Served from a fixed `app://mantis/` origin inside `app.asar` so `localStorage`, `IndexedDB`, and cookies persist across launches. See [examples/plain](examples/plain).
- **Frontend Frameworks:** Auto-detects Vite, React, Vue, SvelteKit, Remix, React Router (`:5173`), Astro (`:4321`), and Next.js (`:3000`); any other bundler works via `buildCommand`, `devCommand`, and `frontendDist`. See [examples/react-vite](examples/react-vite).
- **Full-Stack Node.js:** Auto-detects **Express**, **Fastify**, **Koa**, **Hono**, and **Next.js `output: "standalone"`**, or any custom Node server via `backend.entry` (CJS, ESM with top-level `await`, or TypeScript). Supports hybrid frontend dev server + Node backend in `mantis dev` and `mantis mobile` (auto-switching `backend.port` if busy). See [examples/express](examples/express) and [examples/notes](examples/notes).
- **Databases:**
  - **Local SQL:** Electron 45's embedded Node includes built-in **`node:sqlite` (`DatabaseSync`)** with zero native build steps. `better-sqlite3`, `sqlite3`, `@libsql/client`, and `sql.js` also work (native `.node` binaries stay unpacked in `app.asar.unpacked/backend`).
  - **Remote / Cloud DBs:** Use `pg`, `mysql2`, `mongodb`, `ioredis`, `@supabase/supabase-js`, Prisma, or Drizzle in your Node backend (or hosted REST/SDKs from the frontend with `allowedOrigins`).
  - **Built-in No-Backend Storage:** `IndexedDB`, `window.mantis.store`, and `window.mantis.fs`.

### Current Limitations
- **Cross-OS native addons & installers:** Packaging with `--platform`/`--arch` works across OSes for pure-JS apps, while native `.node` addons and OS-native installers (`.dmg` on macOS, NSIS `.exe` on Windows, `.deb` on Linux) require building on the matching target OS. Use `mantis init-ci` to build all three via GitHub Actions.
- **Verification status:** Built and runtime-tested on **macOS (`x64`)**; Windows NSIS and Linux `.deb`/headless runtime behavior are wired in CI ([.github/workflows/build-examples.yml](.github/workflows/build-examples.yml)) and need matrix verification ([RELEASE.md](RELEASE.md)).
- **Not yet supported:** Non-Node backends (Python/Go/Rust), bundled external DB server daemons (Postgres/MySQL/MongoDB), and multiple simultaneous backend processes.

---

## Mantis vs Raw Electron

| Area | Raw Electron | Mantis |
|---|---|---|
| **Setup** | Maintain `main.js`, `preload.js`, IPC channels, icon converters, `electron-builder` configs | Zero boilerplate; optional `mantis.config.json` (`mantis init`) |
| **Static Apps** | `file://` quirks or custom HTTP server | Built-in `app://mantis/` protocol + SPA fallback + Range streaming |
| **Node Backends** | Manual bundling, port picking, `ELECTRON_RUN_AS_NODE=1`, log rotation, localhost auth | Auto-bundled CJS/ESM + unpacked `.node` addons + `mantis-guard.cjs` + `backend.log` + splash |
| **Desktop APIs** | Write every bridge from scratch | Ready-to-use `window.mantis` + [types/mantis.d.ts](types/mantis.d.ts) + window state persistence |
| **Phone Testing** | Manual IP/proxy setup | `mantis mobile` LAN/QR forwarding + WebSocket HMR proxy + phone log streaming |
| **Escape Hatch** | Full low-level control | `electron.main` / `electron.preload` hooks + `mantis eject` when you want raw Electron |

---

## Desktop Bridge (`window.mantis`)

Every Mantis app runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`, default-deny web/device permissions (opt-in via `permissions`), origin-checked IPC restricted to your app's own local origin, and a navigation guard locked to your app origin plus any configured `allowedOrigins` (with optional sandboxed `allowPopups: true` for OAuth flows). External links open in the user's default browser. Window size/position is remembered across launches (`window-state.json`), native right-click context menus are wired automatically, and macOS configures standard `appMenu`, `editMenu`, and `windowMenu` entries.

TypeScript declarations are included at [types/mantis.d.ts](types/mantis.d.ts) (`mantis-desktop/types`) and scaffolded automatically by `mantis init`.

- **App & Deep Links (`window.mantis.app`):** `info()`, `getLaunchUrl()`, `onOpenUrl(cb)`, `quit()`
- **Window (`window.mantis.window`):** `setTitle(title)`, `minimize()`, `maximize()`, `unmaximize()`, `toggleMaximize()`, `close()`, `setFullscreen(bool)`, `isMaximized()`, `isFocused()`, `isFullscreen()`, `onFocus(cb)`, `onBlur(cb)`, `onMaximizeChange(cb)` *(for frameless window dragging in Chromium, use CSS `-webkit-app-region: drag`; `startDragging()` is kept as a compatibility no-op)*
- **Multi-Window (`window.mantis.windows`):** `open(options)`, `list()`, `focus(id)`, `close(id)`, `send(targetId, channel, payload)`, `onMessage(cb)` *(shares `window.mantis` across same-origin secondary windows and supports `'main'`, `<id>`, or `'all'` messaging)*
- **Dialogs (`window.mantis.dialog`):** `openFile(options)`, `saveFile(options)`, `message(options)`
- **Scoped File System (`window.mantis.fs`):** `userDataPath()`, `exists(path)`, `readText(path)`, `writeText(path, content)`, `readBytes(path)`, `writeBytes(path, data)`, `remove(path)`, `list(dirPath)` *(relative paths are jailed to `userData/files`; absolute paths require prior consent via `dialog.openFile` or `dialog.saveFile`)*
- **Notifications (`window.mantis.notifications`):** `isSupported()`, `show({ title, body, subtitle, silent })`, `onClick(cb)`
- **Clipboard (`window.mantis.clipboard`):** `readText()`, `writeText(text)`
- **Shell (`window.mantis.shell`):** `openExternal(url)` (`http`/`https` only)
- **Persistent KV Store (`window.mantis.store`):** `get(key)`, `set(key, value)`, `delete(key)`, `clear()`, `keys()`, `all()` (stored atomically in `userData/mantis-store.json`)
- **Tray (`window.mantis.tray`):** `setTooltip(tooltip)`, `onClick(cb)`, `onMenuClick(cb)`
- **Auto-Updater (`window.mantis.updater`):** `check()`, `download()`, `install()`, `openDownload()`, `onAvailable(cb)`, `onNotAvailable(cb)`, `onProgress(cb)`, `onDownloaded(cb)`, `onError(cb)` *(uses `electron-updater` in packaged apps with graceful release-API fallback)*

---

## Configuration (`mantis.config.json`)

Most projects need zero configuration. Run `mantis init` or add `mantis.config.json` to customize metadata, icons (`.png` or `.svg`), window chrome, splash, tray, deep links, updater, locales, signing, permissions, Electron hooks, or backend settings (validated against [schemas/mantis.config.schema.json](schemas/mantis.config.schema.json)):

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

*(Set `"backend": false` to skip backend auto-detection in hybrid projects. If `backend.port` is busy in `mantis dev`, Mantis automatically switches to an available free port.)*

See [RELEASE.md](RELEASE.md) for signing, notarization, and release verification gates before distributing apps publicly.
