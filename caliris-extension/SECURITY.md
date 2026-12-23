# Security Policy — Caliris Studio

Security is core to Caliris Studio, Caliris Build Worker, and generated Caliris desktop applications. At the same time, **no desktop bundler or LAN build orchestrator is unhackable** — we document both enforced protections and honest system boundaries below.

---

## Implemented Security Controls

### 1. VS Code Webview & Workspace Trust Hardening
- Strict Content Security Policy (`caliris-extension/src/security/csp.ts`) with cryptographic per-render nonces and zero external CDN scripts/styles.
- Validated IPC bridge (`caliris-extension/src/security/messageValidator.ts`) rejecting unknown message types, invalid URLs, or malformed payloads.
- Respects **VS Code Workspace Trust**: Restricted workspaces cannot execute build scripts, install dependencies, start dev previews, launch workers, or run dynamic JS/TS configuration files.
- Secrets entered via **Environment Vars** are stored in **VS Code `SecretStorage`** and automatically scrubbed (`redactSecrets`) from logs, diagnostics, build history, and exported reports.

### 2. Local Network Remote Builds & Device Pairing
- **Explicit Pairing**: Requires temporary expiring 6-character pairing codes, pairing rate limits, and explicit user confirmation on **Caliris Build Worker** — LAN mDNS discovery never grants access automatically.
- **Mutual Authentication & Pinning**: Uses self-signed ECDSA P-256 TLS with SHA-256 certificate fingerprint pinning (`rejectUnauthorized: false` is paired with immediate `secureConnect` fingerprint verification) plus Ed25519 signed headers, timestamps, and anti-replay nonces (`ReplayGuard`).
- **Authorized Operations Only**: Workers expose strictly scoped endpoints (`/v1/info`, `/v1/heartbeat`, `/v1/env/inspect`, `/v1/env/install`, `/v1/builds`, `/v1/builds/:id/*`). Arbitrary remote shell access, remote desktop control, and unrestricted filesystem browsing are never implemented.
- **Archive & Workspace Isolation**: Uploaded project archives strip `node_modules`, `.git`, build outputs, keys, and `.env` files, and reject path traversal (`..`), symlinks escaping the extraction root, and oversized payloads. Builds execute in disposable temp directories with host cloud/signing environment variables stripped (`buildSanitizedBuildEnv`).
- **Immediate Revocation**: Revoking a trusted device immediately invalidates its Ed25519 key and aborts any active jobs belonging to that device.

### 3. Secure LAN Application Sharing
- Only explicitly selected artifact files (verified against SHA-256 baseline checksums) can be downloaded; directory traversal attempts return `404`.
- Invitations use 192-bit random `base64url` tokens, configurable TTL expiration (`410 Gone`), optional single-recipient session binding, optional max-download caps, and immediate revocation (`403 Forbidden`).
- If an underlying artifact changes or is replaced mid-share, downloads fail immediately (`409 Conflict`).

### 4. Generated Desktop Application Hardening
- Built Electron applications enable `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: false`, Electron security fuses (`EnableCookieEncryption`, `EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, disabled `NODE_OPTIONS` / `--inspect`), scoped `window.caliris.fs`, and origin-locked IPC.

---

## Known Limitations & Honest Boundaries

- **Build Script Code Execution**: Running `npm ci` or frontend `buildCommand` executes project code on the build machine. Although Caliris Build Worker runs jobs inside disposable temporary directories with sanitized environment variables, OS-level filesystem/process isolation is not a full hardware virtual machine unless you host the worker inside a VM or container. Keep **Require manual approval before every remote build job** enabled for untrusted projects.
- **LAN Sharing Transport**: Temporary browser share URLs on a local Wi-Fi/LAN use HTTP unless an explicitly trusted TLS certificate/key pair is configured (since browsers do not trust self-signed LAN certificates without custom CA installation). Do not use temporary LAN sharing links across untrusted public networks.
- **Code Signing**: Checksums verify file transfer integrity; they do not replace OS code signing (macOS Developer ID + Notarization, Windows Authenticode).

---

## Reporting a Vulnerability

Please report security issues privately through the repository's GitHub Security Advisories page at **https://github.com/loftytechlabs-dev/caliris/security/advisories** instead of opening a public issue. Include reproduction steps, affected component/version, and impact details so maintainers can investigate and release a fix responsibly.
