# Optimizaticus Feature Documentation

Welcome to the official feature manual for **Optimizaticus**. Every button, scanner, and cleaner inside the desktop app links directly to its corresponding section below.

> Repository & Releases: https://github.com/administrakt0r/Optimizaticus/releases

## Risk Level Legend

| Badge | Meaning |
| --- | --- |
| **Safe** | Regenerable caches, temporary files, dangling build layers, or read-only checks. Minimal or zero downside. |
| **Caution** | May require re-downloading packages/images/browsers or affects OS startup/settings. Review before running. |
| **Risky** | Permanent/irreversible actions (such as unmounted container volumes or secure file wiping). Never pre-selected by default. |
| **Info** | Read-only diagnostics, telemetry, or audit inspection. |

## Table of Contents

- [Overview & System Health Check](#overview-health)
- [System Tweaks & Presets](#system-tweaks)
- [Bulk Uninstaller & Leftover Cleaner](#uninstaller-leftovers)
- [Startup Items & Services Manager](#startup-services)
- [System Caches, Logs & OS Repair](#repair-system-caches)
- [Developer & Build Tool Caches](#dev-build-caches)
- [Docker, Podman & BuildKit Cleaner](#container-cleaner)
- [Project Build Artifacts Scanner](#project-build-artifacts)
- [Largest Files on Disk Scanner](#largest-files-scanner)
- [Folder Space Usage & Duplicate Finder](#disk-usage-duplicates)
- [Secure File Wipe & Free-Space Zeroing](#secure-wipe)
- [Browser Extensions & Context Menus](#browser-plugins)
- [OS Restore Points & Snapshots](#restore-points)
- [Processes & Network Exposure Audit](#process-network-security)
- [Drivers, Software Updates & Health](#drivers-software-updates)
- [Backups, Rollback & Tamper-Evident Audit Log](#backups-audit)
- [GitHub Releases App Updater & Verification](#github-updates)

---

<a id="overview-health"></a>
## Overview & System Health Check

Live hardware telemetry (CPU, RAM, disk, battery on laptops) plus a one-click system health check scoring security, performance, and maintenance readiness. Completely read-only.

- **Linux**: Reads `/proc/stat`, `/proc/meminfo`, `df`, and `/sys/class/power_supply`.
- **Windows**: Uses OS telemetry and non-destructive PowerShell/CIM queries.

---

<a id="system-tweaks"></a>
## System Tweaks & Presets

Curated, reversible OS tuning presets (`Recommended`, `Laptop Battery`, `Gaming Latency`, `Enterprise Hardened`, `Minimal`) with dry-run previews.

- Every tweak batch creates an automatic JSON baseline snapshot first so you can roll back from **Backups & Audit**.
- All privileged commands run with explicit argument arrays (`shell: false`).

---

<a id="uninstaller-leftovers"></a>
## Bulk Uninstaller & Leftover Cleaner

Remove multiple installed apps cleanly and scan for leftover config/cache folders.

- Core OS packages (`systemd`, `dpkg`, `apt`, kernel packages, etc.) are locked against accidental removal.
- Leftover paths are checked by `pathGuard` before deletion.

---

<a id="startup-services"></a>
## Startup Items & Services Manager

Audit login startup entries and background services. Protected OS daemons cannot be disabled; optional services are clearly labeled.

- **Linux**: `~/.config/autostart/*.desktop` and `systemctl list-unit-files`.
- **Windows**: Run registry keys, Startup folders, and Windows Services.

---

<a id="repair-system-caches"></a>
## System Caches, Logs & OS Repair

Clears OS temporary files, thumbnails, crash reports, package archives, and old diagnostic logs, and runs OS integrity/SSD repair tools.

- **Linux**: `~/.cache/thumbnails`, `~/.cache/apport`, `apt-get clean`, `journalctl --vacuum-time=7d`, `dpkg --audit`, and `fstrim -av`.
- **Windows**: `%TEMP%`, WER crash reports, optional Windows Update download cache (`C:\Windows\SoftwareDistribution\Download`), `sfc /scannow`, and `DISM /RestoreHealth`.
- **Safety**: Locked in-use files are skipped; every deletion path passes `pathGuard`.

---

<a id="dev-build-caches"></a>
## Developer & Build Tool Caches

Detects and purges heavy global developer, compiler, toolchain, and GPU shader caches:

| Category | Targets Inspected |
| --- | --- |
| **Package Managers** | `npm`, `pnpm` store (`caution`), `Yarn`, `Bun`, `pip`, `uv`, `Poetry`, `Composer`, unused Flatpak runtimes |
| **Compiler & Build Caches** | `Cargo` registry/git cache, `Go` build & module cache, `Gradle` caches (`caution`), `Maven` `.m2/repository` (`caution`), `NuGet`, `ccache`, `sccache` |
| **Toolchain Binaries** | `Electron` cache, `electron-builder` cache, `Playwright` browsers, `Cypress` binary cache |
| **GPU Shader Caches** | Mesa shader cache (Linux), NVIDIA ComputeCache / DXCache, DirectX `D3DSCache` (Windows) |

Safe caches regenerate automatically. Caution caches may require internet access on your next build or test run.

---

<a id="container-cleaner"></a>
## Docker, Podman & BuildKit Cleaner

Connects directly to installed container engines (**Docker**, **Podman**, **nerdctl / containerd**) to inspect real disk usage and reclaim wasted build layers.

- **BuildKit Cache (Unused)** — `builder prune -f` (`Safe`)
- **BuildKit Cache (All Layers)** — `builder prune -a -f` (`Caution`)
- **Dangling Images (`<none>`)** — `image prune -f` (`Safe`)
- **All Unused Images** — `image prune -a -f` (`Caution`)
- **Stopped Containers** — `container prune -f` (`Safe`)
- **Unused Networks** — `network prune -f` (`Safe`)
- **Unused Local Volumes** — `volume prune -f` (`Risky` — **never auto-selected** because unmounted volumes may hold database data)
- **Storage Info**: On Windows, reports Docker Desktop WSL2 virtual disk size (`ext4.vhdx` / `docker_data.vhdx`) with compaction guidance. On Linux, reports rootless Podman storage size (`~/.local/share/containers/storage`).

---

<a id="project-build-artifacts"></a>
## Project Build Artifacts Scanner

Scans a chosen workspace folder for heavy regenerable project outputs (`node_modules`, `.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.vite`, `.parcel-cache`, `__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `.gradle`, `target`, `dist`, `build`, `out`, `bin`, `obj`, `.venv`/`venv`).

- Generic folder names (`target`, `dist`, `build`, `bin`, `obj`, `.venv`) are **only** flagged when a sibling project manifest (`Cargo.toml`, `package.json`, `pom.xml`, `pyproject.toml`, `CMakeLists.txt`, `*.csproj`, etc.) exists in the parent directory.
- Does not recurse into matched artifact directories to avoid double-counting nested `node_modules`.
- Highlights **stale projects (30+ days old)** and defaults removal to **Move to Trash / Recycle Bin**.

---

<a id="largest-files-scanner"></a>
## Largest Files on Disk Scanner

Finds and ranks the biggest individual files in any chosen folder or drive, categorized automatically:

- **Disk & VM Images**: `.iso`, `.img`, `.vhdx`, `.vhd`, `.vmdk`, `.vdi`, `.qcow2`, `.ova`, `.ovf`
- **Archives**: `.zip`, `.tar`, `.gz`, `.tgz`, `.xz`, `.bz2`, `.7z`, `.rar`, `.zst`, `.bak`, `.sql`
- **Containers & AI Models**: `.gguf`, `.safetensors`, `.onnx`, `.pt`, `.pth`, `.ckpt`, `.oci`
- **Installers**: `.exe`, `.msi`, `.deb`, `.rpm`, `.AppImage`, `.dmg`, `.pkg`, `.flatpak`, `.snap`
- **Logs & Dumps**: `.log`, `.dmp`, `.mdmp`, `.core`, `.har`, `.pcap`, `.crash`
- **Media**: `.mp4`, `.mkv`, `.mov`, `.avi`, `.webm`, `.wav`, `.flac`, `.raw`, `.psd`

**Safety Guarantees**: `isProtectedLargeFilePath` blocks OS directories (`/usr`, `/bin`, `/etc`, `/lib`, `/boot`, `/var/lib`, `C:\Windows`, `Program Files`), swap/hibernation files, `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.kube`, keyrings, and Optimizaticus data. Default deletion mode is **Move to Trash / Recycle Bin**.

---

<a id="disk-usage-duplicates"></a>
## Folder Space Usage & Duplicate Finder

Visualizes top-level directory sizes and finds byte-identical duplicate files using size bucketing plus SHA-256 content hashing. Read-only until you choose files to remove.

---

<a id="secure-wipe"></a>
## Secure File Wipe & Free-Space Zeroing

Overwrites sensitive files with bounded passes before unlinking, or zeroes unallocated free space within a capped size limit. **Permanent and irreversible**; note that SSD wear-leveling means full-disk encryption remains the strongest protection for flash storage.

---

<a id="browser-plugins"></a>
## Browser Extensions & Context Menus

Inspects installed browser extensions and desktop context menu entries without accessing saved passwords, cookies, or browsing history.

---

<a id="restore-points"></a>
## OS Restore Points & Snapshots

Create and manage OS-level system restore checkpoints (Timeshift / Snapper on Linux, Windows System Restore on Windows).

---

<a id="process-network-security"></a>
## Processes & Network Exposure Audit

Inspect running processes, CPU/memory usage, and listening TCP/UDP ports bound to local or external interfaces. Always double-check process names before terminating.

---

<a id="drivers-software-updates"></a>
## Drivers, Software Updates & Health

Lists available OS software and driver/firmware updates via official package managers (`apt`, `fwupdmgr`, `flatpak`, `winget`).

---

<a id="backups-audit"></a>
## Backups, Rollback & Tamper-Evident Audit Log

Stores automatic pre-change baseline snapshots for one-click rollback and writes every action into a SHA-256 hash-chained audit log (`audit.jsonl`). Any external tampering immediately breaks chain verification.

---

<a id="github-updates"></a>
## GitHub Releases App Updater & Verification

Anyone running Optimizaticus can check for updates and download verified releases directly from the public GitHub repository:

**`https://github.com/administrakt0r/Optimizaticus/releases`**

- **Strict Renderer CSP**: The UI keeps `connect-src 'none'`. All HTTPS calls run inside Electron’s Node main process over TLS 1.2+.
- **Host Allowlist**: Redirects and downloads are strictly restricted to official GitHub domains (`github.com`, `api.github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `github-releases.githubusercontent.com`).
- **SHA-256 Verification**: Assets are streamed to `<Downloads>/Optimizaticus-Updates/<file>.part`, hashed live, and verified against GitHub’s native SHA-256 digest or attached `SHA256SUMS.txt` before renaming. Hash mismatches delete the `.part` file immediately.
- **Enterprise Mode**: Organizations can continue using the custom Ed25519 signed manifest updater under the Advanced section.
