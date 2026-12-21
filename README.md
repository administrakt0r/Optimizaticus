# Optimizaticus

Enterprise cross-platform (**Windows & Linux**) PC/laptop optimizer, BCU-style bulk program uninstaller, selectable autostart & services manager, and system maintenance console.

## Root Folder Layout
- `launchWindows.exe` — Native Windows x64 launcher (bootstraps dependencies or starts packaged binary)
- `launchLinux` — POSIX Linux launcher (auto-bootstraps on first run, `--install-menu` supported)
- `launchLinux.desktop` — Double-clickable Freedesktop shortcut
- `app/` — Modular TypeScript/Electron application, core OS adapters, security guards, tests, and build/purge scripts

## Security & Safety Guarantees
- **Zero shell interpolation**: All OS commands execute via `execFile`/`spawn` with `shell: false` and explicit argument arrays.
- **No remote script execution**: Never runs `curl | bash` or `irm | iex`.
- **Automatic Backups & Risk Tiers**: `SAFE`, `CAUTION`, and `RISKY` classifications with pre-flight Dry-Run diffs and automatic SHA-256 backup snapshots.
- **Tamper-Evident Audit Log**: Hash-chained `audit.jsonl` with built-in integrity verification.
- **Signed Updates**: HTTPS-only manifest check verified with Ed25519 signatures and SHA-256 digests.
- **Scheduled Shutdown Timer**: Turn off the PC automatically after 1–1440 minutes using native OS scheduling (`shutdown -h +N` / `pkexec` on non-root Linux, `shutdown.exe /s /t N` on Windows) with one-click cancel and audit logging.
- **Process Security Inspector**: Scans running processes locally for suspicious staging paths, deleted binaries, masquerading Windows system names, encoded commands, reverse shells, cryptominer signatures, and CPU/RAM spikes.
- **Full Health Check, Software & Driver Updater**: Unified health score with actionable fixes, software updates (`apt`, `flatpak`, `snap`, `winget`), and driver/firmware checks (`ubuntu-drivers`, `fwupdmgr`, `lspci`, Windows PnP / Windows Update).
- **Disk Analyzer, Duplicate Finder & Secure Wipe**: Space usage breakdown, SHA-256 duplicate finder (moves duplicates to OS Trash), 1-pass zero / 3-pass zero-random-zero secure file shredder (protected by `pathGuard`), and bounded free-space wiper (1–4096 MB).
- **Browser Extensions, Context Menus & Auto-Clean Reminders**: Inspects Chromium/Firefox extensions and user context-menu entries, configures launch-time automatic cleaning & reminders (zero background daemon), and manages OS restore points (Windows VSS, Timeshift, Snapper).
- **Light Mode Default & One-Click Speed Up**: Clean light-mode UI with top-bar Light/Dark toggle and an animated **Speed Up System Now** hero card.
- **Complete Self-Purge**: Built-in **Uninstall & Purge Optimizaticus** removes all application files, caches, shortcuts, and registry keys.

## Development & Verification
```bash
cd app
npm install
npm run typecheck
npm test
npm run build
```
