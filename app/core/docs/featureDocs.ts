import type { FeatureDocEntry } from '../types';

export const GITHUB_REPO_URL = 'https://github.com/administrakt0r/Optimizaticus';
export const GITHUB_DOCS_BASE_URL = `${GITHUB_REPO_URL}/blob/main/docs/FEATURES.md`;

export const FEATURE_DOCS: FeatureDocEntry[] = [
  {
    id: 'overview-health',
    title: 'Overview & System Health Check',
    section: 'Core & Overview',
    shortSummary: 'Live hardware telemetry, OS posture checks, and a one-click system health score.',
    whatItDoes:
      'Monitors CPU, memory, disk usage, battery status (on laptops), and evaluates your system against recommended security, performance, and maintenance checks.',
    howItWorksLinux:
      'Reads `/proc/stat`, `/proc/meminfo`, `df`, and `/sys/class/power_supply` through read-only platform adapters without modifying system files.',
    howItWorksWindows:
      'Uses Node `os` telemetry plus non-destructive PowerShell/CIM queries for disk, battery, and system posture.',
    safetyNotes: '100% read-only diagnostics. Running a health check never alters system settings or deletes files.',
    riskLevel: 'info',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#overview-health`,
  },
  {
    id: 'system-tweaks',
    title: 'System Tweaks & Presets',
    section: 'Optimization',
    shortSummary: 'Curated, reversible OS tuning presets with dry-run previews and baseline snapshots.',
    whatItDoes:
      'Applies categorized performance, privacy, power, network, and UI tweaks individually or via presets (Recommended, Laptop Battery, Gaming Latency, Enterprise Hardened, Minimal).',
    howItWorksLinux:
      'Applies safe user-level desktop settings or privileged sysctl/service changes via `pkexec` with explicit argument arrays.',
    howItWorksWindows:
      'Modifies documented Registry keys and power plans with full prior-value capture for one-click rollback.',
    safetyNotes: 'Every apply operation captures a JSON baseline snapshot first so changes can be reverted anytime from Backups & Audit.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#system-tweaks`,
  },
  {
    id: 'uninstaller-leftovers',
    title: 'Bulk Uninstaller & Leftover Cleaner',
    section: 'Optimization',
    shortSummary: 'Remove multiple installed apps and sweep orphaned config/cache directories.',
    whatItDoes:
      'Lists installed applications, flags protected core OS packages so you cannot break the OS, uninstalls selected apps, and scans for leftover files left behind.',
    howItWorksLinux:
      'Enumerates packages via `dpkg-query` / `apt` / `flatpak` / `snap` and blocks critical packages such as `systemd`, `dpkg`, `apt`, and kernel packages.',
    howItWorksWindows:
      'Reads standard Uninstall registry hives and invokes each application’s documented quiet/interactive uninstaller.',
    safetyNotes: 'Core OS packages are locked. Leftover cleanup validates every path with `pathGuard` before removal.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#uninstaller-leftovers`,
  },
  {
    id: 'startup-services',
    title: 'Startup Items & Services Manager',
    section: 'Optimization',
    shortSummary: 'Disable slow startup entries and optional background services safely.',
    whatItDoes:
      'Audits programs launching at login and OS background services, marking essential system services as protected and highlighting optional services.',
    howItWorksLinux:
      'Inspects `~/.config/autostart/*.desktop` and `systemctl list-unit-files` with protected unit filtering.',
    howItWorksWindows:
      'Inspects user/machine Run registry keys, Startup folders, and Windows Services (`sc` / CIM).',
    safetyNotes: 'Protected OS daemons cannot be disabled. Every startup change records a snapshot entry.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#startup-services`,
  },
  {
    id: 'repair-system-caches',
    title: 'System Caches, Logs & OS Repair',
    section: 'Storage & Cleaning',
    shortSummary: 'Clear OS temp files, crash dumps, thumbnail caches, APT/journal logs, and run OS repair/TRIM.',
    whatItDoes:
      'Reclaims space from temporary files, thumbnails, error reports, APT package archives, and old systemd journals (>7 days), plus runs OS integrity repair (`dpkg --audit`, `fstrim`, `SFC`, `DISM`).',
    howItWorksLinux:
      'Safely empties `~/.cache/thumbnails` and `~/.cache/apport`; runs `apt-get clean`, `journalctl --vacuum-time=7d`, `dpkg --audit`, and `fstrim -av` via `pkexec` when requested.',
    howItWorksWindows:
      'Empties `%TEMP%`, WER crash reports, optional Windows Update download cache, and triggers `sfc /scannow` or `DISM /RestoreHealth`.',
    safetyNotes: 'All directory deletions pass strict `pathGuard` allowlist and symlink checks. Locked in-use files are skipped cleanly.',
    riskLevel: 'safe',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#repair-system-caches`,
  },
  {
    id: 'dev-build-caches',
    title: 'Developer & Build Tool Caches',
    section: 'Storage & Cleaning',
    shortSummary: 'Purge global package, compiler, toolchain, and GPU shader caches that silently grow to tens of GBs.',
    whatItDoes:
      'Detects and cleans global caches for npm, pnpm, Yarn, Bun, pip, uv, Poetry, Cargo, Go, Gradle, Maven, NuGet, Composer, ccache/sccache, Electron, Playwright, Cypress, Flatpak unused runtimes, and GPU shader caches.',
    howItWorksLinux:
      'Scans standard XDG and developer home locations (`~/.npm`, `~/.cargo/registry/cache`, `~/.cache/go-build`, `~/.gradle/caches`, `~/.m2/repository`, `~/.cache/ms-playwright`, `~/.cache/mesa_shader_cache`, etc.).',
    howItWorksWindows:
      'Scans `%LOCALAPPDATA%` and `%USERPROFILE%` equivalents (`npm-cache`, `pnpm\\store`, `pip\\Cache`, `go-build`, `.gradle\\caches`, `D3DSCache`, `NVIDIA\\DXCache`, etc.).',
    safetyNotes: 'Safe caches regenerate automatically. Stores marked Caution (`pnpm`, `Gradle`, `Maven`, `Playwright`) require internet access to re-fetch on your next build.',
    riskLevel: 'safe',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#dev-build-caches`,
  },
  {
    id: 'container-cleaner',
    title: 'Docker, Podman & BuildKit Cleaner',
    section: 'Storage & Cleaning',
    shortSummary: 'Analyze and purge container build caches, dangling/unused images, stopped containers, and volumes.',
    whatItDoes:
      'Connects to Docker, Podman, and nerdctl/containerd to break down disk usage across BuildKit caches, dangling `<none>` images, unused tagged images, stopped containers, unmounted volumes, and networks.',
    howItWorksLinux:
      'Runs argv-only `docker system df --format {{json .}}`, `podman system df --format json`, and strict allowlisted `prune` commands without shell interpolation. Also reports rootless Podman storage size.',
    howItWorksWindows:
      'Uses Docker/Podman CLIs and detects Docker Desktop WSL2 virtual disks (`ext4.vhdx` / `docker_data.vhdx`) with compaction guidance.',
    safetyNotes: 'Unused Volumes (`risky`) and All Unused Images (`caution`) are never auto-selected. Pruning volumes can permanently delete unmounted database data.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#container-cleaner`,
  },
  {
    id: 'project-build-artifacts',
    title: 'Project Build Artifacts Scanner',
    section: 'Storage & Cleaning',
    shortSummary: 'Find stale `node_modules`, Rust/Maven `target`, `.next`, `dist`, `build`, and Python caches across workspaces.',
    whatItDoes:
      'Walks a chosen workspace directory to find regenerable project build directories, showing project name, sibling manifest verification, total size, and days since last modification.',
    howItWorksLinux:
      'Async BFS directory scan skipping `.git`, symlinks, and virtual mounts. Does not recurse inside matched artifact folders to avoid double-counting.',
    howItWorksWindows:
      'Same manifest-verified traversal across selected project folders with support for Move to Recycle Bin or permanent deletion.',
    safetyNotes: 'Generic names (`target`, `dist`, `build`, `bin`, `obj`, `.venv`) are ONLY flagged when a matching project manifest (`Cargo.toml`, `package.json`, `pom.xml`, `pyproject.toml`, `*.csproj`, etc.) exists in the parent directory. Trash is the safe default.',
    riskLevel: 'safe',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#project-build-artifacts`,
  },
  {
    id: 'largest-files-scanner',
    title: 'Largest Files on Disk Scanner',
    section: 'Disk & Storage Tools',
    shortSummary: 'Rank and filter the largest individual files on disk with safe Trash and Reveal actions.',
    whatItDoes:
      'Scans any chosen drive or folder to identify the biggest individual files, categorizes them (Disk/VM Images, Archives, Containers & AI Models, Installers, Logs/Dumps, Media), and lets you reveal, trash, or permanently delete them.',
    howItWorksLinux:
      'Non-blocking async traversal skipping `/proc`, `/sys`, `/dev`, `/run`, `/snap`, and symlinks with configurable min-size threshold and bounded memory.',
    howItWorksWindows:
      'Async traversal skipping symlinks and reparse points with `isProtectedLargeFilePath` guards blocking `C:\\Windows`, `Program Files`, and swap/hibernation files.',
    safetyNotes: 'OS directories, active swapfiles, `~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.kube`, and Optimizaticus data are locked against deletion. Always prefer Move to Trash unless certain.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#largest-files-scanner`,
  },
  {
    id: 'disk-usage-duplicates',
    title: 'Folder Space Usage & Duplicate Finder',
    section: 'Disk & Storage Tools',
    shortSummary: 'Visualize largest top-level folders and detect byte-identical duplicate files via SHA-256.',
    whatItDoes:
      'Summarizes folder space breakdown for any target directory and finds exact duplicate files using size bucketing plus SHA-256 content hashing.',
    howItWorksLinux:
      'Reads directory trees up to bounded depth and hashes matching-size candidates with Node `crypto` SHA-256.',
    howItWorksWindows:
      'Identical cross-platform analyzer using safe file handles and symlink skipping.',
    safetyNotes: 'Read-only analysis. You decide which duplicate copy to keep before deleting anything.',
    riskLevel: 'safe',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#disk-usage-duplicates`,
  },
  {
    id: 'secure-wipe',
    title: 'Secure File Wipe & Free-Space Zeroing',
    section: 'Disk & Storage Tools',
    shortSummary: 'Overwrite sensitive files before removal or run bounded free-space zeroing.',
    whatItDoes:
      'Overwrites targeted file contents with random/zero passes before unlinking, or wipes unallocated free space within a bounded file size cap.',
    howItWorksLinux:
      'Validates target path via `pathGuard`, writes bounded passes directly to the file descriptor, syncs, and unlinks.',
    howItWorksWindows:
      'Same bounded overwrite workflow respecting `pathGuard` rules.',
    safetyNotes: 'Permanent and irreversible! Note that modern SSDs use wear-leveling, so full-disk encryption is still recommended for sensitive data.',
    riskLevel: 'risky',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#secure-wipe`,
  },
  {
    id: 'browser-plugins',
    title: 'Browser Extensions & Context Menus',
    section: 'Disk & Storage Tools',
    shortSummary: 'Inspect installed browser extensions and desktop context menu entries.',
    whatItDoes:
      'Audits installed Chrome/Edge/Brave/Firefox extensions and custom file-manager context menu integrations so you can spot bloat or unwanted add-ons.',
    howItWorksLinux:
      'Reads user browser profile manifests and XDG desktop menu paths without touching saved passwords or cookies.',
    howItWorksWindows:
      'Reads browser extension directories and user context-menu entries safely.',
    safetyNotes: 'Removes only explicitly selected extension/menu items verified by `pathGuard`.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#browser-plugins`,
  },
  {
    id: 'restore-points',
    title: 'OS Restore Points & Snapshots',
    section: 'Safety & Audit',
    shortSummary: 'Create and manage OS-level system restore points (Timeshift / Snapper / Windows Restore).',
    whatItDoes:
      'Lists existing OS restore points and lets you create a fresh checkpoint before major system maintenance.',
    howItWorksLinux:
      'Integrates with Timeshift or Snapper when installed on the machine.',
    howItWorksWindows:
      'Uses Windows System Restore (`Checkpoint-Computer` / VSS) APIs.',
    safetyNotes: 'Creating a restore point is safe. Deleting old restore points is permanent.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#restore-points`,
  },
  {
    id: 'process-network-security',
    title: 'Processes & Network Exposure Audit',
    section: 'Security & Monitoring',
    shortSummary: 'Inspect running processes, CPU/RAM usage, listening TCP/UDP ports, and terminate runaway tasks.',
    whatItDoes:
      'Identifies high-resource or suspicious running processes and highlights listening network sockets bound to external interfaces.',
    howItWorksLinux:
      'Uses `ps` / `/proc` and `ss -tulnp` parsing via read-only `safeExecFile`.',
    howItWorksWindows:
      'Uses PowerShell process and `Get-NetTCPConnection` / `netstat` inspection.',
    safetyNotes: 'Terminating a critical system process can crash your session. Check process names before killing.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#process-network-security`,
  },
  {
    id: 'drivers-software-updates',
    title: 'Drivers, Software Updates & Health',
    section: 'Updates & Maintenance',
    shortSummary: 'Check and apply OS software package updates and review driver/firmware updates.',
    whatItDoes:
      'Lists outdated packages and driver updates available through your operating system’s official package managers.',
    howItWorksLinux:
      'Uses `apt`, `fwupdmgr`, and `flatpak` status checks with explicit argv arrays.',
    howItWorksWindows:
      'Uses `winget` and Windows Update/driver metadata queries.',
    safetyNotes: 'Updates come strictly from your configured OS repositories or vendor channels.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#drivers-software-updates`,
  },
  {
    id: 'backups-audit',
    title: 'Backups, Rollback & Tamper-Evident Audit Log',
    section: 'Safety & Audit',
    shortSummary: 'Restore Optimizaticus baseline snapshots and verify SHA-256 hash-chained audit logs.',
    whatItDoes:
      'Lists every automatic snapshot taken before tweaks/cleanups, supports one-click rollback, and maintains a cryptographically chained audit trail of every action performed.',
    howItWorksLinux:
      'Stores JSON snapshots and `audit.jsonl` inside your user XDG config/data directory with SHA-256 chain linking.',
    howItWorksWindows:
      'Stores snapshots and audit logs in `%APPDATA%\\Optimizaticus`.',
    safetyNotes: 'Audit chain verification immediately detects tampering or external edits to your maintenance log.',
    riskLevel: 'info',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#backups-audit`,
  },
  {
    id: 'github-updates',
    title: 'Automatic Updates',
    section: 'Core & Overview',
    shortSummary: 'Checks for new versions and, when run from source, rebuilds itself.',
    whatItDoes: 'Checks at start and every 4 hours, shows what is new, and offers a restart once the update is installed.',
    howItWorksLinux: 'Source copies fast-forward `main` and rebuild. Installed packages offer a verified download.',
    howItWorksWindows: 'Source copies fast-forward `main` and rebuild. Installed packages offer a verified download.',
    safetyNotes: 'A failed build restores the previous version. Local changes are never overwritten.',
    riskLevel: 'info',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#github-updates`,
  },
  {
    id: 'free-up-space',
    title: 'Free Up Disk Space',
    section: 'Core & Overview',
    shortSummary: 'One-click review and removal of rebuildable caches.',
    whatItDoes: 'Scans caches, lists them with sizes, and deletes the ticked ones.',
    howItWorksLinux: 'Offers only low-risk folders that need no administrator rights.',
    howItWorksWindows: 'Offers only low-risk folders that need no administrator rights.',
    safetyNotes: 'Nothing is deleted before you press Delete. Close browsers first.',
    riskLevel: 'caution',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#free-up-space`,
  },
  {
    id: 'memory-usage',
    title: 'What is using your RAM',
    section: 'Core & Overview',
    shortSummary: 'Shows the programs holding the most memory.',
    whatItDoes: 'Adds up memory per program and links to the Process Inspector.',
    howItWorksLinux: 'Reads the process list. Shared memory can be counted more than once.',
    howItWorksWindows: 'Reads the process list. Shared memory can be counted more than once.',
    safetyNotes: 'Read-only.',
    riskLevel: 'info',
    githubUrl: `${GITHUB_DOCS_BASE_URL}#memory-usage`,
  },
];

export function getFeatureDoc(id: string): FeatureDocEntry | undefined {
  return FEATURE_DOCS.find((doc) => doc.id === id);
}
