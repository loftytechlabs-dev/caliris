# Getting Started with Caliris Studio

Follow these steps to turn an existing website or web project into a desktop application inside Visual Studio Code — **no terminal commands required**.

---

## Step 1 — Install Caliris Studio

- **From VS Code Marketplace**: Search for **Caliris Studio** (`loftytechlabs-dev.caliris-studio`) in the Extensions sidebar and click **Install**.
- **From a `.vsix` package**: Open the Extensions view (`Cmd+Shift+X` / `Ctrl+Shift+X`), click `...` (`Views and More Actions`), choose **Install from VSIX…**, and select `caliris-studio-1.0.0.vsix`.

---

## Step 2 — Open Your Web Project

Open any web folder in VS Code (`File → Open Folder…`). Supported layouts include plain `index.html`, React, Vite, Vue, SvelteKit, Next.js, Astro, Express, Fastify, or Python/Go/Rust sidecars.

> **Workspace Trust**: Make sure you trust the workspace folder so Caliris Studio can run local development servers and packagers safely.

---

## Step 3 — Open Caliris Studio from the Activity Bar

Click the green **Caliris Mantis** icon in the VS Code Activity Bar on the left, then click **Open Studio** (or press `Cmd+Alt+C` / `Ctrl+Alt+C`).

![Caliris Studio Beginner View — Light Theme](../media/screenshots/01-studio-light.png)

Caliris Studio automatically detects:
- Your project framework and entry point
- Package manager and lockfile (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`)
- Existing `caliris.config.*` settings and icons

---

## Step 4 — Check Your Environment

Click **Check Environment** in the top header bar.

![Caliris Studio Environment Manager](../media/screenshots/07-environment-manager.png)

If Node.js, project dependencies, or the Electron runtime are missing, click the green **Install** / **Download** button beside the missing component to install and verify it graphically.

---

## Step 5 — Customize Name & Icon

In the left **App details** panel:
1. Type your desired **App name** (for example, `Notes Studio`).
2. Click **Upload icon** or **Icon Studio** to import a `.png` or `.svg` image and adjust padding/background colors.

---

## Step 6 — Preview Live (Desktop & Mobile QR)

- **Desktop Preview**: Click **Open desktop preview** in the bottom bar (or `Preview Desktop App` in the sidebar) to launch your app in a real Electron window.
- **Phone Preview**: Switch the top-right preview toggle to **Mobile** (or click **Preview on phone**) and scan the QR code with your phone camera on the same Wi-Fi network.

![Mobile QR Preview Studio](../media/screenshots/04-mobile-qr-preview.png)

---

## Step 7 — Build Your Desktop Application

Click **Build Desktop App** at the bottom right. Caliris runs preflight checks, builds your frontend/backend, bundles Electron, and generates an installer or app bundle.

When complete, click **Open Output Folder** to inspect your executable or installer, or click **Share Application** to send it to teammates on your local Wi-Fi.
