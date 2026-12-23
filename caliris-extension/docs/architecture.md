# Architecture — Caliris Studio & Shared Engine

Caliris Studio acts as a thin, typed graphical interface in VS Code over one shared Node.js packaging, inspection, and distributed-build engine (`caliris`). Neither the extension nor the CLI duplicates packaging logic.

```mermaid
flowchart TB
  subgraph VSCode["VS Code Workspace"]
    UI["Caliris Studio Webview<br/>(React 19 + TypeScript + VS Code CSS Tokens)"]
    SB["Activity Bar & Sidebar<br/>(SidebarApp + Explorer Context Menus)"]
    Host["Extension Host<br/>(StudioController · StateStore · CSP · MessageValidator)"]
  end

  subgraph Shared["Shared Caliris Engine (src/*.cjs)"]
    Core["caliris.cjs<br/>(Detect · Prepare · Build · Fuses · SQLite/IPC Runtime)"]
    Env["env-manager.cjs<br/>(System/Project Inspection · Managed Node · Cache)"]
    Orch["release-orchestrator.cjs<br/>(Matrix · Scheduler · Snapshot · Manifests)"]
    Upg["upgrade-tester.cjs<br/>(Isolated userData · node:sqlite Migrations · Loopback Updater)"]
    Share["lan-share-server.cjs<br/>(Token Auth · HTTP Range · Download Page)"]
  end

  Worker["Caliris Build Worker<br/>(caliris-worker + build-worker-server.cjs)"]

  UI <-->|"Nonce CSP + Validated IPC"| Host
  SB <-->|"Validated IPC"| Host
  Host --> Core
  Host --> Env
  Host --> Orch
  Host --> Upg
  Host --> Share
  Orch <-->|"mDNS · Pinned TLS + Ed25519 · HTTP Range"| Worker
```

---

## Core Extension Modules

- **`caliris-extension/src/services/studioController.ts`**: Central controller orchestrating workspace discovery, project detection, builds, previews, diagnostics, devices, releases, upgrade tests, and LAN sharing.
- **`caliris-extension/src/services/remoteBuildService.ts`**: Manages Ed25519 studio identity (stored in VS Code `SecretStorage`), LAN mDNS discovery, pairing, remote environment checks, and artifact downloads.
- **`caliris-extension/src/services/releaseEcosystemService.ts`**: Connects Extension Host directly to `release-orchestrator.cjs`, `upgrade-tester.cjs`, and `lan-share-server.cjs`.
- **`caliris-extension/src/security/messageValidator.ts` & `csp.ts`**: Strict webview message allowlisting and nonce-based CSP enforcement without Node.js integration in the browser UI.
- **`caliris-extension/webview/src/`**: Modular React 19 UI built with Vite (`Caliris` emerald design tokens + VS Code theme variables for automatic Light, Dark, and High-Contrast support).
