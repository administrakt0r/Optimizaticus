# Optimizaticus

**Optimizaticus** is a cross-platform desktop system optimizer, container & build cache cleaner, large-file analyzer, bulk uninstaller, and maintenance console for **Linux** and **Windows**.

> **Downloads & Releases:** https://github.com/administrakt0r/Optimizaticus/releases  
> **Full Feature Manual:** [docs/FEATURES.md](./docs/FEATURES.md)

## Key Features

- **Docker, Podman & BuildKit Cleaner** ([Docs](./docs/FEATURES.md#container-cleaner)) — Inspect real container disk usage (`system df`), safely purge unused BuildKit build caches, dangling `<none>` images, stopped containers, unused networks, and (with explicit opt-in) unused images or volumes. Detects Windows WSL2 Docker VHDX footprint and rootless Podman storage.
- **Developer & Build Tool Caches** ([Docs](./docs/FEATURES.md#dev-build-caches)) — Clean `npm`, `pnpm`, `Yarn`, `Bun`, `pip`, `uv`, `Poetry`, `Cargo`, `Go`, `Gradle`, `Maven`, `NuGet`, `Composer`, `ccache`/`sccache`, `Electron`, `Playwright`, `Cypress`, unused Flatpak runtimes, and GPU shader caches.
- **Project Build Artifacts Scanner** ([Docs](./docs/FEATURES.md#project-build-artifacts)) — Discover stale `node_modules`, Rust/Maven `target`, `.next`, `dist`, `build`, `__pycache__`, and `.venv` folders with sibling manifest verification before flagging generic directory names.
- **Largest Files on Disk Scanner** ([Docs](./docs/FEATURES.md#largest-files-scanner)) — Asynchronously rank and filter the largest individual files on disk by category (*Disk/VM Images*, *Archives*, *Containers & AI Models*, *Installers*, *Logs/Dumps*, *Media*) with Reveal in Folder, Move to Trash (safe default), and `pathGuard`-protected deletion.
- **System Caches, OS Repair & TRIM** ([Docs](./docs/FEATURES.md#repair-system-caches)) — Clean temp files, thumbnails, crash dumps, APT archives, and systemd journals (>7 days); run `dpkg --audit`, `fstrim -av`, `SFC /scannow`, and `DISM /RestoreHealth`.
- **Unified Loading Modal & Offline Feature Guides** — Every heavy scan, purge, or download opens a native HTML `<dialog>` progress modal with live logs, elapsed timer, and plain-English explanation of what is happening. Every feature includes contextual **`? How this works`** links synced with [`docs/FEATURES.md`](./docs/FEATURES.md).
- **Public GitHub Releases Updater** ([Docs](./docs/FEATURES.md#github-updates)) — Check for new Optimizaticus versions directly from this public repository and download platform installers (`.AppImage`/`.deb`, `.exe`/`.msi`) with automatic SHA-256 verification.
- **Additional System Suites** — [System Tweaks & Presets](./docs/FEATURES.md#system-tweaks), [Bulk Uninstaller](./docs/FEATURES.md#uninstaller-leftovers), [Startup & Services](./docs/FEATURES.md#startup-services), [Folder Space & Duplicates](./docs/FEATURES.md#disk-usage-duplicates), [Secure Wipe](./docs/FEATURES.md#secure-wipe), [Processes & Network Audit](./docs/FEATURES.md#process-network-security), and [Backups & Tamper-Evident Audit Log](./docs/FEATURES.md#backups-audit).

## Security Architecture

- **Strict Renderer CSP** (`connect-src 'none'`) — All network access (GitHub update checks & verified asset downloads) runs strictly inside Electron’s main process over TLS 1.2+.
- **Argv-Only Process Execution** — External commands (`docker`, `podman`, `nerdctl`, `journalctl`, `flatpak`, `apt-get`, etc.) use `execFile`/`spawn` with `shell: false` and hardcoded argument arrays.
- **`pathGuard` Safety Boundaries** — Blocks OS system roots, symlinks, `..` traversal, UNC paths, swap/hibernation files, `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.kube`, keyrings, and Optimizaticus data directories.
- **SHA-256 Verified Downloads & Audit Chain** — Downloaded release installers are verified against GitHub digests or `SHA256SUMS.txt` before saving, and maintenance actions are logged in a SHA-256 hash-chained audit log.

## Speed and Space

One-click safe tweaks, a reviewed one-click disk clean, and a list of what is using your RAM. Every feature is described in [docs/FEATURES.md](docs/FEATURES.md).

## Automatic Updates

Copies run from source check `main` at start and every 4 hours, rebuild when there is something new, and offer a restart. A failed build restores the previous version, and local changes are never overwritten. Both behaviours can be switched off under **Updates & Settings**. Installed packages check for new releases instead.

Updating from source runs whatever is on `main`, so keep the GitHub account protected with two-factor sign-in.

## Quick Launch & Development

### Run Prebuilt Launcher
- **Linux:** `./launchLinux`
- **Windows:** `launchWindows.exe`

### Build & Test From Source
```bash
cd app
npm install
npm run typecheck
npm test
npm run build
npm start
```

### Packaging Installers
```bash
cd app
npm run package:linux   # Produces AppImage + deb in app/dist-packages/
npm run package:win     # Produces NSIS + portable .exe in app/dist-packages/
```

Releases are built and published automatically via [`.github/workflows/release.yml`](./.github/workflows/release.yml) when pushing `v*` tags.

## License

MIT
