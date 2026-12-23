# Contributing to Caliris Studio

Thank you for helping improve **Caliris Studio** and the shared **Caliris** desktop packaging engine by **LoftyTech Labs**!

Caliris Studio is open-source under the [MIT License](LICENSE). Contributions from beginners, UI designers, QA testers, and experienced systems engineers are welcome.

---

## Ways to Contribute

- **Report bugs & edge cases**: Include OS, architecture, VS Code version, Node.js version, framework stack, and exported sanitized logs (**Logs → Export Sanitized Diagnostics**).
- **Test across operating systems**: Verify packaging, installers (`.exe` NSIS, `.dmg`, `.AppImage`, `.deb`), and Caliris Build Worker pairing on Windows and Linux hosts.
- **Improve framework auto-detection**: Expand detection and build/dev heuristics in `src/engine-api.cjs` and `src/caliris.cjs`.
- **Enhance UI & Accessibility**: Refine React components, VS Code theme token adaptation, and responsive layouts inside `caliris-extension/webview/src/`.
- **Improve documentation & starter examples**: Clarify beginner guides, troubleshooting steps, and runnable templates.
- **Report security issues responsibly**: Follow [SECURITY.md](SECURITY.md) instead of opening public issues for security vulnerabilities.

---

## Repository Structure

```text
project/
├── bin/caliris.cjs               # Caliris CLI dispatcher
├── src/
│   ├── caliris.cjs               # Shared desktop packaging, Electron runtime, fuses, SQLite & bridges
│   ├── engine-api.cjs            # Framework detection, diagnostics, icon studio, schema validation
│   ├── env-manager.cjs           # Cross-platform Environment Manager & managed runtime installer
│   ├── mobile-server.cjs         # LAN QR mobile forwarder & /__caliris inspector
│   ├── remote-protocol.cjs       # TLS cert pinning, Ed25519 identity, mDNS discovery, safe bundle transfer
│   ├── remote-client.cjs         # Signed LAN worker client & HTTP Range resumable downloader
│   ├── build-worker-server.cjs   # HTTPS worker endpoint & isolated job runner
│   ├── release-orchestrator.cjs  # Multi-device parallel release matrix, scheduler & manifest builder
│   ├── upgrade-tester.cjs        # Isolated upgrade testing lab, SQLite migration & updater verifier
│   └── lan-share-server.cjs      # Expiring-token LAN application sharing server
├── caliris-worker/               # Companion desktop app (Caliris Build Worker)
└── caliris-extension/            # VS Code extension host, webview UI, media, docs & tests
```

---

## Local Development Setup

### Prerequisites

- **Node.js 22.12+** and **npm 10+**
- **VS Code 1.96+**

### Install, Build, Typecheck & Test

```sh
# 1. Run core engine & CLI tests (from repository root)
npm install
npm test

# 2. Build & test the VS Code extension
cd caliris-extension
npm install
npm run typecheck
npm run build
npm test

# 3. Package a local VSIX installer
npm run package
```

### Pull Request Guidelines

1. Keep existing CLI commands and `caliris.config.*` schemas backward-compatible.
2. Add or update automated tests under `test/` or `caliris-extension/tests/` for behavioral changes.
3. Verify `npm test`, `caliris-extension/npm run typecheck`, and `caliris-extension/npm test` pass cleanly before opening a PR.
4. Never commit real credentials, certificates, `.env` secrets, or unredacted personal paths.
