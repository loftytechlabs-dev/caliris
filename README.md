<p align="center">
  <img src="assets/mantis-logo.png" alt="Mantis logo" width="160" />
</p>

# Mantis

Mantis is a zero-boilerplate CLI for turning web projects—plain HTML/CSS/JS, Vite/React/Vue/SvelteKit/Astro/Next.js, or full-stack Node apps (Express/Fastify/Koa/Hono)—into Chromium-powered desktop apps using a prebuilt runtime.

**No Rust, Cargo, C++ compilers, or Electron boilerplate (`main.js`, `preload.js`, `electron-builder` configs) required.** You only need **Node.js 22.12+**.

## Installation

Install Mantis globally from GitHub:

```sh
npm install -g github:loftytechlabs-dev/mantis
```

*(Or run directly without installing globally via `npx github:loftytechlabs-dev/mantis <command>`.)*

The prebuilt Chromium binary is downloaded and cached automatically on first use (or upfront via `mantis setup`).

## Commands

```sh
mantis dev [dir] [--url <url>] [--devtools] [--mobile] [--port <port>] [--tunnel] [--no-desktop]
                                                # Run live Chromium desktop dev mode (+ optional phone LAN forwarding)
mantis mobile [dir] [--port <port>] [--tunnel] [--url <url>] [--desktop]
                                                # Forward the app over LAN with QR code to view on your phone
mantis build [dir] [--out <dir>] [--platform <os>] [--arch <arch>] [--installer]
                                                # Package desktop app into ./mantis-dist/
mantis preview [dir] [--out <dir>] [--rebuild]  # Launch the built app (builds first if missing)
mantis prepare [dir]                            # Generate app shell in .mantis/generated without packaging
mantis eject [dir] [--out <dir>] [--force]      # Export standalone Electron project into ./mantis-ejected/
mantis init [dir] [--force]                     # Scaffold mantis.config.json (and mantis-env.d.ts for TS)
mantis doctor [dir]                             # Check Node, Electron runtime, config, icons, and addons
mantis setup                                    # Verify / pre-download the prebuilt Chromium runtime
mantis init-ci [dir]                            # Create .github/workflows/mantis-release.yml for all 3 OSes
```

- `--platform`: `darwin` (`macos`), `win32` (`windows`), or `linux`
- `--arch`: `x64`, `arm64`, `ia32`, `armv7l`, or `universal` (macOS only)
- `--tunnel`: opens an off-LAN HTTPS tunnel via `cloudflared` or `ngrok` if installed, printing a QR code in the terminal

## Supported Project Types

- **Plain HTML/CSS/JS folder:** Only `index.html` is required (no `package.json` needed). Static apps are served from a fixed `app://mantis/` origin inside `app.asar`, so `localStorage`, `IndexedDB`, and cookies persist across launches. See [examples/plain](examples/plain).
- **Frontend frameworks (React, Vue, Vite, SvelteKit, Remix/React Router, Astro, Next.js):** Mantis reads your existing `package.json`, auto-starts your dev server in `mantis dev` (Vite/SvelteKit/Remix on `:5173`, Astro on `:4321`, Next.js on `:3000`), and runs `build` in `mantis build` (looking for `dist/`, `build/`, `out/`, or root `index.html`). See [examples/react-vite](examples/react-vite).
- **Full-stack Node apps (Express, Fastify, Koa, Hono):** Mantis detects your server entry (`server.js`, `server.mjs`, `package.json` `main`, etc.) or `.next/standalone/server.js`, bundles pure-JS dependencies via `esbuild` (`mantis-server.cjs` or `mantis-server.mjs` for ESM / top-level `await`), preserves native `.node` addons inside `app.asar.unpacked/backend`, serves it via Electron's embedded Node runtime (`ELECTRON_RUN_AS_NODE=1`) on `127.0.0.1:$PORT` with rotating logs in `logs/backend.log`, protects local endpoints with a per-launch `x-mantis-token` guard (`mantis-guard.cjs`), supports hybrid frontend + backend `mantis dev` with live backend restarts, and terminates cleanly on exit. See [examples/express](examples/express) and [examples/notes](examples/notes).

### Current Limitations
- **Cross-OS native addons & installers:** Packaging with `--platform`/`--arch` works across OSes for pure-JS apps, but native `.node` addons and OS-native installers (`.dmg` on macOS, NSIS `.exe` on Windows, `.deb` on Linux) require building on the matching target OS. Use `mantis init-ci` to build all three via GitHub Actions.
- **Verification status:** Built and runtime-tested on **macOS (`x64`)**; Windows NSIS and Linux `.deb`/headless runtime behavior are wired in CI ([.github/workflows/build-examples.yml](.github/workflows/build-examples.yml)) and need matrix verification ([RELEASE.md](RELEASE.md)).
- **Not yet supported:** Python backends (FastAPI/Flask/Django), multiple simultaneous backend services, and bundled external databases (use embedded storage such as SQLite, `window.mantis.fs`, or `window.mantis.store`).

## Benchmarks

Measured on **macOS 26.2 (`x64`)**, **Intel Core i7-9750H (2.60 GHz)**, **16 GB RAM**, **Node v25.9.0**, **Electron 45.8.2** (with the prebuilt Electron binary already cached locally):

| Example | Type | Build Time | `.app` Size (`du -sh`) | Installer / Backend Bundle | Backend Cold → Warm Ready |
|---|---|---:|---:|---|---:|
| [examples/plain](examples/plain) | Static HTML/CSS/JS | `5.78s` | `268M` | — | — |
| [examples/react-vite](examples/react-vite) | React 19 + Vite 7 | `6.49s` | `269M` | — | — |
| [examples/express](examples/express) | Express 5 server | `3.46s` | `264M` | `mantis-server.cjs`: `1.1 MB` (vs `3.9M` `node_modules`) | `7.30s` → `1.12s` |
| [examples/notes](examples/notes) | Full-stack Notes + DMG | `14.20s` | `262M` | `.dmg`: `134.0 MB`; `mantis-server.cjs`: `1.1 MB` (vs `3.9M` `node_modules`) | `5.44s` → `0.98s` |

- **Notes:**
  - `react-vite` build time includes running `vite build`. `notes` build time includes `hdiutil` `.dmg` compression.
  - Packaged `.app` size (`~262–269M`) reflects the uncompressed Chromium + Node runtime (`du -sh`); compressed distribution via `.dmg` reduces `Mantis Notes` to `134.0 MB`, and default `locales: ["en"]` pruning trims unused Electron locale packs during packaging.
  - Cold startup includes macOS's first-launch scan of a newly packaged unsigned `.app`; subsequent warm launches bring the Express backend online in `~1.0–1.1s` (and cold starts over `500ms` automatically show a lightweight splash window).
  - Automated CLI test suite (`npm test`, 25 tests) runs in `~3.4s`.

## Desktop Bridge (`window.mantis`)

Every Mantis app runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`, default-deny web/device permissions (opt-in via `permissions`), origin-checked IPC restricted to your app's own local origin, and a navigation guard locked to your app origin plus any configured `allowedOrigins` (with optional sandboxed `allowPopups: true` for OAuth flows). External links open in the user's default browser. Window size/position is remembered across launches (`window-state.json`), native right-click context menus are wired automatically, and macOS configures standard `appMenu`, `editMenu`, and `windowMenu` entries.

TypeScript declarations are included at [types/mantis.d.ts](types/mantis.d.ts) (`mantis-desktop/types`) and scaffolded automatically by `mantis init`.

Available in frontend JavaScript via `window.mantis`:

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

## Configuration (`mantis.config.json`)

Most projects need zero configuration. Run `mantis init` or add `mantis.config.json` to customize metadata, icons (`.png` or `.svg`), window chrome, splash, tray, deep links, updater, locales, signing, or backend settings (validated against [schemas/mantis.config.schema.json](schemas/mantis.config.schema.json)):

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
