import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Copy,
  FileSearch,
  FolderOpen,
  Globe,
  HardDrive,
  History,
  Lock,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { SystemRestoreListResult } from '@core/backup/systemRestore';
import type { BrowserExtensionItem, ContextMenuItem } from '@core/browser/browserPlugins';
import type { DiskAnalysisResult, DuplicateScanResult } from '@core/disk/diskAnalyzer';
import type { MaintenanceSchedule, MaintenanceStatus } from '@core/maintenance/scheduler';
import type { LargeFileCategory, LargeFilesScanResult } from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { formatBytes, RiskBadge } from '../components/SharedComponents';

const FILE_CATEGORY_LABELS: Record<'all' | LargeFileCategory, string> = {
  all: 'All Categories',
  disk_vm: 'Disk & VM Images',
  archive: 'Archives',
  container_model: 'Containers & AI Models',
  installer: 'Installers',
  log_dump: 'Logs & Dumps',
  media: 'Media',
  other: 'Other',
};

export const SystemToolsView: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const { runWithModal } = useOperation();
  const [subTab, setSubTab] = useState<'largest' | 'disk' | 'dupes' | 'wipe' | 'browser' | 'schedule' | 'restore'>('largest');

  // Largest Files on Disk
  const [largestResult, setLargestResult] = useState<LargeFilesScanResult | null>(null);
  const [minSizeMb, setMinSizeMb] = useState<number>(25);
  const [largeCat, setLargeCat] = useState<'all' | LargeFileCategory>('all');
  const [largeSearch, setLargeSearch] = useState<string>('');
  const [selectedLargeFiles, setSelectedLargeFiles] = useState<Set<string>>(new Set());

  // Disk & Duplicates
  const [diskResult, setDiskResult] = useState<DiskAnalysisResult | null>(null);
  const [dupResult, setDupResult] = useState<DuplicateScanResult | null>(null);

  // Secure Wipe
  const [wipeFile, setWipeFile] = useState('');
  const [wipeDir, setWipeDir] = useState('');
  const [wipeMb, setWipeMb] = useState('128');
  const [wipePasses, setWipePasses] = useState<1 | 3>(1);

  // Browser & Context Menus
  const [extensions, setExtensions] = useState<BrowserExtensionItem[]>([]);
  const [menus, setMenus] = useState<ContextMenuItem[]>([]);

  // Maintenance Schedule
  const [schedule, setSchedule] = useState<MaintenanceSchedule | null>(null);
  const [schedStatus, setSchedStatus] = useState<MaintenanceStatus | null>(null);

  // Restore Points
  const [restoreData, setRestoreData] = useState<SystemRestoreListResult | null>(null);
  const [restoreDesc, setRestoreDesc] = useState('Optimizaticus Pre-Change');

  useEffect(() => {
    if (subTab === 'schedule' && !schedule) {
      void window.optimizaticus.getMaintenanceSchedule().then((r) => {
        setSchedule(r.schedule);
        setSchedStatus(r.status);
      });
    }
    if (subTab === 'browser' && extensions.length === 0 && menus.length === 0) {
      void Promise.all([
        window.optimizaticus.scanBrowserExtensions(),
        window.optimizaticus.scanContextMenus(),
      ]).then(([ext, m]) => {
        setExtensions(ext);
        setMenus(m);
      });
    }
    if (subTab === 'restore' && !restoreData) {
      void window.optimizaticus.listRestorePoints().then(setRestoreData);
    }
  }, [subTab, schedule, extensions.length, menus.length, restoreData]);

  const filteredLargeFiles = useMemo(() => {
    if (!largestResult) return [];
    const q = largeSearch.trim().toLowerCase();
    return largestResult.files.filter((f) => {
      if (largeCat !== 'all' && f.category !== largeCat) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [largestResult, largeCat, largeSearch]);

  const maxLargeFileBytes = useMemo(
    () => (filteredLargeFiles.length > 0 ? filteredLargeFiles[0].sizeBytes : 1),
    [filteredLargeFiles],
  );

  const selectedLargeBytes = useMemo(() => {
    if (!largestResult) return 0;
    return largestResult.files
      .filter((f) => selectedLargeFiles.has(f.path))
      .reduce((acc, f) => acc + f.sizeBytes, 0);
  }, [largestResult, selectedLargeFiles]);

  const handleScanLargestFiles = async (existingDir?: string) => {
    const dir = existingDir ?? (await window.optimizaticus.pickDirectory());
    if (!dir) return;
    await runWithModal(
      {
        title: 'Scanning Largest Files on Disk',
        explanation: `Walking ${dir} for files ≥ ${minSizeMb} MB, categorizing disk/VM images, archives, AI models, installers, logs, and media.`,
        safetyNote: 'Read-only scan. OS system dirs, swapfiles, ~/.ssh, and ~/.gnupg are locked against deletion.',
        taskIdPrefix: 'largest-files',
      },
      async () => {
        const res = await window.optimizaticus.findLargestFiles(dir, 150, minSizeMb);
        setLargestResult(res);
        setSelectedLargeFiles(new Set());
        onNotify(`Found ${res.files.length} large file(s) across ${res.scannedFiles.toLocaleString()} files.`);
      },
    );
  };

  const handleDeleteLargeFiles = async (mode: 'trash' | 'permanent') => {
    const paths = Array.from(selectedLargeFiles);
    if (paths.length === 0) return;
    if (
      mode === 'permanent' &&
      !window.confirm(`Permanently delete ${paths.length} file(s) (${formatBytes(selectedLargeBytes)})? This bypasses Trash and cannot be undone.`)
    ) {
      return;
    }

    await runWithModal(
      {
        title: mode === 'trash' ? `Moving ${paths.length} File(s) to Trash` : `Permanently Deleting ${paths.length} File(s)`,
        explanation:
          mode === 'trash'
            ? 'Sending selected large files to your OS Trash / Recycle Bin so you can recover them if needed.'
            : 'Permanently deleting selected large files from disk.',
        safetyNote: 'Protected OS files and sensitive directories are automatically blocked by pathGuard.',
        taskIdPrefix: 'files-delete',
      },
      async () => {
        const res = await window.optimizaticus.deleteFilesBatch(paths, mode);
        onNotify(
          `${mode === 'trash' ? 'Trashed' : 'Deleted'} ${res.removedCount} file(s) (${formatBytes(res.freedBytes)}).` +
            (res.failures.length > 0 ? ` ${res.failures.length} blocked/failed.` : ''),
        );
        setSelectedLargeFiles(new Set());
        if (largestResult) {
          const failedSet = new Set(res.failures.map((f) => f.path));
          const removedSet = new Set(paths.filter((p) => !failedSet.has(p)));
          setLargestResult({
            ...largestResult,
            files: largestResult.files.filter((f) => !removedSet.has(f.path)),
          });
        }
      },
    );
  };

  const handleAnalyzeDisk = async () => {
    const dir = await window.optimizaticus.pickDirectory();
    if (!dir) return;
    await runWithModal(
      {
        title: 'Analyzing Folder Disk Usage',
        explanation: `Calculating total byte size and percentage share of top-level items inside ${dir}.`,
        safetyNote: 'Read-only directory inspection.',
      },
      async () => {
        setDiskResult(await window.optimizaticus.analyzeDisk(dir));
      },
    );
  };

  const handleFindDupes = async () => {
    const dir = await window.optimizaticus.pickDirectory();
    if (!dir) return;
    await runWithModal(
      {
        title: 'Finding Duplicate Files (SHA-256)',
        explanation: `Grouping same-sized files in ${dir} and comparing SHA-256 hashes to detect byte-identical duplicates.`,
        safetyNote: 'Read-only analysis. You decide which duplicate copy to send to Trash.',
      },
      async () => {
        setDupResult(await window.optimizaticus.findDuplicates(dir));
      },
    );
  };

  const handleTrashDuplicate = async (filePath: string) => {
    const res = await window.optimizaticus.trashFile(filePath);
    onNotify(res.message);
    if (res.ok && dupResult) {
      await runWithModal(
        {
          title: 'Refreshing Duplicate Scan',
          explanation: 'Re-checking duplicate groups after moving file to Trash.',
        },
        async () => {
          setDupResult(await window.optimizaticus.findDuplicates(dupResult.rootDir));
        },
      );
    }
  };

  const handleSecureDelete = async () => {
    if (!wipeFile) return;
    if (!window.confirm(`RISKY: Permanently overwrite (${wipePasses}-pass) and delete:\n${wipeFile}\n\nThis cannot be undone.`)) return;
    await runWithModal(
      {
        title: 'Securely Shredding File',
        explanation: `Overwriting file contents (${wipePasses}-pass) directly on disk, syncing, renaming, and unlinking.`,
        safetyNote: 'Irreversible permanent deletion.',
      },
      async () => {
        const res = await window.optimizaticus.secureDeleteFile(wipeFile, wipePasses);
        onNotify(res.message);
        if (res.ok) setWipeFile('');
      },
    );
  };

  const handleFreeSpaceWipe = async () => {
    const mb = Number.parseInt(wipeMb, 10);
    if (!wipeDir || !Number.isInteger(mb) || mb < 1 || mb > 4096) {
      onNotify('Choose a folder and a size between 1 and 4096 MB.');
      return;
    }
    if (!window.confirm(`RISKY: Write and delete ${mb} MB (${wipePasses}-pass) inside:\n${wipeDir}`)) return;
    await runWithModal(
      {
        title: 'Wiping Unallocated Free Space',
        explanation: `Writing and immediately removing a bounded ${mb} MB temporary overwrite file inside ${wipeDir}.`,
        safetyNote: 'Strictly capped to prevent filling your OS disk.',
      },
      async () => {
        const res = await window.optimizaticus.wipeFreeSpace(wipeDir, mb, wipePasses);
        onNotify(res.message);
      },
    );
  };

  const handleSaveSchedule = async () => {
    if (!schedule) return;
    const res = await window.optimizaticus.saveMaintenanceSchedule(schedule);
    setSchedule(res.schedule);
    setSchedStatus(res.status);
    onNotify('Saved automatic cleaning & reminder schedule.');
  };

  const currentDocId =
    subTab === 'largest'
      ? 'largest-files-scanner'
      : subTab === 'disk' || subTab === 'dupes'
        ? 'disk-usage-duplicates'
        : subTab === 'wipe'
          ? 'secure-wipe'
          : subTab === 'browser'
            ? 'browser-plugins'
            : 'restore-points';

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Disk, Largest Files, Wipe & Browser</h1>
          <p className="page-desc">
            Hunt down huge files on disk, analyze folder usage, remove duplicates, securely wipe files, inspect browser plugins, and manage restore points.
          </p>
        </div>
        <DocHelpButton docId={currentDocId} />
      </div>

      <div className="toolbar">
        <button className={`btn ${subTab === 'largest' ? 'btn-primary' : ''}`} onClick={() => setSubTab('largest')}>
          <FileSearch size={14} /> Largest Files
        </button>
        <button className={`btn ${subTab === 'disk' ? 'btn-primary' : ''}`} onClick={() => setSubTab('disk')}>
          <HardDrive size={14} /> Disk Analyzer
        </button>
        <button className={`btn ${subTab === 'dupes' ? 'btn-primary' : ''}`} onClick={() => setSubTab('dupes')}>
          <Copy size={14} /> Duplicates
        </button>
        <button className={`btn ${subTab === 'wipe' ? 'btn-primary' : ''}`} onClick={() => setSubTab('wipe')}>
          <ShieldAlert size={14} /> Secure Wipe
        </button>
        <button className={`btn ${subTab === 'browser' ? 'btn-primary' : ''}`} onClick={() => setSubTab('browser')}>
          <Globe size={14} /> Browser & Menus
        </button>
        <button className={`btn ${subTab === 'schedule' ? 'btn-primary' : ''}`} onClick={() => setSubTab('schedule')}>
          <Bell size={14} /> Auto-Clean & Reminders
        </button>
        <button className={`btn ${subTab === 'restore' ? 'btn-primary' : ''}`} onClick={() => setSubTab('restore')}>
          <History size={14} /> System Restore
        </button>
      </div>

      {/* Largest Files on Disk */}
      {subTab === 'largest' && (
        <div>
          <div className="card" style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  className="select"
                  value={minSizeMb}
                  onChange={(e) => setMinSizeMb(Number(e.target.value))}
                  aria-label="Minimum file size"
                >
                  <option value={10}>Min size: 10 MB</option>
                  <option value={25}>Min size: 25 MB</option>
                  <option value={100}>Min size: 100 MB</option>
                  <option value={500}>Min size: 500 MB</option>
                  <option value={1024}>Min size: 1 GB</option>
                </select>
                <button className="btn btn-primary" onClick={() => void handleScanLargestFiles()}>
                  <FolderOpen size={14} /> Choose Folder / Drive & Scan
                </button>
                {largestResult && (
                  <button className="btn" onClick={() => void handleScanLargestFiles(largestResult.rootDir)}>
                    Rescan
                  </button>
                )}
              </div>
              <DocHelpButton docId="largest-files-scanner" label="Safety Rules" />
            </div>

            {largestResult && (
              <div style={{ marginTop: 12 }}>
                <div className="stat-sub" style={{ marginBottom: 10 }}>
                  Scanned <strong>{largestResult.scannedFiles.toLocaleString()}</strong> files across{' '}
                  <strong>{largestResult.scannedDirs.toLocaleString()}</strong> folders in{' '}
                  <span className="mono">{largestResult.rootDir}</span>
                  {largestResult.truncated ? ' (scan capped at 250k files for responsiveness)' : ''}
                </div>
                <div className="toolbar" style={{ flexWrap: 'wrap', marginBottom: 0 }}>
                  <div className="search-input-wrap" style={{ minWidth: 200 }}>
                    <Search size={14} />
                    <input
                      className="input"
                      placeholder="Filter filename or path..."
                      value={largeSearch}
                      onChange={(e) => setLargeSearch(e.target.value)}
                    />
                  </div>
                  <div className="pill-row">
                    {(Object.keys(FILE_CATEGORY_LABELS) as Array<'all' | LargeFileCategory>).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`pill-btn ${largeCat === cat ? 'active' : ''}`}
                        onClick={() => setLargeCat(cat)}
                      >
                        {FILE_CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {largestResult && (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 38 }}>Sel</th>
                      <th>File & Path</th>
                      <th>Category</th>
                      <th>Modified</th>
                      <th>Size</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLargeFiles.map((f) => {
                      const pct = Math.max(4, Math.round((f.sizeBytes / maxLargeFileBytes) * 100));
                      return (
                        <tr key={f.path}>
                          <td>
                            {f.protectedReason ? (
                              <span title={`Protected: ${f.protectedReason}`} style={{ color: 'var(--text-muted)', display: 'inline-flex' }}>
                                <Lock size={14} />
                              </span>
                            ) : (
                              <input
                                type="checkbox"
                                checked={selectedLargeFiles.has(f.path)}
                                onChange={() => {
                                  const next = new Set(selectedLargeFiles);
                                  if (next.has(f.path)) next.delete(f.path);
                                  else next.add(f.path);
                                  setSelectedLargeFiles(next);
                                }}
                              />
                            )}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{f.name}</div>
                            <div className="mono stat-sub">{f.path}</div>
                            {f.protectedReason && (
                              <div style={{ fontSize: 11, color: 'var(--caution)' }}>Protected: {f.protectedReason}</div>
                            )}
                          </td>
                          <td>
                            <span className="badge badge-accent">{FILE_CATEGORY_LABELS[f.category]}</span>
                          </td>
                          <td className="mono stat-sub">
                            {new Date(f.modifiedAtMs).toLocaleDateString()}
                          </td>
                          <td style={{ minWidth: 130 }}>
                            <div className="mono" style={{ fontWeight: 600 }}>{formatBytes(f.sizeBytes)}</div>
                            <div className="boost-progress-track" style={{ marginTop: 4, height: 5 }}>
                              <div className="boost-progress-fill done" style={{ width: `${pct}%` }} />
                            </div>
                          </td>
                          <td>
                            <button
                              className="btn"
                              onClick={() => void window.optimizaticus.revealInFolder(f.path)}
                            >
                              Reveal
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredLargeFiles.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                          No files matched the selected size or category filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {selectedLargeFiles.size > 0 && (
                <div className="action-bar">
                  <div>
                    Selected <strong>{selectedLargeFiles.size}</strong> file(s) &middot; Total:{' '}
                    <strong>{formatBytes(selectedLargeBytes)}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-primary" onClick={() => void handleDeleteLargeFiles('trash')}>
                      <Trash2 size={14} /> Move to Trash (Safe)
                    </button>
                    <button className="btn btn-danger" onClick={() => void handleDeleteLargeFiles('permanent')}>
                      <ShieldAlert size={14} /> Delete Permanently
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {subTab === 'disk' && (
        <div>
          <button className="btn btn-primary" onClick={() => void handleAnalyzeDisk()}>
            <FolderOpen size={14} /> Choose Folder & Analyze Space
          </button>
          {diskResult && (
            <div style={{ marginTop: 14 }}>
              <p className="stat-sub">
                Scanned {diskResult.scannedFiles} files ({formatBytes(diskResult.totalBytes)}) in <span className="mono">{diskResult.rootDir}</span>
                {diskResult.truncated ? ' (capped for responsiveness)' : ''}
              </p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Item</th><th>Kind</th><th>Size</th><th>Share</th></tr></thead>
                  <tbody>
                    {diskResult.topEntries.map((e) => (
                      <tr key={e.path}>
                        <td><strong>{e.name}</strong><div className="mono stat-sub">{e.path}</div></td>
                        <td className="mono">{e.kind}</td>
                        <td className="mono">{formatBytes(e.sizeBytes)}</td>
                        <td style={{ minWidth: 140 }}>
                          <div className="mono">{e.percentOfTotal}%</div>
                          <div className="boost-progress-track" style={{ marginTop: 4, height: 6 }}>
                            <div className="boost-progress-fill done" style={{ width: `${Math.min(100, e.percentOfTotal)}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'dupes' && (
        <div>
          <button className="btn btn-primary" onClick={() => void handleFindDupes()}>
            <Copy size={14} /> Choose Folder & Find Duplicates
          </button>
          {dupResult && (
            <div style={{ marginTop: 14 }}>
              <p className="stat-sub">
                {dupResult.groups.length} duplicate group(s) &middot; {formatBytes(dupResult.totalReclaimableBytes)} reclaimable
              </p>
              {dupResult.groups.map((g) => (
                <div key={g.hash} className="card" style={{ marginBottom: 10 }}>
                  <div className="stat-sub mono" style={{ marginBottom: 6 }}>
                    {formatBytes(g.sizeBytes)} each &middot; Reclaim {formatBytes(g.reclaimableBytes)} &middot; SHA-256 {g.hash.slice(0, 12)}…
                  </div>
                  {g.files.map((f, idx) => (
                    <div key={f} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
                      <span className="mono">{idx === 0 ? '[KEEP] ' : ''}{f}</span>
                      {idx > 0 && (
                        <button className="btn btn-danger" onClick={() => void handleTrashDuplicate(f)}>
                          <Trash2 size={12} /> Move to Trash
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'wipe' && (
        <div className="grid-2">
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Secure File Shredder</h3>
              <RiskBadge risk="risky" />
            </div>
            <p className="stat-sub">Overwrites a single regular file with zeros (1-pass) or zero/random/zero (3-pass), fsyncs, renames, and deletes. Protected system paths are blocked.</p>
            <div className="toolbar">
              <button className="btn" onClick={async () => { const f = await window.optimizaticus.pickFile(); if (f) setWipeFile(f); }}>Choose File</button>
              <select className="select" value={wipePasses} onChange={(e) => setWipePasses(Number(e.target.value) as 1 | 3)}>
                <option value={1}>1-Pass (Zero)</option>
                <option value={3}>3-Pass (Zero/Random/Zero)</option>
              </select>
            </div>
            {wipeFile && <div className="mono stat-sub" style={{ marginBottom: 10 }}>{wipeFile}</div>}
            <button className="btn btn-danger" disabled={!wipeFile} onClick={() => void handleSecureDelete()}>
              Shred File Permanently
            </button>
          </div>

          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Bounded Free-Space Wiper</h3>
              <RiskBadge risk="risky" />
            </div>
            <p className="stat-sub">Safely overwrites free space up to a chosen MB cap (1–4096 MB) in a selected folder, then cleans up immediately so your OS drive never fills up completely.</p>
            <div className="toolbar">
              <button className="btn" onClick={async () => { const d = await window.optimizaticus.pickDirectory(); if (d) setWipeDir(d); }}>Choose Folder</button>
              <input className="input" type="number" min={1} max={4096} value={wipeMb} onChange={(e) => setWipeMb(e.target.value)} style={{ width: 90 }} />
              <span className="stat-sub">MB</span>
            </div>
            {wipeDir && <div className="mono stat-sub" style={{ marginBottom: 10 }}>{wipeDir}</div>}
            <button className="btn btn-danger" disabled={!wipeDir} onClick={() => void handleFreeSpaceWipe()}>
              Wipe Free Space
            </button>
          </div>
        </div>
      )}

      {subTab === 'browser' && (
        <div className="grid-2">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Browser Extensions ({extensions.length})</h3>
            {extensions.length === 0 ? <p className="stat-sub">No browser extensions detected.</p> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {extensions.map((ext) => (
                  <div key={ext.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                    <div>
                      <strong>{ext.name}</strong> <span className="mono stat-sub">({ext.browser} · {ext.version})</span>
                      <div className="stat-sub">{ext.permissionsCount} permissions · {ext.profile}</div>
                    </div>
                    <RiskBadge risk={ext.risk} />
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Context Menu Entries ({menus.length})</h3>
            {menus.length === 0 ? <p className="stat-sub">No custom user context-menu entries detected.</p> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {menus.map((m) => (
                  <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                    <div>
                      <strong>{m.name}</strong>
                      <div className="mono stat-sub">{m.source}</div>
                    </div>
                    {m.source !== 'win_hkcu_shell' && (
                      <button className="btn btn-danger" onClick={async () => {
                        if (!window.confirm(`Remove context menu entry "${m.name}"?`)) return;
                        const res = await window.optimizaticus.removeBrowserOrMenuPath(m.location);
                        onNotify(res.message);
                        if (res.ok) setMenus(await window.optimizaticus.scanContextMenus());
                      }}>Remove</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'schedule' && schedule && (
        <div className="card" style={{ maxWidth: 640 }}>
          <h3 style={{ marginTop: 0 }}>Automatic Cleaning & Reminders</h3>
          <p className="stat-sub">
            Zero background daemons: Optimizaticus evaluates your schedule on launch and shows native OS reminders when due.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={schedule.autoCleanEnabled} onChange={(e) => setSchedule({ ...schedule, autoCleanEnabled: e.target.checked })} />
              Enable automatic space cleanup prompt every
              <input className="input" type="number" min={1} max={90} value={schedule.autoCleanFrequencyDays} onChange={(e) => setSchedule({ ...schedule, autoCleanFrequencyDays: Number(e.target.value) || 7 })} style={{ width: 64 }} />
              days
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={schedule.reminderEnabled} onChange={(e) => setSchedule({ ...schedule, reminderEnabled: e.target.checked })} />
              Send cleaning reminders every
              <input className="input" type="number" min={1} max={90} value={schedule.reminderIntervalDays} onChange={(e) => setSchedule({ ...schedule, reminderIntervalDays: Number(e.target.value) || 7 })} style={{ width: 64 }} />
              days
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" onClick={() => void handleSaveSchedule()}>Save Schedule</button>
              <button className="btn" onClick={async () => {
                const r = await window.optimizaticus.markCleaningCompleted();
                setSchedule(r.schedule);
                setSchedStatus(r.status);
                onNotify('Marked cleaning as completed today.');
              }}>Mark Cleaned Now</button>
              <button className="btn" onClick={async () => {
                const r = await window.optimizaticus.snoozeCleaningReminder(1);
                setSchedule(r.schedule);
                setSchedStatus(r.status);
                onNotify('Snoozed cleaning reminder for 1 day.');
              }}>Snooze 1 Day</button>
            </div>
            {schedStatus && (
              <div className="stat-sub mono">
                Reminder Due: {schedStatus.reminderDue ? 'YES' : 'NO'} &middot; Auto-Clean Due: {schedStatus.autoCleanDue ? 'YES' : 'NO'}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'restore' && (
        <div>
          <div className="toolbar">
            <input className="input" value={restoreDesc} onChange={(e) => setRestoreDesc(e.target.value)} placeholder="Restore point description" style={{ minWidth: 260 }} />
            <button className="btn btn-primary" onClick={() => void runWithModal({
              title: 'Creating OS Restore Point',
              explanation: `Requesting a native OS system checkpoint named "${restoreDesc}".`,
            }, async () => {
              const res = await window.optimizaticus.createRestorePoint(restoreDesc);
              onNotify(res.message);
              setRestoreData(await window.optimizaticus.listRestorePoints());
            })}>Create Restore Point</button>
            <button className="btn" onClick={async () => setRestoreData(await window.optimizaticus.listRestorePoints())}>Refresh</button>
          </div>
          {restoreData?.notes.map((n, i) => <div key={i} className="alert-banner alert-caution">{n}</div>)}
          {restoreData && restoreData.points.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>ID</th><th>Provider</th><th>Description</th><th>Created</th><th>Action</th></tr></thead>
                <tbody>
                  {restoreData.points.map((pt) => (
                    <tr key={`${pt.provider}:${pt.id}`}>
                      <td className="mono">{pt.id}</td>
                      <td className="mono">{pt.provider}</td>
                      <td>{pt.description}</td>
                      <td className="mono">{pt.createdAt}</td>
                      <td>
                        <button className="btn btn-danger" onClick={async () => {
                          if (!window.confirm(`RISKY: Delete restore point ${pt.id}?`)) return;
                          const res = await window.optimizaticus.deleteRestorePoint(pt.id, pt.provider);
                          onNotify(res.message);
                          setRestoreData(await window.optimizaticus.listRestorePoints());
                        }}>Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
