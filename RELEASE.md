# Mantis release gates

Mantis is a prototype. Do not publish it as a production desktop-app builder until these gates pass.

1. **Engine ownership and security:** replace the archived Verso browser or maintain a reviewed fork. Resolve the [Tauri Verso runtime's origin-check limitation](https://github.com/versotile-org/tauri-runtime-verso#security) and run a security review of navigation, local HTTP serving, and backend access.
2. **Visible app tests:** on each supported operating system, launch packaged plain HTML, React/Vite, Vue/Vite, and Express apps. Verify their rendered windows and representative interactions, not only build success or HTTP responses.
3. **Simple installation:** provide working, versioned native runtimes for every advertised platform so end users need only Node and one CLI command. The earlier macOS prebuilt route opened a blank window and is disabled.
4. **Distribution:** produce installers where appropriate, sign Windows binaries, and sign and notarize macOS apps with release credentials. Test installation and first launch on clean machines.
5. **Dependency and license review:** audit the bundled native engine and Node dependencies, and include complete required third-party notices and source availability information with distributed binaries.
6. **Automated verification:** run the repository CI matrix on x64 macOS, Windows, and Linux and add an Apple Silicon macOS job. Keep failed platforms out of release claims.

Local checks today: `npm test`, `npm audit --omit=dev --audit-level=high`, and `npm pack`. The CI workflow builds the examples on x64 macOS, Windows, and Linux when connected to a GitHub repository.
