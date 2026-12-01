# Vibe Study desktop (Rust)

Native window around the web app, built with [Tauri](https://tauri.app) (Rust + the system WebView).
It replaces the old Electron build: a few MB to download instead of ~100 MB, and less memory.

- Windows: WebView2 (built into Windows 10/11)
- Linux: WebKitGTK

## Build

GitHub Actions builds it: **Actions → Desktop app → Run workflow**. The installers land in a GitHub release.

Locally:

```bash
cd desktop
npx @tauri-apps/cli@^2 build
```

The app loads https://to-do-virid-beta.vercel.app, so web updates reach the desktop app without a new install.
