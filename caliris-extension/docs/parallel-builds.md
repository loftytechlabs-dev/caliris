# Multi-Device Parallel Builds (Release Builder)

Generate distributable packages for macOS, Windows, and Linux simultaneously from **one immutable source snapshot** using **Release Builder**.

![Multi-Device Parallel Builds Live Dashboard](../media/screenshots/13-multi-device-parallel-builds.png)

---

## How Parallel Orchestration Works

1. **Target Build Matrix (`BuildMatrixService`)**: Automatically lists compatible targets for your local machine and every paired online **Caliris Build Worker**.
2. **Automatic or Manual Scheduling (`DeviceScheduler`)**: Matches targets to compatible, available hosts based on OS/architecture compatibility, online state, readiness, CPU cores, free RAM, and per-device concurrency limits.
3. **Immutable Release Snapshot (`ReleaseSnapshotService`)**: Captures source files, lockfiles, and non-secret configuration into a compressed bundle and computes its cryptographic SHA-256 digest (`snapshotSha256`) before dispatching jobs, preventing mid-build edits from drifting target outputs.
4. **Independent Job Isolation (`BuildOrchestrator`)**:
   - Tracks explicit states from `Queued` through `Transferring project`, `Installing dependencies`, `Packaging application`, `Generating installer`, `Transferring artifact`, and `Verifying artifact` to `Completed`, `Failed`, or `Cancelled`.
   - Polls worker heartbeats and streams live SSE build logs per target.
   - **Fault isolation**: A Windows build failure or manual target cancellation never aborts macOS or Linux jobs.
   - **One-click retry**: Retry failed or cancelled targets using the same immutable snapshot.
5. **Unified Release Output (`ReleaseManifestService`)**: Collects verified artifacts into:

```text
releases/Notes-Studio-1.1.0/
├── darwin-arm64/
├── win32-x64/
├── linux-x64/
├── manifest.json
└── checksums.sha256
```

![Completed Build Output and Artifacts](../media/screenshots/15-build-output-artifacts.png)
