# Changelog

## 1.0.1

- Fixed Marketplace README images, demo links, and documentation links by using public HTTPS URLs.

## 1.0.0

- First `1.0.0` release of **Caliris Studio** by LoftyTech Labs.
- Includes zero-terminal Web-to-Desktop conversion, Dynamic Island live installation & console activity monitor, Environment Manager (with Windows `cmd.exe` / `tar.exe` / registry `PATH` hardening and SHA-256 managed Node.js/Electron 45 support), Local Network Remote Builds + Caliris Build Worker, Multi-Device Parallel Release Builder, Application Upgrade Testing Lab, and Secure LAN Application Sharing.

## 0.2.4

- Expanded **Dynamic Island** to stream live preview, build, release, upgrade test, and incoming console log updates (`[stream] line` + live expandable log drawer) directly at top center while tasks run.

## 0.2.3

- Stripped inherited `ELECTRON_RUN_AS_NODE` from Electron GUI spawns in `src/caliris.cjs` and `src/engine-api.cjs` so launching Desktop Preview from VS Code Extension Host boots Chromium instead of falling back to plain Node mode (`Error: Cannot find module 'electron'`).
- Wired `View Runtime Setup` (`open-runtime-docs`) and `choose-port` actions cleanly across Diagnostics and the Dynamic Island, surfaced desktop preview exit errors directly into the Dynamic Island, and added an error/warning indicator on the **Logs** tab.

## 0.2.2

- Fixed Electron 45 runtime installation (`electron@^45.8.2` omits npm `postinstall` scripts; `installManagedElectron` now runs `electron/install.js` explicitly with Node 22.12+ and streams live output, and `getElectronBinary` safely reads `path.txt` without triggering blocking `spawnSync` inside VS Code Extension Hosts).

## 0.2.1

- Added global Live Installation Monitor card across all Studio tabs showing real-time progress bar, elapsed duration, cancel/dismiss controls, and streamed installation output.
- Added Node.js >=22.12 subprocess fallback for packaging inside older VS Code extension hosts, dynamic `import()` for ESM dependencies (`@electron/packager`, `@electron/fuses`), and lazy `node:sqlite` loading.
- Added Multi-Device Parallel Builds (**Release Builder**), **Application Upgrade Testing Lab**, and **Secure LAN Application Sharing** (**App Sharing**).

## 0.2.0

- Initial release of **Caliris Studio — Web to Desktop App Builder** by LoftyTech Labs.
- Added **Local Network Remote Build System** and **Caliris Build Worker** companion desktop app (`caliris-worker/`).
- Added mDNS/DNS-SD LAN discovery, manual IP fallback, TLS + Ed25519 mutual device pairing, rate limiting, per-job authorization, isolated build workspaces, SHA-256 verified artifact transfer, and immediate device revocation.
- Added **Environment Manager** with local & remote inspection, managed Node.js/Electron runtime installation with SHA-256 verification, reproducible dependency installation, and download cache management.
- Shared integration with Caliris engine (`prepare`, `build`, `dev`, `mobile`, `doctor`, `init`, `create`, `eject`, `init-ci`).
- Activity Bar sidebar, full-editor Caliris Studio webview, Explorer context menus, Command Palette commands, and keyboard shortcuts.
- Beginner & Advanced modes, automatic Light/Dark/High-Contrast adaptation, Icon Studio, Window & Splash Designer, Menu & Tray Editors, SQLite Workbench, Storage & Resource Inspector, Environment Variable Manager (with VS Code SecretStorage), Diagnostics, Unified Developer Console, and Remote CI Assistant.
