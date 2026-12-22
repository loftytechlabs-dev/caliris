# Caliris release gates

Before distributing packaged apps or publishing `caliris` broadly to npm, verify these gates:

1. **Cross-OS verification:** Run the CI workflow ([.github/workflows/build-examples.yml](.github/workflows/build-examples.yml)) on macOS, Windows, and Linux to verify `caliris doctor`, packaging, and `scripts/ci-smoke.cjs` runtime launches across plain HTML, React/Vite, Express, and Notes examples.
2. **Code signing & installers:** Configure signing credentials (`CALIRIS_MAC_IDENTITY` / `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` on macOS, `CSC_LINK` / `CSC_KEY_PASSWORD` on Windows) and verify `.dmg`, NSIS `.exe` (requires `makensis`), and `.deb` (requires `dpkg-deb`) installer artifacts on target OSes.
3. **Backend native addons:** Test projects that include native Node addons (e.g. SQLite/bcrypt) compiled for the target Electron ABI and OS/architecture.
4. **Security & license audit:** Run `npm test` and `npm audit --omit=dev --audit-level=critical` (and review any build-time transitive advisories such as `plist` in `@electron/packager`), and include third-party Chromium/Electron license notices alongside distributed app bundles.
