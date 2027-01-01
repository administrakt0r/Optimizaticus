import React, { useState } from 'react';
import { HardDriveDownload } from 'lucide-react';
import type { CleanupTarget } from '@core/types';
import { quickCleanCandidates } from '@core/disk/quickClean';
import { formatBytes } from './SharedComponents';

export const FreeSpaceCard: React.FC<{ onDone: () => Promise<void> | void }> = ({ onDone }) => {
  const [phase, setPhase] = useState<'idle' | 'scanning' | 'review' | 'cleaning'>('idle');
  const [items, setItems] = useState<CleanupTarget[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('Find caches that are safe to delete, review them, then clean in one click.');
  const total = items.filter((t) => chosen.has(t.id)).reduce((sum, t) => sum + t.sizeBytes, 0);

  const fail = (err: unknown) => {
    setPhase('idle');
    setMessage(err instanceof Error ? err.message : String(err));
  };
  const scan = async () => {
    setPhase('scanning');
    setMessage('Measuring caches…');
    try {
      const found = quickCleanCandidates(await window.optimizaticus.scanCleanup());
      setItems(found);
      setChosen(new Set(found.map((t) => t.id)));
      setPhase(found.length ? 'review' : 'idle');
      setMessage(found.length ? 'Untick anything you want to keep. Apps rebuild these when needed.' : 'Nothing safe to clean right now.');
    } catch (err) {
      fail(err);
    }
  };
  const clean = async () => {
    setPhase('cleaning');
    setMessage('Cleaning…');
    try {
      const results = await window.optimizaticus.executeCleanup(items.filter((t) => chosen.has(t.id)));
      const freed = results.reduce((sum, r) => sum + r.freedBytes, 0);
      const failed = results.filter((r) => !r.ok).length;
      setItems([]);
      setPhase('idle');
      setMessage(`Freed ${formatBytes(freed)}.${failed ? ` ${failed} item(s) could not be fully cleaned.` : ''}`);
      await onDone();
    } catch (err) {
      fail(err);
    }
  };
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const working = phase === 'scanning' || phase === 'cleaning';

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        {working ? <div className="loading-spinner" aria-hidden="true" /> : <HardDriveDownload size={24} style={{ color: 'var(--accent)' }} />}
        <div style={{ flex: 1, minWidth: 220 }} aria-live="polite">
          <h2 style={{ margin: 0, fontSize: 16 }}>Free Up Disk Space</h2>
          <p className="stat-sub" style={{ margin: '3px 0 0' }}>{message}</p>
        </div>
        {phase === 'review' ? (
          <button className="btn btn-primary" disabled={chosen.size === 0} onClick={() => void clean()}>
            Delete {formatBytes(total)}
          </button>
        ) : (
          <button className="btn btn-primary" disabled={working} onClick={() => void scan()}>
            {phase === 'scanning' ? 'Scanning…' : phase === 'cleaning' ? 'Cleaning…' : 'Scan'}
          </button>
        )}
      </div>
      {phase === 'review' && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {items.map((t) => (
            <label key={t.id} style={{ display: 'flex', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={chosen.has(t.id)} onChange={() => toggle(t.id)} />
              <span style={{ flex: 1 }}>{t.title}</span>
              <span className="mono">{formatBytes(t.sizeBytes)}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
};
