<p align="center">
  <img src="assets/mantis-logo.png" alt="Mantis logo" width="160" />
</p>

# Mantis

Mantis is a zero-boilerplate CLI for turning any web project—plain HTML/CSS/JS, Vite/React/Vue/SvelteKit/Astro/Next.js, or Express/Fastify/Koa/Hono—into a Chromium-powered desktop app using a prebuilt runtime.

**No Rust, Cargo, C++ compilers, or Electron boilerplate (`main.js`, `preload.js`, `electron-builder` configs) required.** You only need **Node.js 22.12+**.

## Quick Start

Install Mantis globally from GitHub:

```sh
npm install -g github:loftytechlabs-dev/mantis
```

*(Or run any command directly without installing globally via `npx github:loftytechlabs-dev/mantis <command>`.)*

Inside any web project folder:

```sh
mantis dev                  # launch live Chromium desktop dev mode
mantis build                # package desktop app into ./mantis-dist/
mantis build --installer    # package app + OS installer/archive (.dmg, .zip, .tar.gz)
mantis preview              # launch the packaged desktop app
mantis init-ci              # generate a cross-OS GitHub Actions release workflow
```

To inspect the generated app shell without packaging it:

```sh
mantis prepare
```

- **Plain HTML/CSS/JS folder:** Just have an `index.html` (no `package.json` needed).
- **React / Vue / Vite / SvelteKit / Astro / Next.js:** Mantis reads your existing `package.json`, auto-starts `npm run dev` in `mantis dev`, and runs `npm run build` in `mantis build` (looking for `dist/`, `build/`, `out/`, or root `index.html`).
- **Express / Fastify / Koa / Hono backend:** Mantis detects your server entry, tree-shakes pure-JS dependencies into a single fast bundle with `esbuild` (preserving native `.node` addons), runs it via Node on `127.0.0.1:$PORT` with `process.cwd()` pointing to your bundled assets, and stops it cleanly when the app exits.

## Desktop Bridge (`window.mantis`)

Every Mantis app uses `contextIsolation: true` and `sandbox: true`, exposing a clean `window.mantis` API in the browser:

- `window.mantis.app`: `info()`, `getLaunchUrl()`, `onOpenUrl(cb)`, `quit()`
- `window.mantis.window`: `setTitle(title)`, `minimize()`, `maximize()`, `unmaximize()`, `toggleMaximize()`, `close()`, `setFullscreen(bool)`
- `window.mantis.dialog`: `openFile(options)`, `saveFile(options)`, `message(options)`
- `window.mantis.clipboard`: `readText()`, `writeText(text)`
- `window.mantis.shell`: `openExternal(url)` (validated `http`/`https` only)
- `window.mantis.store`: persistent local key-value store (`get(key)`, `set(key, val)`, `delete(key)`, `clear()`, `keys()`, `all()`)
- `window.mantis.updater`: `check()`, `openDownload()`, `onAvailable(cb)`

External links open in the user's system browser, and navigation is locked to your local app origin plus any `allowedOrigins` you list. On macOS, Mantis configures a standard Edit/Window menu automatically so Copy/Paste/Undo shortcuts work out of the box.

## Project Configuration (`mantis.config.json`)

Most projects need zero configuration. Add `mantis.config.json` only when customizing metadata, icons (`.png` or `.svg`), window geometry, tray, deep links, or updater settings:

```json
{
  "name": "My App",
  "version": "1.0.0",
  "icon": "assets/icon.svg",
  "frontendDist": "web-output",
  "buildCommand": ["npm", "run", "build"],
  "singleInstance": true,
  "protocol": "myapp",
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
