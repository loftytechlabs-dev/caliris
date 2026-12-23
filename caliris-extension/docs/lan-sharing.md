# Secure LAN Application Sharing

Distribute built desktop installers or full multi-platform releases to teammates on your local Wi-Fi or LAN with expiring invitations, QR codes, SHA-256 verification, and live transfer tracking.

![Secure LAN App Sharing Panel](../media/screenshots/18-lan-app-sharing.png)

---

## Sharing Controls & Security

- **Explicit Artifact Allowlist**: Only the specific installer files you choose to share can be downloaded (directory traversal returns `404`; siblings and workspace files are inaccessible).
- **Expiring High-Entropy Tokens**: Every invitation generates a cryptographic 192-bit `base64url` token with selectable expiration (`15m` to `4h`+, auto-stopping the HTTP server when expired or revoked).
- **Access Policies**: Choose between **Explicitly Invited Link** (browser/QR) or **Trusted Paired Devices Only**, enable **Single-recipient invitation**, or set a **Max Downloads** cap.
- **HTTP Range Resume**: Interrupted transfers can resume within an authorized download session cleanly via HTTP `206 Partial Content`.
- **Tamper Guard (`ArtifactIntegrityService`)**: Checksums are verified against release manifests before sharing and re-checked per download (`409 Conflict` if modified mid-session).

![Caliris Local Download Page](../media/screenshots/19-local-download-page.png)

### Platform-Aware Local Download Page
- Automatically suggests a matching desktop installer from the recipient's browser OS while keeping manual platform downloads available.
- Displays a clear informational notice when opened on iOS/Android explaining that desktop installers cannot run natively on mobile phones.
- Reminds recipients honestly that SHA-256 checksums verify transfer integrity and do not replace OS code signing.
