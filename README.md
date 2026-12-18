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
mantis dev [dir] [--url <url>] [--devtools]     # Run live Chromium desktop dev mode
mantis build [dir] [--out <dir>] [--installer]  # Package desktop app into ./mantis-dist/
mantis preview [dir] [--out <dir>] [--rebuild]  # Launch the built app (builds first if missing)
mantis prepare [dir]                            # Generate app shell in .mantis/generated without packaging
mantis setup                                    # Verify / pre-download the prebuilt Chromium runtime
mantis init-ci [dir]                            # Create .github/workflows/mantis-release.yml for all 3 OSes
```

## Supported Project Types

- **Plain HTML/CSS/JS folder:** Only `index.html` is required (no `package.json` needed). See [examples/plain](examples/plain).
- **Frontend frameworks (React, Vue, Vite, SvelteKit, Remix/React Router, Astro, Next.js):** Mantis reads your existing `package.json`, auto-starts your dev server in `mantis dev` (Vite/SvelteKit/Remix on `:5173`, Astro on `:4321`, Next.js on `:3000`), and runs `build` in `mantis build` (looking for `dist/`, `build/`, `out/`, or root `index.html`). See [examples/react-vite](examples/react-vite).
- **Full-stack Node apps (Express, Fastify, Koa, Hono):** Mantis detects your server entry (`server.js`, `package.json` `main`, etc.) or `.next/standalone/server.js`, bundles pure-JS dependencies into a single `mantis-server.cjs` via `esbuild` (preserving native `.node` addons), serves it via Electron's embedded Node runtime (`ELECTRON_RUN_AS_NODE=1`) on `127.0.0.1:$PORT` with `process.cwd()` pointing to your bundled assets (`public/`, `views/`, `dist/`, `build/`, `out/`), and terminates it cleanly on exit. See [examples/express](examples/express) and [examples/notes](examples/notes).

### Current Limitations
- **Host-OS builds:** `mantis build` packages for the OS it runs on (`macos`, `win32`, `linux`). Use `mantis init-ci` to build all three via GitHub Actions.
- **Verification status:** Built and runtime-tested on **macOS (`x64`)**; Windows and Linux runtime behavior still needs CI matrix verification ([RELEASE.md](RELEASE.md)).
- **Not yet supported:** Python backends (FastAPI/Flask/Django), multiple simultaneous backend services, and bundled external databases (use embedded storage such as SQLite or `window.mantis.store`).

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
  - Packaged `.app` size (`~262–269M`) reflects the uncompressed Chromium + Node runtime (`du -sh`); compressed distribution via `.dmg` reduces `Mantis Notes` to `134.0 MB`.
  - Cold startup includes macOS's first-launch scan of a newly packaged unsigned `.app`; subsequent warm launches bring the Express backend online in `~1.0–1.1s`.
  - Automated CLI test suite (`npm test`, 14 tests) runs in `~2.6s`.

## Desktop Bridge (`window.mantis`)

Every Mantis app runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, origin-checked IPC, and a navigation guard locked to your local origin plus any configured `allowedOrigins`. External links open in the user's default browser. On macOS, Mantis configures standard `appMenu`, `editMenu`, and `windowMenu` entries so Copy/Paste/Undo shortcuts work out of the box.

Available in frontend JavaScript via `window.mantis`:

- **App & Deep Links (`window.mantis.app`):** `info()`, `getLaunchUrl()`, `onOpenUrl(cb)`, `quit()`
- **Window (`window.mantis.window`):** `setTitle(title)`, `minimize()`, `maximize()`, `unmaximize()`, `toggleMaximize()`, `close()`, `setFullscreen(bool)` *(for frameless window dragging in Chromium, use CSS `-webkit-app-region: drag`; `startDragging()` is kept as a compatibility no-op)*
- **Dialogs (`window.mantis.dialog`):** `openFile(options)`, `saveFile(options)`, `message(options)`
- **Clipboard (`window.mantis.clipboard`):** `readText()`, `writeText(text)`
- **Shell (`window.mantis.shell`):** `openExternal(url)` (`http`/`https` only)
- **Persistent KV Store (`window.mantis.store`):** `get(key)`, `set(key, value)`, `delete(key)`, `clear()`, `keys()`, `all()` (stored atomically in `userData/mantis-store.json`)
- **Auto-Updater (`window.mantis.updater`):** `check()`, `openDownload()`, `onAvailable(cb)`

## Configuration (`mantis.config.json`)

Most projects need zero configuration. Add `mantis.config.json` only to customize metadata, icons (`.png` or `.svg`), window geometry, tray, deep links, or updater settings:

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
  "tray": {
    "icon": "assets/tray.svg",
    "tooltip": "My App",
    "hideOnClose": true
  },
  "updater": {
    "github": "owner/my-app",
    "autoCheck": true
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
    "alwaysOnTop": false
  },
  "backend": {
    "entry": "server.js",
    "assets": ["public", "views", "dist"],
    "bundle": true
  },
  "allowedOrigins": ["https://api.example.com"]
}
```

*(Set `"backend": false` to skip backend auto-detection in hybrid projects.)*

See [RELEASE.md](RELEASE.md) for signing, notarization, and release verification gates before distributing apps publicly.
