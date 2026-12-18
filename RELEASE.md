# Mantis release gates

Before distributing packaged apps or publishing `mantis-desktop` broadly to npm, verify these gates:

1. **Cross-OS verification:** Run the CI workflow ([.github/workflows/build-examples.yml](.github/workflows/build-examples.yml)) on macOS, Windows, and Linux and verify launched windows across plain HTML, React/Vite, Express, and Notes examples.
2. **Code signing & installers:** Add macOS signing/notarization, Windows Authenticode signing, and OS installer targets (`.dmg`, `.nsis`/`.msi`, `.deb`/`.AppImage`) for end-user distribution.
3. **Backend native addons:** Test projects that include native Node addons (e.g. SQLite/bcrypt) across target OS/architectures.
4. **Security & license audit:** Run `npm test` and `npm audit --omit=dev --audit-level=high`, and include third-party Chromium/Electron license notices alongside distributed app bundles.
