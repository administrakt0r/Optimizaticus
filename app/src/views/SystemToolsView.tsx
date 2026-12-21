import React, { useEffect, useState } from 'react';
import { Bell, Copy, FolderOpen, Globe, HardDrive, History, ShieldAlert, Trash2 } from 'lucide-react';
import type { SystemRestoreListResult } from '@core/backup/systemRestore';
import type { BrowserExtensionItem, ContextMenuItem } from '@core/browser/browserPlugins';
import type { DiskAnalysisResult, DuplicateScanResult } from '@core/disk/diskAnalyzer';
import type { MaintenanceSchedule, MaintenanceStatus } from '@core/maintenance/scheduler';
import { formatBytes, RiskBadge } from '../components/SharedComponents';

export const SystemToolsView: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const [subTab, setSubTab] = useState<'disk' | 'dupes' | 'wipe' | 'browser' | 'schedule' | 'restore'>('disk');
  const [busy, setBusy] = useState(false);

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

  const handleAnalyzeDisk = async () => {
    const dir = await window.optimizaticus.pickDirectory();
    if (!dir) return;
    setBusy(true);
    try {
      setDiskResult(await window.optimizaticus.analyzeDisk(dir));
    } finally {
      setBusy(false);
    }
  };

  const handleFindDupes = async () => {
    const dir = await window.optimizaticus.pickDirectory();
    if (!dir) return;
    setBusy(true);
    try {
      setDupResult(await window.optimizaticus.findDuplicates(dir));
    } finally {
      setBusy(false);
    }
  };

  const handleTrashDuplicate = async (filePath: string) => {
    const res = await window.optimizaticus.trashFile(filePath);
    onNotify(res.message);
    if (res.ok && dupResult) {
      setDupResult(await window.optimizaticus.findDuplicates(dupResult.rootDir));
    }
  };

  const handleSecureDelete = async () => {
    if (!wipeFile) return;
    if (!window.confirm(`RISKY: Permanently overwrite (${wipePasses}-pass) and delete:\n${wipeFile}\n\nThis cannot be undone.`)) return;
    setBusy(true);
    try {
      const res = await window.optimizaticus.secureDeleteFile(wipeFile, wipePasses);
      onNotify(res.message);
      if (res.ok) setWipeFile('');
    } finally {
      setBusy(false);
    }
  };

  const handleFreeSpaceWipe = async () => {
    const mb = Number.parseInt(wipeMb, 10);
    if (!wipeDir || !Number.isInteger(mb) || mb < 1 || mb > 4096) {
      onNotify('Choose a folder and a size between 1 and 4096 MB.');
      return;
    }
    if (!window.confirm(`RISKY: Write and delete ${mb} MB (${wipePasses}-pass) inside:\n${wipeDir}`)) return;
    setBusy(true);
    try {
      const res = await window.optimizaticus.wipeFreeSpace(wipeDir, mb, wipePasses);
      onNotify(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSchedule = async () => {
    if (!schedule) return;
    const res = await window.optimizaticus.saveMaintenanceSchedule(schedule);
    setSchedule(res.schedule);
    setSchedStatus(res.status);
    onNotify('Saved automatic cleaning & reminder schedule.');
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Disk, Browser, Wipe & Restore</h1>
          <p className="page-desc">
            Deep storage analysis, duplicate detection, secure wiping, browser extensions/context menus, auto-clean reminders, and OS restore points.
          </p>
        </div>
      </div>

      <div className="toolbar">
        <button className={`btn ${subTab === 'disk' ? 'btn-primary' : ''}`} onClick={() => setSubTab('disk')}><HardDrive size={14} /> Disk Analyzer</button>
        <button className={`btn ${subTab === 'dupes' ? 'btn-primary' : ''}`} onClick={() => setSubTab('dupes')}><Copy size={14} /> Duplicates</button>
        <button className={`btn ${subTab === 'wipe' ? 'btn-primary' : ''}`} onClick={() => setSubTab('wipe')}><ShieldAlert size={14} /> Secure Wipe</button>
        <button className={`btn ${subTab === 'browser' ? 'btn-primary' : ''}`} onClick={() => setSubTab('browser')}><Globe size={14} /> Browser & Menus</button>
        <button className={`btn ${subTab === 'schedule' ? 'btn-primary' : ''}`} onClick={() => setSubTab('schedule')}><Bell size={14} /> Auto-Clean & Reminders</button>
        <button className={`btn ${subTab === 'restore' ? 'btn-primary' : ''}`} onClick={() => setSubTab('restore')}><History size={14} /> System Restore</button>
      </div>

      {subTab === 'disk' && (
        <div>
          <button className="btn btn-primary" disabled={busy} onClick={() => void handleAnalyzeDisk()}>
            <FolderOpen size={14} /> {busy ? 'Scanning...' : 'Choose Folder & Analyze Space'}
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
          <button className="btn btn-primary" disabled={busy} onClick={() => void handleFindDupes()}>
            <Copy size={14} /> {busy ? 'Hashing...' : 'Choose Folder & Find Duplicates'}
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
            <button className="btn btn-danger" disabled={!wipeFile || busy} onClick={() => void handleSecureDelete()}>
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
            <button className="btn btn-danger" disabled={!wipeDir || busy} onClick={() => void handleFreeSpaceWipe()}>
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
            <button className="btn btn-primary" onClick={async () => {
              const res = await window.optimizaticus.createRestorePoint(restoreDesc);
              onNotify(res.message);
              setRestoreData(await window.optimizaticus.listRestorePoints());
            }}>Create Restore Point</button>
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
