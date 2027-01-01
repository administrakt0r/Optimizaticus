import React, { useState } from 'react';
import { MemoryStick } from 'lucide-react';
import { formatBytes } from './SharedComponents';

type Row = { name: string; bytes: number; count: number };

export const MemoryCard: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setBusy(true);
    setError('');
    try {
      setRows(await window.optimizaticus.topMemory());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        {busy ? <div className="loading-spinner" aria-hidden="true" /> : <MemoryStick size={24} style={{ color: 'var(--accent)' }} />}
        <div style={{ flex: 1, minWidth: 220 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>What is using your RAM</h2>
          <p className="stat-sub" style={{ margin: '3px 0 0' }}>
            {error || 'Closing apps you are not using is the reliable way to free memory.'}
          </p>
        </div>
        <button className="btn" disabled={busy} onClick={() => void load()}>
          {busy ? 'Checking…' : rows ? 'Refresh' : 'Show'}
        </button>
      </div>
      {rows && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {rows.map((r) => (
            <div key={r.name} style={{ display: 'flex', gap: 8, fontSize: 13 }}>
              <span style={{ flex: 1 }}>{r.name}{r.count > 1 ? ` (${r.count} processes)` : ''}</span>
              <span className="mono">{formatBytes(r.bytes)}</span>
            </div>
          ))}
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => onNavigate('security')}>
            Open Process Inspector to close apps
          </button>
        </div>
      )}
    </div>
  );
};
