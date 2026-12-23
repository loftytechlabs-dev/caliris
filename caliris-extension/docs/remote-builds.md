# Local Network Remote Builds (Caliris Build Worker)

Build Windows installers from macOS, macOS DMGs from Windows, or Linux AppImages from anywhere on your **same Wi-Fi or wired LAN** — with zero cloud servers, accounts, or router port forwarding.

```mermaid
flowchart LR
  Mac["Developer Computer<br/>(Caliris Studio in VS Code)"] -->|"1. mDNS Discovery / IP<br/>2. Explicit Code + Ed25519 Pairing"| Net["Local Wi-Fi / LAN<br/>(TLS + SHA-256 Cert Pinning)"]
  Net -->|"3. Encrypted Snapshot Upload<br/>(No secrets or node_modules)"| Worker["Caliris Build Worker<br/>(Windows / macOS / Linux)"]
  Worker -->|"4. Owner Approval + Disposable Temp Dir<br/>5. Clean Dependency Install & Packaging"| Art["Signed / Verified Artifact"]
  Art -->|"6. HTTP Range Download + SHA-256 Check"| Mac
```

---

## Step-by-Step Remote Build Setup

1. **Install & Launch Caliris Build Worker** on the remote computer (`Caliris Build Worker.app` / `.dmg`, Windows executable, or Linux package).

![Caliris Build Worker Companion App](../media/screenshots/09-caliris-build-worker.png)

2. **Connect both computers** to the same local Wi-Fi or wired Ethernet network.
3. Click **Start Sharing** inside Caliris Build Worker, then click **Generate Pairing Code** (temporary 6-character code, valid for 2 minutes).
4. In **Caliris Studio → Build Devices**, click **Scan Local Network** (or enter the worker IP/port manually).

![Build Devices & LAN Discovery](../media/screenshots/10-device-discovery.png)

5. Enter the temporary pairing code, click **Pair Device**, and click **Approve** inside the Caliris Build Worker window to establish mutual **Ed25519 + TLS certificate-pinned** trust.
6. Select the newly paired device anywhere in Studio — click **Check Environment** to inspect its OS toolchain remotely, and install missing project dependencies if needed (with worker owner approval).
7. Click **Build on &lt;Device&gt;** to upload only approved source/config/lockfile assets, monitor live streamed build logs, and automatically pull the SHA-256-verified installer back to your workspace.

![Remote Build Execution](../media/screenshots/12-remote-build-execution.png)

---

## Network & Security Notes

- **Discovery restrictions**: Guest Wi-Fi networks with AP/client isolation block mDNS multicast (`224.0.0.251:5353`) and direct LAN connections; use a non-isolated local network and enter IP/port manually if mDNS is filtered.
- **No arbitrary remote shell**: The worker rejects path traversal, symlinks, `.env`/private keys, and arbitrary host shell commands.
- **Revocation**: Clicking **Revoke** on Caliris Build Worker immediately removes device access and cancels any running jobs from that client.
