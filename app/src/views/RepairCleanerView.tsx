import React, { useState } from 'react';
import type { CleanupTarget, PlatformId } from '@core/types';
import { formatBytes, RiskBadge } from '../components/SharedComponents';

export const RepairCleanerView: React.FC<{
  platform: PlatformId;
  targets: CleanupTarget[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}> = ({ platform, targets, onRefresh, onNotify }) => {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [repairLog, setRepairLog] = useState('');
  const [busy, setBusy] = useState(false);

  const totalSelectedBytes = targets
    .filter((t) => selected.has(t.id))
    .reduce((acc, t) => acc + t.sizeBytes, 0);

  const handleClean = async () => {
    const chosen = targets.filter((t) => selected.has(t.id));
    if (chosen.length === 0) return;
    setBusy(true);
    try {
      const res = await window.optimizaticus.executeCleanup(chosen);
      const freed = res.reduce((acc, r) => acc + r.freedBytes, 0);
      setSelected(new Set());
      onRefresh();
      onNotify(`Cleanup complete: freed ${formatBytes(freed)}.`);
    } finally {
      setBusy(false);
    }
  };

  const runRepair = async (op: 'linux_apt_check' | 'linux_fstrim' | 'win_sfc' | 'win_dism') => {
    setBusy(true);
    setRepairLog(`Running ${op}...`);
    try {
      const res = await window.optimizaticus.runRepair(op);
      setRepairLog(res.output || (res.ok ? 'Completed successfully.' : 'Failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">System Repair & Deep Cache Cleaner</h1>
          <p className="page-desc">
            Byte-exact dry-run cache preview with symlink protection, plus OS integrity diagnostics.
          </p>
        </div>
        <button className="btn" onClick={onRefresh}>Rescan Caches</button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>OS Integrity & Maintenance Tools</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {platform === 'linux' ? (
            <>
              <button className="btn" disabled={busy} onClick={() => runRepair('linux_apt_check')}>
                Run dpkg --audit (Package Integrity)
              </button>
              <button className="btn" disabled={busy} onClick={() => runRepair('linux_fstrim')}>
                Run SSD fstrim -av
              </button>
            </>
          ) : (
            <>
              <button className="btn" disabled={busy} onClick={() => runRepair('win_sfc')}>
                Run SFC /scannow
              </button>
              <button className="btn" disabled={busy} onClick={() => runRepair('win_dism')}>
                Run DISM /RestoreHealth
              </button>
            </>
          )}
        </div>
        {repairLog && <div className="console-box" style={{ marginTop: 12 }}>{repairLog}</div>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 38 }}>Sel</th>
              <th>Cache Target</th>
              <th>Path</th>
              <th>Reclaimable</th>
              <th>Risk</th>
            </tr>
          </thead>
          <tbody>
            {targets.map((t) => (
              <tr key={t.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={selected.has(t.id)}
                    onChange={() => {
                      const next = new Set(selected);
                      if (next.has(t.id)) next.delete(t.id);
                      else next.add(t.id);
                      setSelected(next);
                    }}
                  />
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{t.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.description}</div>
                </td>
                <td className="mono">{t.path}</td>
                <td className="mono">{formatBytes(t.sizeBytes)}</td>
                <td><RiskBadge risk={t.risk} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected.size > 0 && (
        <div className="action-bar">
          <div>Selected {selected.size} target(s) &middot; Estimated reclaim: <strong>{formatBytes(totalSelectedBytes)}</strong></div>
          <button className="btn btn-primary" disabled={busy} onClick={handleClean}>
            Clean Selected Caches
          </button>
        </div>
      )}
    </div>
  );
};
