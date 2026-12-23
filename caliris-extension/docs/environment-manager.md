# Environment Manager & Tooling Setup

The **Environment Manager** inspects every requirement needed to preview and package desktop applications — both on **This Computer** and on any **paired Caliris Build Worker** over your LAN.

![Environment Manager Dashboard](../media/screenshots/07-environment-manager.png)

---

## Requirement Categories

| Category | Checked Components | Purpose |
|---|---|---|
| **Core Requirements** | Node.js, npm / pnpm / yarn, Caliris Engine, Electron Runtime | Core runtime needed to preview and package desktop apps |
| **Project Requirements** | `node_modules` dependencies, lockfile (`package-lock.json` / `pnpm-lock.yaml` / `yarn.lock`), framework scripts, backend entry | Project-specific build and runtime prerequisites |
| **System Requirements** | OS & architecture, free storage space, Xcode Command Line Tools (macOS), compiler toolchain | Host packaging compatibility and installer tools |
| **Optional Requirements** | Git, Python, CMake, Rust, Go | Shown when optional or required by configured sidecars/native addons |

---

## Handling Missing Tools Graphically

![Installing Missing Electron Runtime](../media/screenshots/08-missing-dependency-install.png)

Available statuses in the compact dashboard table:
- **Ready**: Verified installed and compatible.
- **Missing / Outdated / Incompatible**: Displays an actionable **Install**, **Download**, or **Guided Setup** button right on the row.
- **Downloading / Installing**: Streams live download percentages (`bytes / totalBytes`) and supports **Cancel**.
- **Needs Permission / Restart Required**: Guides you through OS installers (such as Xcode Command Line Tools or Windows Build Tools / Winget) when silent elevation is blocked.

### Managed Build Environments & Verification
- Managed portable Node.js downloads verify `SHASUMS256.txt` SHA-256 digests from official `nodejs.org` releases before extraction.
- Dependencies install reproducibly using immutable/frozen lockfile workflows (`npm ci` when a lockfile is present) without overwriting your global Node.js installation.
- Click **Clear Unused Cache** at any time to reclaim disk space from downloaded archives not used by active builds.
