import React, { useMemo, useState } from 'react';
import {
  Box,
  FolderGit2,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  CleanupCategory,
  CleanupTarget,
  ContainerScanResult,
  PlatformId,
  ProjectArtifactItem,
} from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { formatBytes, RiskBadge } from '../components/SharedComponents';

const CACHE_CATEGORY_LABELS: Record<'all' | CleanupCategory, string> = {
  all: 'All Caches',
  system: 'System',
  package_manager: 'Package Managers',
  dev_cache: 'Compiler & Build',
  toolchain: 'Toolchains',
  shader_gpu: 'GPU Shaders',
  logs: 'Logs & Dumps',
};

export const RepairCleanerView: React.FC<{
  platform: PlatformId;
  targets: CleanupTarget[];
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string) => void;
}> = ({ platform, targets, onRefresh, onNotify }) => {
  const { runWithModal } = useOperation();
  const [subTab, setSubTab] = useState<'caches' | 'containers' | 'artifacts' | 'repair'>('caches');

  // System & Dev Caches
  const [categoryFilter, setCategoryFilter] = useState<'all' | CleanupCategory>('all');
  const [selectedCaches, setSelectedCaches] = useState<Set<string>>(new Set());

  // Containerization (Docker / Podman / nerdctl)
  const [containerScan, setContainerScan] = useState<ContainerScanResult | null>(null);
  const [selectedContainers, setSelectedContainers] = useState<Set<string>>(new Set());

  // Project Build Artifacts
  const [artifactRoot, setArtifactRoot] = useState<string>('');
  const [artifactDepth, setArtifactDepth] = useState<number>(4);
  const [artifacts, setArtifacts] = useState<ProjectArtifactItem[]>([]);
  const [selectedArtifacts, setSelectedArtifacts] = useState<Set<string>>(new Set());

  // Repair log
  const [repairLog, setRepairLog] = useState('');

  const visibleCaches = useMemo(() => {
    return targets.filter((t) => categoryFilter === 'all' || (t.category ?? 'system') === categoryFilter);
  }, [targets, categoryFilter]);

  const totalCacheBytes = useMemo(() => targets.reduce((acc, t) => acc + t.sizeBytes, 0), [targets]);
  const selectedCacheBytes = useMemo(
    () => targets.filter((t) => selectedCaches.has(t.id)).reduce((acc, t) => acc + t.sizeBytes, 0),
    [targets, selectedCaches],
  );

  const totalContainerReclaimable = useMemo(
    () => (containerScan?.targets ?? []).filter((t) => t.canPurge && t.risk === 'safe').reduce((acc, t) => acc + t.reclaimableBytes, 0),
    [containerScan],
  );
  const selectedContainerBytes = useMemo(
    () =>
      (containerScan?.targets ?? [])
        .filter((t) => selectedContainers.has(t.id))
        .reduce((acc, t) => acc + (t.reclaimableBytes || t.totalBytes), 0),
    [containerScan, selectedContainers],
  );

  const totalArtifactsBytes = useMemo(() => artifacts.reduce((acc, a) => acc + a.sizeBytes, 0), [artifacts]);
  const selectedArtifactBytes = useMemo(
    () => artifacts.filter((a) => selectedArtifacts.has(a.id)).reduce((acc, a) => acc + a.sizeBytes, 0),
    [artifacts, selectedArtifacts],
  );

  const handleRescanCaches = async () => {
    await runWithModal(
      {
        title: 'Scanning System & Developer Build Caches',
        explanation:
          'Measuring disk space consumed by OS temp folders, package managers (npm, pnpm, pip, uv, Cargo, Go, Gradle, Maven, NuGet), toolchain binaries, GPU shader caches, and logs.',
        safetyNote: 'This scan is 100% read-only and skips symlinks.',
        taskIdPrefix: 'cleanup-scan',
      },
      async () => {
        await onRefresh();
      },
    );
  };

  const handleCleanCaches = async () => {
    const chosen = targets.filter((t) => selectedCaches.has(t.id));
    if (chosen.length === 0) return;
    await runWithModal(
      {
        title: `Purging ${chosen.length} Cache Target(s)`,
        explanation:
          'Safely clearing selected cache contents while preserving parent directories and skipping locked in-use files.',
        safetyNote: 'Every path is validated by pathGuard. Caution stores may require internet access on your next build.',
        taskIdPrefix: 'cleanup-exec',
      },
      async () => {
        const res = await window.optimizaticus.executeCleanup(chosen);
        const freed = res.reduce((acc, r) => acc + r.freedBytes, 0);
        setSelectedCaches(new Set());
        await onRefresh();
        onNotify(`Cleanup complete: freed ${formatBytes(freed)}.`);
      },
    );
  };

  const handleScanContainers = async () => {
    await runWithModal(
      {
        title: 'Inspecting Docker, Podman & BuildKit Caches',
        explanation:
          'Querying installed container engines via argv-only `system df` commands to measure BuildKit layers, dangling/unused images, stopped containers, and unmounted volumes.',
        safetyNote: 'Read-only inspection. Unused volumes and tagged images are never deleted automatically.',
        taskIdPrefix: 'containers-scan',
      },
      async () => {
        const result = await window.optimizaticus.scanContainers();
        setContainerScan(result);
        setSelectedContainers(new Set());
        onNotify(`Found ${result.detectedRuntimes.length} container runtime(s).`);
      },
    );
  };

  const handlePurgeContainers = async () => {
    const chosen = (containerScan?.targets ?? []).filter((t) => selectedContainers.has(t.id) && t.canPurge);
    if (chosen.length === 0) return;
    const hasRisky = chosen.some((t) => t.risk === 'risky');
    if (
      hasRisky &&
      !window.confirm(
        'WARNING: You selected Unused Local Volumes (risky). Unmounted volumes may contain databases or persistent application data. Continue?',
      )
    ) {
      return;
    }

    await runWithModal(
      {
        title: `Purging ${chosen.length} Container Cleanup Target(s)`,
        explanation:
          'Running allowlisted container prune commands (no shell interpolation) to reclaim unused BuildKit cache layers, images, containers, or networks.',
        safetyNote: hasRisky
          ? 'Volume pruning is irreversible — only unmounted volumes are targeted.'
          : 'Active/running containers and mounted volumes remain untouched.',
        taskIdPrefix: 'containers-purge',
      },
      async () => {
        const res = await window.optimizaticus.purgeContainers(chosen);
        const refreshed = await window.optimizaticus.scanContainers();
        setContainerScan(refreshed);
        setSelectedContainers(new Set());
        onNotify(`Container purge finished: reclaimed ${formatBytes(res.freedBytes)}.`);
      },
    );
  };

  const handlePickAndScanArtifacts = async (existingDir?: string) => {
    const root = existingDir ?? (await window.optimizaticus.pickDirectory());
    if (!root) return;
    setArtifactRoot(root);
    await runWithModal(
      {
        title: 'Scanning Project Build Artifacts',
        explanation: `Walking ${root} (depth ${artifactDepth}) for regenerable build outputs such as node_modules, target, .next, dist, build, __pycache__, and .venv.`,
        safetyNote: 'Generic folder names (target, dist, build, bin, obj) are only flagged when a matching project manifest exists alongside them.',
        taskIdPrefix: 'artifacts-scan',
      },
      async () => {
        const found = await window.optimizaticus.scanProjectArtifacts(root, artifactDepth);
        setArtifacts(found);
        setSelectedArtifacts(new Set());
        onNotify(`Found ${found.length} project build artifact folder(s).`);
      },
    );
  };

  const handleRemoveArtifacts = async (mode: 'trash' | 'permanent') => {
    const chosen = artifacts.filter((a) => selectedArtifacts.has(a.id));
    if (chosen.length === 0) return;
    if (
      mode === 'permanent' &&
      !window.confirm(`Permanently delete ${chosen.length} project build folder(s) (${formatBytes(selectedArtifactBytes)})? This bypasses Trash.`)
    ) {
      return;
    }

    await runWithModal(
      {
        title: mode === 'trash' ? `Moving ${chosen.length} Build Folder(s) to Trash` : `Deleting ${chosen.length} Build Folder(s)`,
        explanation:
          mode === 'trash'
            ? 'Safely sending selected build artifact directories to your OS Trash / Recycle Bin so you can restore them if needed.'
            : 'Permanently removing selected regenerable build artifact directories from disk.',
        safetyNote: 'Every path is checked by pathGuard before removal.',
        taskIdPrefix: 'artifacts-remove',
      },
      async () => {
        const res = await window.optimizaticus.removeProjectArtifacts(
          chosen.map((c) => c.path),
          mode,
        );
        setSelectedArtifacts(new Set());
        const remaining = artifacts.filter((a) => !chosen.some((c) => c.id === a.id) || res.failures.some((f) => f.path === a.path));
        setArtifacts(remaining);
        onNotify(
          `${mode === 'trash' ? 'Trashed' : 'Deleted'} ${res.removedCount} build artifact folder(s).` +
            (res.failures.length ? ` (${res.failures.length} failed)` : ''),
        );
      },
    );
  };

  const runRepair = async (op: 'linux_apt_check' | 'linux_fstrim' | 'win_sfc' | 'win_dism', label: string) => {
    await runWithModal(
      {
        title: `Running ${label}`,
        explanation: `Executing native OS maintenance tool (${label}) to verify package/system integrity or optimize SSD flash blocks.`,
        safetyNote: 'May prompt for administrator/pkexec authentication depending on your OS.',
      },
      async () => {
        const res = await window.optimizaticus.runRepair(op);
        setRepairLog(res.output || (res.ok ? 'Completed successfully.' : 'Failed.'));
        onNotify(res.ok ? `${label} completed.` : `${label} reported issues.`);
      },
    );
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Storage, Build Caches & Repair</h1>
          <p className="page-desc">
            Purge OS caches, developer/compiler caches, Docker/Podman/BuildKit layers, and stale project build folders safely.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton
            docId={
              subTab === 'containers'
                ? 'container-cleaner'
                : subTab === 'artifacts'
                  ? 'project-build-artifacts'
                  : subTab === 'repair'
                    ? 'repair-system-caches'
                    : 'dev-build-caches'
            }
          />
          {subTab === 'caches' && (
            <button className="btn" onClick={() => void handleRescanCaches()}>
              <RefreshCw size={14} /> Rescan Caches
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Row */}
      <div className="grid-3" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="stat-sub">System & Dev Caches</div>
          <div className="stat-value" style={{ fontSize: 22 }}>{formatBytes(totalCacheBytes)}</div>
          <div className="stat-sub">{targets.length} cache target(s) detected</div>
        </div>
        <div className="card">
          <div className="stat-sub">Container Safe Reclaimable</div>
          <div className="stat-value" style={{ fontSize: 22 }}>
            {containerScan ? formatBytes(totalContainerReclaimable) : 'Not scanned'}
          </div>
          <div className="stat-sub">
            {containerScan ? `${containerScan.detectedRuntimes.length} runtime(s)` : 'Click Docker & Containers tab'}
          </div>
        </div>
        <div className="card">
          <div className="stat-sub">Project Build Artifacts</div>
          <div className="stat-value" style={{ fontSize: 22 }}>
            {artifacts.length > 0 ? formatBytes(totalArtifactsBytes) : 'Not scanned'}
          </div>
          <div className="stat-sub">
            {artifacts.length > 0 ? `${artifacts.length} build folder(s)` : 'Scan a projects folder'}
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="toolbar" style={{ marginBottom: 16 }}>
        <button className={`btn ${subTab === 'caches' ? 'btn-primary' : ''}`} onClick={() => setSubTab('caches')}>
          <HardDrive size={14} /> System & Dev Caches ({targets.length})
        </button>
        <button className={`btn ${subTab === 'containers' ? 'btn-primary' : ''}`} onClick={() => setSubTab('containers')}>
          <Box size={14} /> Docker & Containers
        </button>
        <button className={`btn ${subTab === 'artifacts' ? 'btn-primary' : ''}`} onClick={() => setSubTab('artifacts')}>
          <FolderGit2 size={14} /> Project Build Artifacts
        </button>
        <button className={`btn ${subTab === 'repair' ? 'btn-primary' : ''}`} onClick={() => setSubTab('repair')}>
          <Wrench size={14} /> OS Repair & TRIM
        </button>
      </div>

      {/* 1. System & Developer Build Caches */}
      {subTab === 'caches' && (
        <div>
          <div className="toolbar" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div className="pill-row">
              {(Object.keys(CACHE_CATEGORY_LABELS) as Array<'all' | CleanupCategory>).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`pill-btn ${categoryFilter === cat ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {CACHE_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn"
                onClick={() => {
                  const safeIds = visibleCaches.filter((t) => t.risk === 'safe' && (t.sizeBytes > 0 || t.commandBacked)).map((t) => t.id);
                  setSelectedCaches(new Set(safeIds));
                }}
              >
                Select All Safe
              </button>
              <button className="btn" onClick={() => setSelectedCaches(new Set())}>Clear</button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 38 }}>Sel</th>
                  <th>Cache Target & Explanation</th>
                  <th>Category</th>
                  <th>Path</th>
                  <th>Size</th>
                  <th>Risk</th>
                </tr>
              </thead>
              <tbody>
                {visibleCaches.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedCaches.has(t.id)}
                        onChange={() => {
                          const next = new Set(selectedCaches);
                          if (next.has(t.id)) next.delete(t.id);
                          else next.add(t.id);
                          setSelectedCaches(next);
                        }}
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{t.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.explanation || t.description}</div>
                    </td>
                    <td>
                      <span className="badge badge-accent">{CACHE_CATEGORY_LABELS[t.category ?? 'system']}</span>
                    </td>
                    <td className="mono" style={{ fontSize: 11.5 }}>{t.path}</td>
                    <td className="mono">{t.sizeBytes > 0 ? formatBytes(t.sizeBytes) : t.commandBacked ? 'CLI' : '0 B'}</td>
                    <td><RiskBadge risk={t.risk} /></td>
                  </tr>
                ))}
                {visibleCaches.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                      No caches detected in this category. Click <strong>Rescan Caches</strong> to refresh.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {selectedCaches.size > 0 && (
            <div className="action-bar">
              <div>
                Selected <strong>{selectedCaches.size}</strong> target(s) &middot; Estimated reclaim: <strong>{formatBytes(selectedCacheBytes)}</strong>
              </div>
              <button className="btn btn-primary" onClick={() => void handleCleanCaches()}>
                <Trash2 size={14} /> Purge Selected Caches
              </button>
            </div>
          )}
        </div>
      )}

      {/* 2. Docker & Containerization */}
      {subTab === 'containers' && (
        <div>
          <div className="card" style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>Docker, Podman & nerdctl / BuildKit Caches</h3>
                <p className="stat-sub" style={{ margin: '4px 0 0' }}>
                  Inspect container build layers, dangling/unused images, stopped containers, networks, and unmounted volumes.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <DocHelpButton docId="container-cleaner" label="Container Docs" />
                <button className="btn btn-primary" onClick={() => void handleScanContainers()}>
                  <RefreshCw size={14} /> {containerScan ? 'Rescan Containers' : 'Scan Container Runtimes'}
                </button>
              </div>
            </div>

            {containerScan && (
              <div className="grid-3" style={{ marginTop: 14 }}>
                {containerScan.detectedRuntimes.map((rt) => (
                  <div key={rt.runtime} className="sub-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ textTransform: 'capitalize' }}>{rt.runtime}</strong>
                      <span className={`badge ${rt.daemonRunning ? 'badge-safe' : 'badge-caution'}`}>
                        {rt.daemonRunning ? 'Running' : 'Daemon Offline'}
                      </span>
                    </div>
                    <div className="mono stat-sub" style={{ marginTop: 4 }}>{rt.version}</div>
                    {rt.note && <div className="stat-sub" style={{ marginTop: 6 }}>{rt.note}</div>}
                  </div>
                ))}
                {containerScan.detectedRuntimes.length === 0 && (
                  <div className="stat-sub">No container runtimes (Docker, Podman, or nerdctl) were found in PATH.</div>
                )}
              </div>
            )}
          </div>

          {containerScan && containerScan.targets.length > 0 && (
            <>
              <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
                <button
                  className="btn"
                  onClick={() => {
                    const safeIds = containerScan.targets
                      .filter((t) => t.canPurge && t.risk === 'safe')
                      .map((t) => t.id);
                    setSelectedContainers(new Set(safeIds));
                  }}
                >
                  Select Safe Targets (No Volumes / Tagged Images)
                </button>
                <button className="btn" onClick={() => setSelectedContainers(new Set())}>Clear</button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 38 }}>Sel</th>
                      <th>Container Target</th>
                      <th>Command Preview</th>
                      <th>Total Size</th>
                      <th>Reclaimable</th>
                      <th>Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {containerScan.targets.map((t) => (
                      <tr key={t.id}>
                        <td>
                          {t.canPurge ? (
                            <input
                              type="checkbox"
                              checked={selectedContainers.has(t.id)}
                              onChange={() => {
                                const next = new Set(selectedContainers);
                                if (next.has(t.id)) next.delete(t.id);
                                else next.add(t.id);
                                setSelectedContainers(next);
                              }}
                            />
                          ) : (
                            <span className="stat-sub" title="Informational only">i</span>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{t.title}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.description}</div>
                        </td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{t.commandPreview}</td>
                        <td className="mono">{formatBytes(t.totalBytes)}</td>
                        <td className="mono" style={{ fontWeight: 600 }}>{t.canPurge ? formatBytes(t.reclaimableBytes) : 'Info'}</td>
                        <td><RiskBadge risk={t.risk} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedContainers.size > 0 && (
                <div className="action-bar">
                  <div>
                    Selected <strong>{selectedContainers.size}</strong> container action(s) &middot; Est. reclaim: <strong>{formatBytes(selectedContainerBytes)}</strong>
                  </div>
                  <button className="btn btn-primary" onClick={() => void handlePurgeContainers()}>
                    <Trash2 size={14} /> Purge Selected Container Caches
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 3. Project Build Artifacts */}
      {subTab === 'artifacts' && (
        <div>
          <div className="card" style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>Workspace & Project Build Artifacts Scanner</h3>
                <p className="stat-sub" style={{ margin: '4px 0 0' }}>
                  Find stale <code>node_modules</code>, Rust/Maven <code>target</code>, <code>.next</code>, <code>dist</code>, <code>build</code>, <code>__pycache__</code>, and <code>.venv</code> folders safely.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <DocHelpButton docId="project-build-artifacts" label="Artifacts Docs" />
                <select
                  className="select"
                  value={artifactDepth}
                  onChange={(e) => setArtifactDepth(Number(e.target.value))}
                  aria-label="Scan depth"
                >
                  <option value={2}>Depth: 2</option>
                  <option value={3}>Depth: 3</option>
                  <option value={4}>Depth: 4</option>
                  <option value={5}>Depth: 5</option>
                </select>
                <button className="btn btn-primary" onClick={() => void handlePickAndScanArtifacts()}>
                  <FolderOpen size={14} /> Choose Projects Folder & Scan
                </button>
                {artifactRoot && (
                  <button className="btn" onClick={() => void handlePickAndScanArtifacts(artifactRoot)}>
                    <RefreshCw size={14} /> Rescan
                  </button>
                )}
              </div>
            </div>
            {artifactRoot && <div className="mono stat-sub" style={{ marginTop: 8 }}>Root: {artifactRoot}</div>}
          </div>

          {artifacts.length > 0 && (
            <>
              <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
                <button
                  className="btn"
                  onClick={() => setSelectedArtifacts(new Set(artifacts.filter((a) => a.staleDays >= 30 && a.risk === 'safe').map((a) => a.id)))}
                >
                  Select Stale Safe (30+ days)
                </button>
                <button
                  className="btn"
                  onClick={() => setSelectedArtifacts(new Set(artifacts.filter((a) => a.risk === 'safe').map((a) => a.id)))}
                >
                  Select All Safe
                </button>
                <button className="btn" onClick={() => setSelectedArtifacts(new Set())}>Clear</button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 38 }}>Sel</th>
                      <th>Project & Artifact</th>
                      <th>Verified Manifest</th>
                      <th>Age</th>
                      <th>Size</th>
                      <th>Risk</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {artifacts.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedArtifacts.has(a.id)}
                            onChange={() => {
                              const next = new Set(selectedArtifacts);
                              if (next.has(a.id)) next.delete(a.id);
                              else next.add(a.id);
                              setSelectedArtifacts(next);
                            }}
                          />
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{a.projectName} · <span style={{ color: 'var(--accent)' }}>{a.artifactType}</span></div>
                          <div className="mono stat-sub">{a.path}</div>
                        </td>
                        <td className="mono">{a.manifestFile}</td>
                        <td>
                          <span className={`badge ${a.staleDays >= 30 ? 'badge-caution' : 'badge-accent'}`}>
                            {a.staleDays >= 30 ? `Stale (${a.staleDays}d)` : `${a.staleDays}d`}
                          </span>
                        </td>
                        <td className="mono" style={{ fontWeight: 600 }}>{formatBytes(a.sizeBytes)}</td>
                        <td><RiskBadge risk={a.risk} /></td>
                        <td>
                          <button
                            className="btn"
                            onClick={() => void window.optimizaticus.revealInFolder(a.path)}
                          >
                            Reveal
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedArtifacts.size > 0 && (
                <div className="action-bar">
                  <div>
                    Selected <strong>{selectedArtifacts.size}</strong> folder(s) &middot; <strong>{formatBytes(selectedArtifactBytes)}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-primary" onClick={() => void handleRemoveArtifacts('trash')}>
                      <Trash2 size={14} /> Move to Trash (Safe)
                    </button>
                    <button className="btn btn-danger" onClick={() => void handleRemoveArtifacts('permanent')}>
                      <ShieldAlert size={14} /> Delete Permanently
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 4. OS Integrity & SSD Repair */}
      {subTab === 'repair' && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>OS Integrity & Maintenance Tools</h3>
            <DocHelpButton docId="repair-system-caches" />
          </div>
          <p className="stat-sub" style={{ marginBottom: 12 }}>
            Run native operating system package checks, SSD TRIM optimization, or Windows system image repair.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {platform === 'linux' ? (
              <>
                <button className="btn btn-primary" onClick={() => void runRepair('linux_apt_check', 'dpkg --audit')}>
                  Run dpkg --audit (Package Integrity)
                </button>
                <button className="btn" onClick={() => void runRepair('linux_fstrim', 'SSD fstrim -av')}>
                  Run SSD fstrim -av
                </button>
              </>
            ) : (
              <>
                <button className="btn btn-primary" onClick={() => void runRepair('win_sfc', 'SFC /scannow')}>
                  Run SFC /scannow
                </button>
                <button className="btn" onClick={() => void runRepair('win_dism', 'DISM /RestoreHealth')}>
                  Run DISM /RestoreHealth
                </button>
              </>
            )}
          </div>
          {repairLog && <div className="console-box" style={{ marginTop: 12 }}>{repairLog}</div>}
        </div>
      )}
    </div>
  );
};
