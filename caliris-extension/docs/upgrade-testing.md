# Application Upgrade Testing Lab

Verify that upgrading your application from an older release (such as `1.0.0`) to a newer build (`1.1.0`) preserves existing SQLite data, persistent KV preferences, and user files **without touching your real user data**.

![Application Upgrade Testing Lab](../media/screenshots/16-upgrade-testing-lab.png)

---

## Isolated Testing Workflow

1. Choose **Previous Version** and **New Version** from Build History, Release Output, or browse local `.app`/`.zip`/`.dmg`/`.exe`/`.AppImage` paths.
2. Select a test profile (`Standard`, `Strict DB Schema Check`, or `Auto-Update Loopback Feed`) and optional SQLite seed SQL, upgrade migration SQL, and KV JSON fixtures.
3. Click **Run Upgrade Test**. Caliris creates a disposable temporary `userData` directory (`IsolatedUpgradeEnvironment`), seeds fixtures, launches launchable binaries with `--user-data-dir`, executes SQLite migrations (`node:sqlite`), compares before/after schemas and files, tests an isolated local loopback update feed (`latest-mac.yml` / `latest.yml` / `latest-linux.yml` with SHA-512 checks), and cleans up temporary folders automatically.

![Database Migration & Data Preservation Results](../media/screenshots/17-database-migration-results.png)

---

## Report Statuses & Verification Honesty

| Status | Meaning |
|---|---|
| `Preserved` | Existing data, preferences, or startup behavior verified intact |
| `Changed as expected` | Database schema updated cleanly and SQL assertions passed |
| `Unexpectedly changed` / `Missing` | User data, preferences, or checksums failed validation |
| `Migration failed` | SQL migration or SQLite `PRAGMA integrity_check` failed (transaction rolled back cleanly) |
| `Not applicable` | Native binary execution or OS GUI installer step cannot run directly on this host OS/format |

- **Secret Protection**: Encrypted `secureStore` keys are tracked by identifier presence only — plaintext secrets are never decrypted or included in JSON/HTML compatibility reports.
- **Release Gate (Optional)**: Enable **Require passing upgrade test before Release builds** in Testing Lab to block Release Builder starts unless the latest upgrade report passed.
