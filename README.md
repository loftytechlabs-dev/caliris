<p align="center">
  <img src="assets/mantis-logo.png" alt="Mantis logo" width="160" />
</p>

# Mantis

Mantis is an npm CLI for turning an existing web project into a desktop app. It uses the non-Chromium Servo engine through the experimental Verso runtime.

**Status: prototype, not ready for public distribution.** The Verso browser is archived, and its Tauri integration documents an origin-check limitation. See [RELEASE.md](RELEASE.md) for the release gates. The experimental prebuilt-runtime path was removed after a visual test showed that it opened a blank window.

## Current prototype

From a plain HTML/CSS/JS folder, a Vite/React/Vue project, or a Node web server project:

```sh
npx github:loftytechlabs-dev/mantis build
```

Or install globally from GitHub (automatically downloads Verso and warms the shared native build cache in `~/.mantis/cache` via `postinstall` when Rust/Cargo is available):

```sh
npm install -g github:loftytechlabs-dev/mantis
mantis build
```

*(If you installed Rust after Mantis, run `mantis setup` once to pre-download Verso and warm the shared cache.)*

Mantis installs missing project dependencies, runs the project's build script when present, then creates an app for the current operating system in `mantis-dist/`. For frontend-only projects, it looks for `dist/index.html`, `build/index.html`, `out/index.html`, or a root `index.html`. For Express, Fastify, or Koa projects, it detects a common server entry and bundles that server into the app.

**You do not create a `package.json` for a plain HTML/CSS/JS folder.** Mantis uses the folder name, finds `index.html`, and generates all desktop metadata itself. For React, Vue, Vite, or Node projects, Mantis reads the project's existing `package.json`; you do not add Electron scripts or desktop fields to it. The optional `mantis.config.json` is only for projects Mantis cannot detect automatically.

To inspect the generated desktop project, run live dev mode, or preview the packaged build:

```sh
npx mantis-desktop prepare
npx mantis-desktop dev
npx mantis-desktop preview
```

`mantis dev` attaches to `devUrl` (or auto-starts `npm run dev` for Vite projects) and enables Verso's remote devtools port (`9222` by default; connect via Firefox `about:debugging`). `mantis preview` launches the packaged desktop app (building it first if missing, or with `--rebuild`). You can also pass `--bundles app,dmg` (or `nsis`, `deb`, `appimage`) to `build`.

## Desktop Bridge & Window Config

Every Mantis app injects a `window.mantis` bridge and enforces a local-origin navigation guard by default (mitigating `tauri-runtime-verso`'s IPC origin-check limitation against external navigation):

- `window.mantis.app`: `info()`, `quit()`
- `window.mantis.window`: `setTitle(title)`, `minimize()`, `maximize()`, `unmaximize()`, `toggleMaximize()`, `close()`, `setFullscreen(bool)`, `startDragging()`

For Node/Express/Fastify/Koa projects, your bundled server acts as the privileged backend (filesystem, databases, native APIs), while the UI calls it over localhost HTTP.

## Project configuration

Most static and Vite projects need no configuration. For a custom frontend build folder, window options, or allowed external origins, put `mantis.config.json` in the project:

```json
{
  "name": "My App",
  "frontendDist": "web-output",
  "buildCommand": ["npm", "run", "build"],
  "window": {
    "title": "My App",
    "width": 1200,
    "height": 800,
    "minWidth": 640,
    "minHeight": 480,
    "resizable": true,
    "decorations": true
  },
  "allowedOrigins": ["https://api.example.com"],
  "bundles": ["app"]
}
```

This repository is not published to npm yet. From this checkout, run `node bin/mantis.cjs build path/to/project`.

The current prototype needs Node.js 22.12 or newer, Rust/Cargo, and the [platform build prerequisites for Tauri](https://v2.tauri.app/start/prerequisites/). It builds for the operating system where the command runs. The current Verso binary is available for x64 macOS, Windows, and Linux, plus Apple Silicon macOS. It does not support Windows or Linux arm64.

## Project configuration

Most static and Vite projects need no configuration. For a custom frontend build folder or build command, put `mantis.config.json` in the project:

```json
{
  "name": "My App",
  "frontendDist": "web-output",
  "buildCommand": ["npm", "run", "build"]
}
```

For a Node web server with a custom entry file:

```json
{
  "name": "My Server App",
  "backend": {
    "entry": "server.js",
    "assets": ["public", "views", "dist"]
  }
}
```

The server must listen on `process.env.HOST` and `process.env.PORT` and serve its UI at `/`. Mantis bundles the listed asset directories and starts the server with those variables. Its working directory contains the bundled assets, so using `process.cwd()` to locate files is the most reliable option. Mantis automatically includes existing `public`, `views`, `dist`, `build`, and `out` directories when `assets` is omitted.

`version`, `identifier`, and `icon` are also supported. `icon` points to a square PNG or SVG file inside the project. The frontend build folder must contain `index.html`.

## Scope & Gaps vs. Electron

Mantis has built macOS apps from plain HTML, React/Vite, and Express server examples. It provides desktop window configuration, a `window.mantis` window/app bridge, `mantis dev` mode, and bundled Node/Bun backend servers without shipping Chromium.

However, **Mantis does not yet eliminate Electron for all production use cases** (see [RELEASE.md](RELEASE.md)):
- **Build toolchain required:** unlike `npm install electron`, Mantis currently requires Rust/Cargo and Tauri OS build tools because the prebuilt-runtime route is disabled.
- **Engine maturity:** Verso/Servo is experimental and archived upstream, lacking full Chromium Web API parity (extensions, DRM, some WebRTC/WebGPU/media codecs) and a built-in DevTools UI.
- **Security & platform readiness:** `tauri-runtime-verso` has an upstream IPC origin-check limitation (mitigated here only by default navigation restrictions), Windows/Linux/Apple Silicon builds remain unverified in CI, and binary signing/notarization are not yet implemented.
