<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/logo/caliris-logo.png" alt="Caliris Studio logo" width="128" />
</p>

<h1 align="center">Caliris Studio</h1>

<p align="center">
  <strong>Your website. Your desktop app. One click.</strong>
</p>

<p align="center">
  Turn web projects into desktop applications directly from Visual Studio Code — with graphical configuration, live previews, automated environment setup, remote builds, application testing, and local distribution.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-1.0.1-10b981?style=flat-square" alt="Extension version 1.0.0" />
  <img src="https://img.shields.io/badge/VS%20Code-1.96%2B-007acc?style=flat-square&logo=visualstudiocode&logoColor=white" alt="VS Code 1.96+" />
  <img src="https://img.shields.io/badge/Node.js-22.12%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.12+" />
  <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-1f2937?style=flat-square" alt="Platforms macOS Windows Linux" />
  <a href="https://www.npmjs.com/package/caliris"><img src="https://img.shields.io/npm/v/caliris?style=flat-square&label=caliris%20engine&color=10b981" alt="caliris npm package" /></a>
  <a href="https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="#getting-started">Getting Started</a> ·
  <a href="#complete-feature-overview">Features</a> ·
  <a href="#screenshot-gallery">Screenshots</a> ·
  <a href="#remote-builds-on-your-local-network">Remote Builds</a> ·
  <a href="#documentation-index">Documentation</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

## Product Preview

<p align="center">
  <a href="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/demo/caliris-studio-preview.mp4" title="Watch the full 1080p Caliris Studio demonstration (MP4)">
    <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/demo/caliris-studio-preview.gif" alt="Caliris Studio 52-second product preview showing project detection, Environment Manager, Desktop build, Release Builder, Testing Lab, and LAN Sharing" width="900" />
  </a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/demo/caliris-studio-preview.mp4">Watch full-resolution demonstration video (MP4, 3584×1962 H.264, 52s)</a> ·
  <a href="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/demo/preview-thumbnail.png">High-resolution preview still (PNG)</a>
</p>

---

## What Is Caliris Studio?

**Caliris Studio allows you to take an existing website or web application and turn it into a desktop application that can run on Windows, macOS, or Linux.**

Open your project in Visual Studio Code, customize the application name and icon, preview it on desktop or mobile, verify your toolchain graphically, and package an installer — **without opening a terminal or writing boilerplate files**.

There are three parts to the Caliris ecosystem:

| Component | Role | Who Uses It |
|---|---|---|
| **Caliris Studio** | The graphical user interface inside Visual Studio Code | Beginners & developers converting, previewing, testing, and distributing apps visually |
| **[Caliris CLI (`caliris`)](https://www.npmjs.com/package/caliris)** | The shared packaging and runtime engine under the hood | Automated CI scripts and command-line power users (exact same engine Studio calls) |
| **Caliris Build Worker** | Lightweight companion desktop app (`caliris-worker`) | Runs on another Windows, macOS, or Linux computer on your local Wi-Fi/LAN to execute remote builds securely |

```mermaid
flowchart LR
  Web["Your Website or Full-Stack Project"] --> Studio["Caliris Studio<br/>(Visual VS Code Interface)"]
  Studio --> Engine["Shared Caliris Engine<br/>(caliris CLI Core Modules)"]
  Engine --> Local["Local Desktop App & Installer<br/>(.app / .dmg / .exe / .AppImage)"]
  Engine <-->|"Encrypted LAN Session<br/>(TLS + Ed25519)"| Worker["Caliris Build Worker<br/>(Remote Windows / macOS / Linux Host)"]
  Worker --> Local
```

---

## Getting Started

Follow these 9 steps inside Visual Studio Code — **zero terminal commands required**.

1. **Install Caliris Studio**:
   - Open [Caliris Studio on the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=loftytechlabs-dev.caliris-studio) or search for **Caliris Studio** (`loftytechlabs-dev.caliris-studio`) in Extensions.
2. **Open an existing web project** in VS Code (`File → Open Folder…`).
3. **Click the Caliris Mantis icon** in the VS Code Activity Bar on the left.
4. **Click `Open Studio`** (or press `Cmd+Alt+C` / `Ctrl+Alt+C`).

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Light Theme (Beginner Mode)</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/01-studio-light.png" alt="Caliris Studio automatically detecting Notes Studio in VS Code Light theme" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Dark Theme (Automatic Theme Sync)</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/02-studio-dark.png" alt="Caliris Studio automatically adapting to VS Code Dark theme" />
    </td>
  </tr>
</table>

5. **Click `Check Environment`** in the top bar. If Node.js, project dependencies, or the Electron runtime are missing, click **Install** / **Download** right beside the missing item.
6. **Enter your App Name and select an App Icon** (supports PNG, SVG, ICO, and ICNS conversion via App Icon Studio).
7. **Click `Open desktop preview`** (or toggle **Mobile** in Live Preview to scan a QR code on your phone).
8. **Click `Build Desktop App`** to compile your frontend/backend and generate an executable or OS installer.
9. **Click `Open Output Folder`** to launch your app, inspect generated artifacts, or click **Share Application** to send it to another device on your local network.

See the detailed walkthrough in [docs/getting-started.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/getting-started.md).

---

## System Requirements

| Requirement | Status | Details |
|---|---|---|
| **Visual Studio Code `1.96+`** | Required | Host IDE running Caliris Studio (Workspace Trust enabled for builds & previews) |
| **Node.js `22.12+` & npm `10+`** | Automatically Managed | Detected automatically; if missing, Environment Manager downloads official SHA-256 verified portable Node.js |
| **Chromium / Electron Runtime (`45.8.2`)** | Automatically Managed | Downloaded and verified locally by Caliris (`Install Electron Runtime` or `caliris setup`) |
| **Windows 10 / 11 (`x64`, `arm64`)** | Supported Host / Target | Native `.exe` / NSIS installer / portable ZIP targets |
| **macOS 12+ (`arm64`, `x64`, `universal`)** | Supported Host / Target | Native `.app` & `.dmg` creation via `hdiutil` and Xcode Command Line Tools |
| **Linux (`x64`, `arm64`)** | Supported Host / Target | Generates `AppImage`, `.deb`, and `.tar.gz` bundles |
| **Available Disk Space (`>= 1.5 GB`)** | Recommended | Covers cached Electron runtime (~102 MB), dependencies, and packaged output artifacts |
| **Compiler Toolchain (MSVC / Xcode CLT / `build-essential`)** | Platform-Specific | Required only when your app uses native C/C++ Node addons (`.node`) |
| **Python / Go / Rust** | Optional | Required on host only if your project configures a Python, Go, or Rust backend sidecar |

---

## Supported Frameworks

| Framework / Stack | Desktop Preview | Desktop Build | Backend Support | Notes |
|---|:---:|:---:|:---:|---|
| **Plain HTML / CSS / JS** | Supported | Supported | Optional | Needs only `index.html` — served from fixed `app://caliris/` origin inside `app.asar` |
| **Vite (React / Vue / Svelte)** | Supported (HMR) | Supported | Optional | Auto-detects `npm run dev` / `build` and `dist` output directory |
| **React (CRA / React Router)** | Supported | Supported | Optional | Supports static builds or full-stack setups via `buildCommand` / `frontendDist` |
| **Svelte / SvelteKit / Remix** | Supported | Supported | Node Server | Supports static adapters or Node server entry points |
| **Next.js** | Supported | Supported | `output: "standalone"` | Static export (`out/`) or standalone server (`backend.entry`) |
| **Astro** | Supported | Supported | Optional | Auto-detects dev port `:4321` and `dist/` build output |
| **Express / Fastify / Koa / Hono** | Supported | Supported | Bundled via `esbuild` | Auto-injects `$PORT` and `caliris-guard.cjs` auth token protection; unpacks `.node` addons |
| **Node.js Custom Backends** | Supported | Supported | CJS / ESM / TypeScript | Configure `backend.entry`; bundles JS while preserving native modules |
| **Python / Go / Rust Sidecars** | Supported | Requires target runtime | Sidecar (`backend.command`) | Launches via `$PORT` & `$HOST`; target OS must have the runtime unless precompiled into a binary sidecar |

---

## Complete Feature Overview

### 1. Core Conversion
- **Zero-Config Project Detection**: Inspects single-root, multi-root, and nested repository folders to infer framework, package manager, lockfile, scripts, dev URL, icons, and existing configuration.
- **Visual Application Identity & Config Editor**: Edit `name`, `version`, `identifier`, copyright, author, homepage, and full `caliris.config.json` properties atomically with schema validation, unknown-key preservation, config diffing, and automatic backups (read dynamic `.ts`/`.js` configs safely without destructive overwrites).
- **App Icon Studio**: Drag-and-drop PNG/SVG import with crop/padding, background color controls, Windows taskbar / macOS Dock / Linux launcher previews, and `.icns` / `.ico` / `.png` asset generation (`png2icons` + `@resvg/resvg-js`).

### 2. Live Preview & Responsive Device Lab
- **Live Preview Window**: Embedded preview inside Studio plus a real Chromium/Electron desktop window launch (`Open desktop preview` / `Restart with DevTools`).
- **Mobile Preview Studio**: Starts LAN HTTP/WebSocket forwarding with live reload, real SVG QR code, connected mobile device tracking, and streamed phone logs at `/__caliris`. *Note: previews your web UI on a phone browser — it does not build an iOS/Android native app.*
- **Responsive Device Lab**: Desktop, Laptop, Tablet, Phone, and Custom dimensions with portrait/landscape flip, zoom (`55%`–`100%`), OS window chrome simulation (`macOS`, `Windows`, `Linux`), and independent app light/dark/system preview toggle.

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Real Desktop App Window</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/03-desktop-preview.png" alt="Notes Studio running in a standalone Electron desktop window" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Mobile QR Preview Studio</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/04-mobile-qr-preview.png" alt="Mobile Preview Studio showing SVG QR code and connected mobile browser" />
    </td>
  </tr>
</table>

### 3. Visual Customization
- **Visual Window & Splash Designer**: Configure geometry, min/max bounds, resizable/fullscreen/always-on-top/remember-state flags, title bar style (`default`, `hidden`, `hiddenInset`), macOS `vibrancy`, Windows 11 `backgroundMaterial`, and startup splash screen timing & colors (greyed out with explanations where OS-specific).
- **Visual Menu & System Tray Editors**: Build native application menus and tray icons/tooltips/menus with accelerator conflict detection and macOS vs Windows/Linux behavior indicators.

<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/06-window-designer.png" alt="Caliris Studio Visual Window and Splash Designer" width="880" />
</p>

### 4. Environment Management
- **Graphical `Check Environment` Dashboard**: Checks Core, Project, System, and Optional requirements on the selected local or remote build device.
- **Zero-Terminal Installers & Cache Manager**: Installs managed Node.js (`SHASUMS256.txt` verified), downloads the Electron runtime, runs reproducible lockfile dependency installs (`npm ci`), and lets you inspect/clear cached downloads and managed runtimes.

### 5. Native Capabilities (`window.caliris`)
- Searchable catalog inside **Settings → Native Features** covering:
  - **Window Management**: `window.*` controls, taskbar progress, multi-window `windows.open` & messaging
  - **Data & Storage**: Built-in `node:sqlite` (`db.*` + WAL + migrations), persistent key-value `store.*`, OS-encrypted `secureStore.*` (`safeStorage`)
  - **OS Integration**: Native file/message `dialog.*`, scoped `fs.*`, `clipboard.*`, `notifications.*`, `tray.*`, `shortcuts.*`, custom URL `protocol`, OS `fileAssociations`, `power.*`, `theme.*`
  - **Distribution**: Built-in `updater.*` bridge (`electron-updater` + GitHub/URL feeds)
- Includes a live **SQLite Workbench** (table list, schema viewer, read-only SQL query execution, CSV/JSON export, migration viewer) and **Storage & Asset Inspector**.

### 6. Build, Packaging & Distribution
- **One-Click Packaging**: Streams real build stages (`Preparing`, `Building frontend`, `Preparing backend`, `Packaging`, `Creating installer`), real elapsed time, cancellation, structured error recovery, and artifact checksums.
- **Remote LAN Builds, Parallel Multi-Device Builds & LAN App Sharing**: Build and share natively across macOS, Windows, and Linux machines on your local network.
- **GitHub Actions CI Assistant**: Preview and write `.github/workflows/caliris-release.yml` for multi-OS cloud builds without pushing commits automatically.

### 7. Testing & Diagnostics
- **Upgrade Testing Lab**: Runs isolated previous-vs-new version tests verifying SQLite migrations, persistent storage, startup checks, loopback auto-updates, and size/timing deltas.
- **Unified Developer Console & Build History**: Separate log streams (`engine`, `frontend`, `desktop`, `backend`, `mobile`, `build`, `remote`) with secret redaction, diagnostic report export, and searchable build history.

---

## Environment Manager Guide

Click **Check Environment** in the Studio header at any time to verify the active local computer or selected paired **Caliris Build Worker**.

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Environment Ready</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/07-environment-manager.png" alt="Environment Manager showing Node.js, npm, Electron, and toolchain checks ready" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Graphical Dependency &amp; Runtime Install</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/08-missing-dependency-install.png" alt="Environment Manager downloading and installing missing Electron runtime and dependencies" />
    </td>
  </tr>
</table>

- **Check Again**: Re-scans live executables, lockfiles, disk space, and packaging tools.
- **Install Missing / Install All Required**: Downloads official SHA-256 verified runtimes or executes reproducible lockfile installs cleanly inside Studio without overwriting your global Node setup.
- **Export Diagnostic Report**: Saves a redacted environment snapshot for troubleshooting.

Full details: [docs/environment-manager.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/environment-manager.md).

---

## Remote Builds on Your Local Network

Need a **Windows `.exe` installer** while developing on a **MacBook**? Install **Caliris Build Worker** on your Windows computer on the same Wi-Fi/LAN — no cloud servers, accounts, or router port forwarding required.

```mermaid
flowchart LR
  Dev["Developer MacBook<br/>(Caliris Studio)"] -->|"1. mDNS / IP Discovery<br/>2. Expiring Code + Ed25519 Pairing"| LAN["Local Wi-Fi / LAN<br/>(TLS + SHA-256 Cert Pinning)"]
  LAN -->|"3. Encrypted Source Snapshot<br/>(No secrets or node_modules)"| Worker["Windows Computer<br/>(Caliris Build Worker)"]
  Worker -->|"4. Owner Approval &amp; Isolated Temp Build"| Out["Windows NSIS .exe"]
  Out -->|"5. HTTP Range Download + SHA-256 Check"| Dev
```

1. Launch **Caliris Build Worker** on the remote Windows, macOS, or Linux machine and click **Start Sharing** → **Generate Pairing Code**.
2. Open **Caliris Studio → Build Devices**, click **Scan Local Network** (or enter IP & port), and enter the pairing code.
3. Click **Approve** on the worker device to establish mutual Ed25519 + certificate-pinned trust.
4. Select that remote device, click **Check Environment** to verify/prepare its OS tools, then click **Build on &lt;Device&gt;**.

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Caliris Build Worker App</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/09-caliris-build-worker.png" alt="Caliris Build Worker companion desktop application showing sharing status and pairing code" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Device Discovery &amp; Pairing in Studio</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/11-device-pairing.png" alt="Caliris Studio Build Devices tab pairing with a local network build worker" />
    </td>
  </tr>
</table>

<p align="center">
  <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/12-remote-build-execution.png" alt="Remote build packaging Windows installer over LAN with real stages" width="860" />
</p>

See [docs/remote-builds.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/remote-builds.md) for network requirements and firewall guidance.

---

## Multi-Device Parallel Builds

Open **Release Builder** to package **macOS (`Local MacBook`)**, **Windows (`Connected Windows Worker`)**, and **Linux (`Connected Linux Worker`)** simultaneously from **one immutable release snapshot**:

- **Build Matrix & Smart Scheduler**: Automatically assigns compatible online hosts based on OS/arch support, readiness, CPU, memory, and per-device concurrency limits (or override manually).
- **Fault Isolation & Independent Control**: Cancel or retry an individual target without interrupting healthy parallel builds on other devices.
- **Resumable Transfers & Unified Output**: Pulls finished artifacts over HTTP `206 Partial Content` and saves `releases/<AppName>-<Version>/<os>-<arch>/`, `manifest.json`, and `checksums.sha256`.

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Parallel Multi-Device Release Matrix</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/13-multi-device-parallel-builds.png" alt="Release Builder executing concurrent macOS, Windows, and Linux builds" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Verified Build Output &amp; Artifacts</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/15-build-output-artifacts.png" alt="Completed desktop build output with artifact sizes, SHA-256 verification, and Share Application button" />
    </td>
  </tr>
</table>

See [docs/parallel-builds.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/parallel-builds.md).

---

## Application Upgrade Testing

Suppose your users are running **v1.0.0** and you want to ship **v1.1.0**. Open **Testing Lab** to verify the upgrade **never breaks existing SQLite data, user settings, or updater metadata**:

- **Isolated Disposable Environment**: Executes inside a temporary `userData` directory — real applications and production databases are untouched.
- **Real Checks Executed**: Version/identity validation, `node:sqlite` migration execution + schema diff + `PRAGMA integrity_check` + SQL assertions, persistent KV & user-file preservation checks, launch verification (for native launchable apps on the host OS), and local loopback auto-update feed verification (`latest*.yml` + SHA-512).
- **Honest Verification Scope**: Foreign-OS GUI installers that cannot execute natively on the host OS are clearly marked `Not applicable` rather than fabricated.
- **Optional Release Gate**: Toggle **Require passing upgrade test before Release builds** to block Release Builder starts until the latest test report passes.

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>Upgrade Testing Lab Configuration</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/16-upgrade-testing-lab.png" alt="Testing Lab configuring baseline 1.0.0 and target 1.1.0 artifacts and SQLite fixtures" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Database Migration &amp; Compatibility Report</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/17-database-migration-results.png" alt="Upgrade Compatibility Report showing PASSED database migration and KV preservation checks" />
    </td>
  </tr>
</table>

See [docs/upgrade-testing.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/upgrade-testing.md).

---

## LAN Application Sharing

Once a build or multi-platform release completes, click **Share Application** (or open **App Sharing**) to serve verified installers to authorized teammates on the same Wi-Fi/LAN:

- **Expiring High-Entropy Links & QR Code**: Generate temporary links (`15m` to `4h`+) with **Copy Link**, **Copy Invitation**, **+30m**, **New Link**, and instant **Stop & Revoke**.
- **Strict Access Controls**: Restrict to **Trusted Devices Only**, enable **Single-recipient invitation**, or set a **Max Downloads** limit (with HTTP `Range` resume preserved inside an active session).
- **Platform-Aware Download Page**: Suggests the matching OS installer for the recipient's browser while offering manual platform downloads, mobile OS warnings, and SHA-256 verification.

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><strong>App Sharing Monitor &amp; QR</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/18-lan-app-sharing.png" alt="App Sharing control panel with active QR code, download transfer progress, and SHA-256 checksums" />
    </td>
    <td width="50%" valign="top">
      <p align="center"><strong>Caliris Local Download Page</strong></p>
      <img src="https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/19-local-download-page.png" alt="Responsive Caliris local download page recommending matching OS installer with SHA-256 checksums" />
    </td>
  </tr>
</table>

See [docs/lan-sharing.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/lan-sharing.md).

---

## Native API Examples (`window.caliris`)

Every Caliris desktop application exposes `window.caliris` automatically with zero IPC setup (see [`types/caliris.d.ts`](https://github.com/loftytechlabs-dev/caliris/blob/main/types/caliris.d.ts)):

### Desktop Notification
```ts
// Trigger a native OS notification
await window.caliris?.notifications.show({
  title: 'Export Complete',
  body: 'Saved quarterly-report.pdf to Downloads.',
});
```

### Open File Dialog & Scoped File System
```ts
// Ask the user to pick a file (automatically grants scoped read permission)
const result = await window.caliris?.dialog.openFile({ properties: ['openFile'] });
if (!result?.canceled && result?.filePaths[0]) {
  const contents = await window.caliris?.fs.readText(result.filePaths[0]);
  console.log(contents);
}
```

### Built-In SQLite (`node:sqlite` + WAL)
```ts
// Parameterized query inside userData/caliris-databases/app.db
await window.caliris?.db.exec('CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, title TEXT)');
await window.caliris?.db.run('INSERT INTO notes (title) VALUES (?)', ['Release Checklist']);
const rows = await window.caliris?.db.query('SELECT id, title FROM notes ORDER BY id DESC');
```

### Clipboard & Multi-Window
```ts
// Copy to system clipboard
await window.caliris?.clipboard.writeText('https://github.com/loftytechlabs-dev/caliris');

// Open a secondary window and broadcast state
await window.caliris?.windows.open({ id: 'settings', path: '/settings', width: 640, height: 480 });
await window.caliris?.windows.send('all', 'preferences-updated', { compact: true });
```

---

## Build Output & Platform Support

| Target OS | Architectures | Formats Supported | Cross-Compilation & Distribution Notes |
|---|---|---|---|
| **Windows** | `x64`, `arm64`, `ia32` | `.exe` executable, NSIS installer, portable `.zip`, unpacked folder | Native NSIS installer generation requires building on a Windows host (or paired Windows worker) |
| **macOS** | `arm64`, `x64`, `universal` | `.app` bundle, `.dmg` disk image, `.zip` | Requires macOS host/worker (`hdiutil`); public distribution requires Apple Developer ID signing & notarization to avoid Gatekeeper warnings |
| **Linux** | `x64`, `arm64`, `armv7l` | `AppImage`, `.deb`, `.tar.gz`, unpacked executable | Pure-JS Linux bundles can be packaged from macOS; native addons & `.deb`/`.AppImage` installers should build on Linux |

> **Unsigned Application Notice**: Checksums verify binary integrity during download/transfer only. For public end-user distribution outside your team, configure OS code signing (`signing` in `caliris.config.json` or **Settings → Signing & CI**).

---

## Security & Privacy

- **Zero Telemetry / Zero Cloud Lock-In**: Caliris Studio never requires a cloud account or sends source code to external third-party servers.
- **Strict Webview Isolation**: Enforces nonce-based CSP, validated IPC messages, and VS Code **Workspace Trust** restrictions.
- **Authenticated Encrypted LAN Workers**: Pinned ECDSA P-256 TLS + mutual Ed25519 signatures, anti-replay nonces, pairing rate limits, per-job approval, stripped host credentials, and path-traversal/symlink rejection.
- **Secret Hygiene**: Secret env vars live in VS Code `SecretStorage`, `.env`/private key files are excluded from remote snapshots, and diagnostic logs redact secret values.

For full architecture guarantees and honest isolation boundaries, read [SECURITY.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/SECURITY.md).

---

## Verified Performance & Benchmarks

The Caliris engine measurements below were recorded with prebuilt Electron (`45.8.2`), default `locales: ["en"]` pruning, and `@electron/fuses` on **macOS (`x64`) · Intel Core i7-9750H (2.60 GHz) · 16 GB RAM · Node.js `v25.9.0`**:

| Project Type | Build Time | Packaged `.app` Size | Details / Runtime Telemetry |
|---|---:|---:|---|
| Plain HTML/CSS/JS (`examples/plain`) | `5.94s` | `259M` | Cold → Warm launch: `5.10s` → `1.07s` |
| React 19 + Vite 7 (`examples/react-vite`) | `6.65s` | `260M` | Includes `844ms` Vite build; launch: `4.32s` → `0.92s` |
| Express 5 Server (`examples/express`) | `4.91s` | `261M` | `esbuild` backend bundle: `1.14 MB` (vs `3.9M` `node_modules`) |
| Full-Stack Notes + DMG (`examples/notes`) | `15.40s` | `261M` | `.dmg` installer: `132.4 MB`; SQLite `500`-row tx: `7.4ms`; `safeStorage` roundtrip: `68.3ms` |

**Automated Extension Verification (`0.2.0` on macOS `x64`)**:
- Core CLI/Engine test suite: `31/31` passing (`3.67s`).
- Extension unit & integration suite: `24/24` passing (`57.65s` with `--test-concurrency=1`, including real macOS packaging, TLS-pinned Ed25519 worker HTTP `206` resume, SQLite migration/rollback tests, and LAN share enforcement).
- CLI upgrade check (`caliris upgrade-test` `.app` vs `0.2.0.dmg`): passed in `3.76s`.

---

## Screenshot Gallery

<details>
<summary>View all 20 captured Caliris Studio screens (Configuration, Window Designer, Worker Discovery, Testing, Console)</summary>

| # | Screen | Preview |
|---|---|---|
| 05 | **Application Configuration (`General & Identity`)** | ![Application Configuration](https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/05-app-configuration.png) |
| 10 | **LAN Device Discovery** | ![Device Discovery](https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/10-device-discovery.png) |
| 14 | **Release Builder Matrix & Snapshot** | ![Release Builder](https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/14-release-builder.png) |
| 20 | **Diagnostics & Unified Developer Console** | ![Developer Console](https://raw.githubusercontent.com/loftytechlabs-dev/caliris/main/caliris-extension/media/screenshots/20-history-console-diagnostics.png) |

</details>

---

## Troubleshooting & FAQ

Quick fixes for common issues (full guide in [docs/troubleshooting.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/troubleshooting.md)):

<details>
<summary><strong>Common Questions &amp; Beginner FAQ</strong></summary>

- **Do I need terminal knowledge?** No. Project detection, `Check Environment`, dependency setup, live preview, packaging, upgrade testing, and LAN sharing all run through graphical buttons in Studio.
- **Can I convert an existing React, Vite, or Next.js site?** Yes. Open the project folder in VS Code and click `Build Desktop App`.
- **Do I need to install Electron manually?** No. Caliris Studio detects and installs/caches the matching Electron runtime for you.
- **Can I build Windows `.exe` installers from macOS?** Yes, by pairing an authorized Windows PC on your local Wi-Fi/LAN running **Caliris Build Worker** (or by generating a GitHub Actions workflow in **Settings → Signing & CI**).
- **Can I test my app on my phone?** Yes. Switch Live Preview to **Mobile** to generate a QR code over Wi-Fi (previews the web UI in a phone browser with live logs).
- **Does Caliris require a cloud account or upload my code?** No. Everything builds locally or directly between your paired LAN machines.
- **Is Caliris free and can I still use the CLI?** Yes, MIT-licensed open source. Everything Studio edits (`caliris.config.json`) works seamlessly with `npx caliris`.

</details>

---

## Documentation Index

- [Getting Started](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/getting-started.md) — Beginner 9-step graphical walkthrough
- [Environment Manager](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/environment-manager.md) — Automated runtime & dependency setup
- [Local Network Remote Builds](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/remote-builds.md) — Caliris Build Worker setup, discovery & pairing
- [Multi-Device Parallel Builds](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/parallel-builds.md) — Release Builder matrix, snapshot & manifests
- [Application Upgrade Testing Lab](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/upgrade-testing.md) — Isolated SQLite migrations & compatibility checks
- [Secure LAN Application Sharing](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/lan-sharing.md) — Expiring QR links, download page & transfer monitor
- [Troubleshooting](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/troubleshooting.md) — Graphical error recovery reference
- [Architecture](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/architecture.md) — Shared engine, IPC security & worker design

---

## Developer Documentation

For contributors modifying the extension or engine, see [docs/architecture.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/docs/architecture.md) and [CONTRIBUTING.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/CONTRIBUTING.md):

```sh
# Run shared engine tests
npm test

# Typecheck, build, test, and package the VS Code extension
cd caliris-extension
npm run typecheck
npm run build
npm test
npm run package
```

**Keyboard Shortcuts**: `Cmd+Alt+C` / `Ctrl+Alt+C` (Open Studio) · `Cmd+Alt+P` / `Ctrl+Alt+P` (Desktop Preview) · `Cmd+Alt+M` / `Ctrl+Alt+M` (Phone QR Preview) · `Cmd+Alt+B` / `Ctrl+Alt+B` (Build Desktop App)

---

## Roadmap

| Status | Capabilities |
|---|---|
| **Available** | Zero-config project conversion, Light/Dark/High-Contrast UI, Icon Studio, Window & Splash Designer, Menu/Tray editors, SQLite Workbench, Environment Manager, Caliris Build Worker LAN builds, Release Builder parallel orchestration, Upgrade Testing Lab, LAN Application Sharing |
| **Experimental / Partial** | Sidecar packaging for Python/Go/Rust (requires target OS runtime unless precompiled into a binary); Windows & Linux native worker/installer tests executed in CI matrix and mocked host harnesses when physical hardware is unavailable |
| **In Development** | Expanded framework starter templates and deeper telemetry inside Upgrade Testing Lab |
| **Planned** | Published VS Code Marketplace listing (`loftytechlabs-dev.caliris-studio`), automated multi-OS installer test runners in headless VM workers |

---

## Contributing

Contributions, bug reports, cross-platform testing, and documentation improvements are warmly welcomed! Please review [CONTRIBUTING.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/CONTRIBUTING.md) and [SECURITY.md](https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/SECURITY.md) before submitting a pull request.

---

<p align="center">
  <strong>Caliris Studio</strong> · Developed and maintained by <strong>LoftyTech Labs</strong><br />
  <a href="https://github.com/loftytechlabs-dev/caliris">GitHub Repository</a> ·
  <a href="https://www.npmjs.com/package/caliris">Caliris npm Package</a> ·
  <a href="https://github.com/loftytechlabs-dev/caliris/blob/main/caliris-extension/LICENSE">MIT License</a><br /><br />
  <em>If Caliris Studio helps you ship desktop apps faster, consider starring the repository, reporting issues, or contributing a feature.</em>
</p>
