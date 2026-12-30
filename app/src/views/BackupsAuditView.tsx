import React, { useState } from 'react';
import type { AuditEntry, SnapshotRecord } from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { RiskBadge } from '../components/SharedComponents';

export const BackupsView: React.FC<{
  snapshots: SnapshotRecord[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}> = ({ snapshots, onRefresh, onNotify }) => {
  const handleRestore = async (id: string) => {
    const res = await window.optimizaticus.restoreSnapshot(id);
    onNotify(res.message);
    onRefresh();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Backups & 1-Click Rollback</h1>
          <p className="page-desc">
            SHA-256 verified pre-change snapshots created automatically before tweaks, startup changes, or uninstalls.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton docId="backups-audit" />
          <button className="btn" onClick={onRefresh}>Refresh Snapshots</button>
        </div>
      </div>

      {snapshots.length === 0 ? (
        <div className="card">No snapshots recorded yet. Applying any tweak or uninstall automatically creates one.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Snapshot ID</th>
                <th>Created</th>
                <th>Reason</th>
                <th>Artifacts</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <tr key={s.id}>
                  <td className="mono">{s.id}</td>
                  <td className="mono">{new Date(s.createdAt).toLocaleString()}</td>
                  <td>{s.reason}</td>
                  <td className="mono">{s.itemCount} item(s)</td>
                  <td>
                    <button className="btn" onClick={() => handleRestore(s.id)}>
                      {s.restoredAt ? 'Restore Again' : 'Restore Snapshot'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const AuditComplianceView: React.FC<{
  entries: AuditEntry[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}> = ({ entries, onRefresh, onNotify }) => {
  const [integrityMsg, setIntegrityMsg] = useState<string | null>(null);

  const handleVerify = async () => {
    const res = await window.optimizaticus.verifyAuditIntegrity();
    setIntegrityMsg(
      res.valid
        ? `VERIFIED: Hash chain intact across ${res.totalEntries} audit record(s).`
        : `TAMPER ALERT at seq ${res.brokenAtSeq}: ${res.reason}`,
    );
  };

  const handleExportPolicy = async () => {
    const res = await window.optimizaticus.exportPolicy();
    if (res.saved) onNotify(`Exported Enterprise Compliance Policy to ${res.path}`);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Audit Log & Enterprise Compliance</h1>
          <p className="page-desc">
            Tamper-evident SHA-256 hash-chained activity log and exportable baseline policy JSON.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton docId="backups-audit" />
          <button className="btn btn-primary" onClick={handleVerify}>Verify Hash Chain</button>
          <button className="btn" onClick={handleExportPolicy}>Export Policy JSON</button>
          <button className="btn" onClick={onRefresh}>Refresh</button>
        </div>
      </div>

      {integrityMsg && (
        <div className={`alert-banner ${integrityMsg.startsWith('VERIFIED') ? 'alert-caution' : 'alert-risky'}`}>
          <strong>{integrityMsg}</strong>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Seq</th>
              <th>Timestamp</th>
              <th>Action</th>
              <th>Target</th>
              <th>Risk</th>
              <th>Status</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.seq}>
                <td className="mono">#{e.seq}</td>
                <td className="mono">{new Date(e.timestamp).toLocaleString()}</td>
                <td className="mono">{e.action}</td>
                <td className="mono">{e.target}</td>
                <td>{e.risk === 'info' ? <span className="badge badge-protected">Info</span> : <RiskBadge risk={e.risk} />}</td>
                <td><span className="badge badge-protected">{e.status}</span></td>
                <td>{e.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
