<p align="center">
  <img src="assets/mantis-logo.png" alt="Mantis logo" width="160" />
</p>

# Mantis

Mantis is a zero-boilerplate CLI for turning any web project—plain HTML/CSS/JS, Vite/React/Vue, or Express/Fastify/Koa—into a Chromium-powered desktop app using a prebuilt runtime.

**No Rust, Cargo, C++ compilers, or Electron boilerplate (`main.js`, `preload.js`, `electron-builder` configs) required.** You only need **Node.js 22.12+**.

## Quick Start

Install Mantis globally from GitHub:

```sh
npm install -g github:loftytechlabs-dev/mantis
```

*(Or run any command directly without installing globally via `npx github:loftytechlabs-dev/mantis <command>`.)*

Inside any web project folder:

```sh
mantis dev      # launch live Chromium desktop dev mode
mantis build    # package desktop app into ./mantis-dist/
mantis preview  # launch the packaged desktop app
```

To inspect the generated app shell without packaging it:

```sh
mantis prepare
```

- **Plain HTML/CSS/JS folder:** Just have an `index.html` (no `package.json` needed).
- **React / Vue / Vite:** Mantis reads your existing `package.json`, auto-starts `npm run dev` in `mantis dev`, and runs `npm run build` in `mantis build` (looking for `dist/`, `build/`, `out/`, or root `index.html`).
- **Express / Fastify / Koa backend:** Mantis detects your server entry (`server.js`, `package.json` `main`, etc.), runs it via Node on `127.0.0.1:$PORT` with `process.cwd()` pointing to your bundled assets, and stops it cleanly when the app exits.

## Desktop Bridge (`window.mantis`)

Every Mantis app uses `contextIsolation: true` and `sandbox: true`, exposing a clean `window.mantis` API in the browser:

- `window.mantis.app`: `info()`, `quit()`
- `window.mantis.window`: `setTitle(title)`, `minimize()`, `maximize()`, `unmaximize()`, `toggleMaximize()`, `close()`, `setFullscreen(bool)`
- `window.mantis.dialog`: `openFile(options)`, `saveFile(options)`, `message(options)`
- `window.mantis.clipboard`: `readText()`, `writeText(text)`
- `window.mantis.shell`: `openExternal(url)` (validated `http`/`https` only)

External links open in the user's system browser, and navigation is locked to your local app origin plus any `allowedOrigins` you list.

## Project Configuration (`mantis.config.json`)

Most projects need zero configuration. Add `mantis.config.json` only when customizing metadata, window geometry, icons, or custom paths:

```json
{
  "name": "My App",
  "version": "1.0.0",
  "icon": "assets/icon.png",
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
  "backend": {
    "entry": "server.js",
    "assets": ["public", "views", "dist"]
  },
  "allowedOrigins": ["https://api.example.com"]
}
```

See [RELEASE.md](RELEASE.md) for distribution and signing gates before publishing apps to end users.
