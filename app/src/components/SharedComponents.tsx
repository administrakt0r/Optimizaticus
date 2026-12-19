import React from 'react';
import { AlertTriangle, CheckCircle2, Lock, ShieldAlert } from 'lucide-react';
import type { DryRunChange, RiskLevel } from '@core/types';

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** idx).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const RiskBadge: React.FC<{ risk: RiskLevel | 'protected' }> = ({ risk }) => {
  if (risk === 'protected') {
    return (
      <span className="badge badge-protected">
        <Lock size={11} /> Protected
      </span>
    );
  }
  if (risk === 'risky') {
    return (
      <span className="badge badge-risky">
        <ShieldAlert size={11} /> Risky
      </span>
    );
  }
  if (risk === 'caution') {
    return (
      <span className="badge badge-caution">
        <AlertTriangle size={11} /> Caution
      </span>
    );
  }
  return (
    <span className="badge badge-safe">
      <CheckCircle2 size={11} /> Safe
    </span>
  );
};

export const DryRunModal: React.FC<{
  changes: DryRunChange[];
  onClose: () => void;
  onConfirmApply: () => void;
}> = ({ changes, onClose, onConfirmApply }) => {
  const hasRisky = changes.some((c) => c.risk === 'risky');
  const hasCaution = changes.some((c) => c.risk === 'caution');

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Pre-Flight Dry Run & Backup Confirmation</h3>
          <button className="btn" onClick={onClose}>Close</button>
        </div>

        {hasRisky && (
          <div className="alert-banner alert-risky">
            <strong>RISKY CHANGES INCLUDED:</strong> One or more selected tweaks modify core OS behavior or services.
            An automatic SHA-256 backup snapshot will be created before applying.
          </div>
        )}
        {!hasRisky && hasCaution && (
          <div className="alert-banner alert-caution">
            <strong>CAUTION:</strong> Selected changes alter default power, network, or indexing behavior. Review side effects below.
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
          {changes.map((c) => (
            <div key={c.tweakId} className="card" style={{ padding: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong>{c.title}</strong>
                <RiskBadge risk={c.risk} />
              </div>
              <div className="mono" style={{ color: 'var(--text-secondary)', marginBottom: 6 }}>
                {c.operations.join(' | ')}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                <strong>Side Effects:</strong> {c.sideEffects}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className={hasRisky ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirmApply}>
            Create Backup Snapshot & Apply ({changes.length})
          </button>
        </div>
      </div>
    </div>
  );
};
