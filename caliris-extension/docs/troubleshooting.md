# Troubleshooting Guide

Every workflow error in Caliris Studio displays a plain-language summary (**What happened**, **Likely cause**, **How to resolve**) alongside direct recovery buttons. You can inspect full timestamped engine/build streams under the **Logs** tab or click **Export Sanitized Diagnostics**.

![Diagnostics & Unified Developer Console](../media/screenshots/20-history-console-diagnostics.png)

---

| Problem | Likely Cause | Graphical Resolution in Caliris Studio |
|---|---|---|
| **Project not detected** | Workspace root lacks `index.html`, `package.json`, or server entry, or app sits inside a subfolder | Click **Open Folder** to open the app subfolder directly, or click **Create New Project** |
| **Node.js missing or outdated** | No `node >= 22.12.0` found on `PATH` | Click **Environment → Check Environment → Install Managed Node.js** |
| **Project dependencies missing** | Freshly cloned repo has no `node_modules` directory | Click **Install Dependencies** banner or row button (runs reproducible lockfile install) |
| **Preview does not start** | Port conflict, missing dev script, or **Restricted Workspace** mode | Trust workspace in VS Code, check **Logs → Frontend/Backend**, or change port in Settings |
| **Remote worker not discovered** | Different subnets, Guest Wi-Fi AP isolation, or sharing stopped | Ensure **Start Sharing** is active in **Caliris Build Worker** and both devices share the same non-isolated LAN; enter IP + port manually in **Build Devices** |
| **Firewall blocking connection** | OS firewall blocks worker HTTPS port (`48720`) or mobile preview port (`4173`) | Allow Node / Caliris Build Worker on private/local networks when prompted by OS firewall |
| **Unsupported build target** | Trying to build a Windows NSIS `.exe` directly on macOS without a Windows worker | Select an online paired **Windows** Caliris Build Worker in **Build Devices** / **Release Builder**, or generate a GitHub Actions workflow under **Settings → Signing & CI** |
| **Invalid application icon** | Corrupted file or unsupported non-PNG/SVG/ICO/ICNS image | Open **Settings → App Icon Studio**, select a clean square PNG (recommended `1024×1024`) or SVG |
| **Upgrade migration test failed** | Invalid SQL syntax, missing column/table, or SQL assertion mismatch | Review **Testing Lab → Database Migrations & View Logs**; Caliris automatically rolls back failed test SQL in the isolated temp DB |
| **Sharing link expired or revoked** | Invitation TTL elapsed, max downloads hit, or revoked by host | Click **+30m**, **New Link**, or start a new share under **App Sharing** |
| **OS SmartScreen / Gatekeeper warning** | Packaged app was not signed with Developer ID / Authenticode | Configure signing in **Settings → Signing & CI** (`signing` config) for public distribution |
| **Windows: `npm.ps1 cannot be loaded` / script disabled** | Default Windows PowerShell `ExecutionPolicy` blocks `.ps1` shims | Caliris Studio uses `cmd.exe` + `npm.cmd` and **Install Node.js** automatically so you avoid PowerShell; if running manual terminal commands, switch terminal to **Command Prompt (`cmd.exe`)** or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| **Windows: `node`/`npm` missing after install** | VS Code started before Node updated the Windows `PATH` | Click **Environment → Check Again** or **Install Node.js** (portable SHA-256 runtime in `%USERPROFILE%\.caliris\runtimes\node`), or restart VS Code |
