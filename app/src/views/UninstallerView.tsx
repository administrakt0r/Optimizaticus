import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { LeftoverItem, SoftwareItem } from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { formatBytes, RiskBadge } from '../components/SharedComponents';

export const UninstallerView: React.FC<{
  software: SoftwareItem[];
  loading: boolean;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}> = ({ software, loading, onRefresh, onNotify }) => {
  const { runWithModal } = useOperation();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [hideProtected, setHideProtected] = useState(true);
  const [leftovers, setLeftovers] = useState<LeftoverItem[]>([]);
  const [selectedLeftoverIds, setSelectedLeftoverIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return software.filter((item) => {
      if (hideProtected && item.protected) return false;
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.publisher.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [software, search, sourceFilter, hideProtected]);

  const toggle = (item: SoftwareItem) => {
    if (item.protected) return;
    const next = new Set(selectedIds);
    if (next.has(item.id)) next.delete(item.id);
    else next.add(item.id);
    setSelectedIds(next);
  };

  const handleBatchUninstall = async () => {
    const targets = software.filter((s) => selectedIds.has(s.id) && !s.protected);
    if (targets.length === 0) return;
    setBusy(true);
    try {
      await runWithModal(
        {
          title: `Uninstalling ${targets.length} Program(s)`,
          explanation:
            'Running each selected package’s native uninstaller sequentially and scanning for orphaned leftovers afterwards.',
          safetyNote: 'Protected core OS packages are locked against removal.',
        },
        async () => {
          const res = await window.optimizaticus.uninstallBatch(targets);
          const okCount = res.results.filter((r) => r.ok).length;
          setSelectedIds(new Set());
          onRefresh();
          if (res.leftovers.length > 0) {
            setLeftovers(res.leftovers);
            setSelectedLeftoverIds(new Set(res.leftovers.filter((l) => l.safeToDelete).map((l) => l.id)));
          }
          onNotify(`Batch uninstall finished: ${okCount}/${targets.length} removed (Snapshot ${res.snapshotId}).`);
        },
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCleanLeftovers = async () => {
    const targets = leftovers.filter((l) => selectedLeftoverIds.has(l.id));
    if (targets.length === 0) return;
    const res = await window.optimizaticus.deleteLeftovers(targets);
    setLeftovers([]);
    onNotify(`Cleaned ${res.deletedIds.length} leftover(s), freed ${formatBytes(res.freedBytes)}.`);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bulk Program Uninstaller (BCU Mode)</h1>
          <p className="page-desc">
            Multi-source discovery with Protected OS blocklists, sequential batch removal, and verified leftover cleanup.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton docId="uninstaller-leftovers" />
          <button className="btn" onClick={onRefresh} disabled={loading}>
            {loading ? 'Scanning...' : 'Rescan Software'}
          </button>
        </div>
      </div>

      <div className="toolbar">
        <input
          className="input"
          style={{ minWidth: 240 }}
          placeholder="Filter by app name or publisher..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
          <option value="all">All Sources ({software.length})</option>
          <option value="dpkg">APT / dpkg</option>
          <option value="flatpak">Flatpak</option>
          <option value="snap">Snap</option>
          <option value="win32_reg">Win32 Registry</option>
          <option value="appx">Windows Store (Appx)</option>
        </select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={hideProtected} onChange={(e) => setHideProtected(e.target.checked)} />
          Hide Protected OS Packages
        </label>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 38 }}>Sel</th>
              <th>Program</th>
              <th>Source</th>
              <th>Version</th>
              <th>Size</th>
              <th>Safety</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 250).map((item) => (
              <tr key={item.id}>
                <td>
                  <input
                    type="checkbox"
                    disabled={item.protected}
                    checked={selectedIds.has(item.id)}
                    onChange={() => toggle(item)}
                  />
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{item.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{item.publisher}</div>
                </td>
                <td><span className="mono">{item.source}</span></td>
                <td className="mono">{item.version}</td>
                <td className="mono">{formatBytes(item.sizeBytes)}</td>
                <td>
                  <RiskBadge risk={item.protected ? 'protected' : item.rating === 'bloatware' ? 'safe' : item.rating === 'caution' ? 'caution' : 'safe'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filtered.length > 250 && (
        <p className="stat-sub" style={{ marginTop: 8 }}>
          Showing top 250 of {filtered.length} matching packages to keep memory usage low. Use search to narrow results.
        </p>
      )}

      {selectedIds.size > 0 && (
        <div className="action-bar">
          <div><strong>{selectedIds.size}</strong> program(s) queued for batch uninstall</div>
          <button className="btn btn-danger" disabled={busy} onClick={handleBatchUninstall}>
            <Trash2 size={14} /> {busy ? 'Uninstalling...' : `Uninstall Selected (${selectedIds.size})`}
          </button>
        </div>
      )}

      {leftovers.length > 0 && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginTop: 0 }}>Post-Uninstall Leftovers Detected ({leftovers.length})</h3>
            <p className="page-desc" style={{ marginBottom: 12 }}>
              Every path below passed symlink and OS-root safety validation. Select items to purge:
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
              {leftovers.map((l) => (
                <label key={l.id} className="card" style={{ padding: 10, display: 'flex', gap: 10, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={selectedLeftoverIds.has(l.id)}
                    onChange={() => {
                      const next = new Set(selectedLeftoverIds);
                      if (next.has(l.id)) next.delete(l.id);
                      else next.add(l.id);
                      setSelectedLeftoverIds(next);
                    }}
                  />
                  <div>
                    <div className="mono">{l.path}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {formatBytes(l.sizeBytes)} &middot; {l.reason}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setLeftovers([])}>Keep Leftovers</button>
              <button className="btn btn-danger" onClick={handleCleanLeftovers}>Delete Selected Leftovers</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
