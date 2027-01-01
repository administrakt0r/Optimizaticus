import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, RotateCw, TriangleAlert } from 'lucide-react';
import type { UpdateState } from '@core/types';

export function useUpdateState(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const stop = window.optimizaticus.onUpdateState(setState);
    void window.optimizaticus.getUpdateState().then(setState);
    return stop;
  }, []);
  return state;
}

const TITLES: Record<UpdateState['phase'], string> = {
  idle: 'Software update',
  checking: 'Checking for updates…',
  current: 'You are up to date',
  available: 'Update available',
  installing: 'Installing update…',
  ready: 'Restart to finish updating',
  blocked: 'Update paused',
  error: 'Update problem',
};

export const UpdateCenter: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const state = useUpdateState();
  if (!state) return null;
  const working = state.phase === 'checking' || state.phase === 'installing';
  const Icon = state.phase === 'blocked' || state.phase === 'error' ? TriangleAlert : state.phase === 'available' ? Download : working ? RefreshCw : CheckCircle2;

  const download = async () => {
    if (!state.asset) return;
    const res = await window.optimizaticus.downloadGitHubUpdate(state.asset.downloadUrl, state.asset.name, state.asset.sha256);
    onNotify(res.message);
    if (res.ok && res.filePath) await window.optimizaticus.revealInFolder(res.filePath);
  };
  const toggle = (key: 'autoCheck' | 'autoInstall') =>
    void window.optimizaticus.setUpdatePreferences({ autoCheck: state.autoCheck, autoInstall: state.autoInstall, [key]: !state[key] });

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <Icon size={28} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 220 }} aria-live="polite">
          <h3 style={{ margin: 0, fontSize: 17 }}>{TITLES[state.phase]}</h3>
          <div className="stat-sub">{state.message}</div>
          <div className="stat-sub">
            Version {state.version}
            {state.revision ? ` (build ${state.revision})` : ''}
            {state.lastCheckedAt ? ` · Last checked ${new Date(state.lastCheckedAt).toLocaleString()}` : ''}
          </div>
        </div>
        {state.phase === 'ready' ? (
          <button className="btn btn-primary" onClick={() => void window.optimizaticus.restartForUpdate()}>
            <RotateCw size={14} /> Restart now
          </button>
        ) : state.phase === 'available' && state.mode === 'source' ? (
          <button className="btn btn-primary" onClick={() => void window.optimizaticus.installUpdate()}>
            <Download size={14} /> Install update
          </button>
        ) : state.phase === 'available' && state.asset ? (
          <button className="btn btn-primary" onClick={() => void download()}>
            <Download size={14} /> Download and verify
          </button>
        ) : (
          <button className="btn btn-primary" disabled={working} onClick={() => void window.optimizaticus.checkForUpdate()}>
            <RefreshCw size={14} /> Check for updates
          </button>
        )}
      </div>

      {state.changes.length > 0 && state.phase !== 'current' && (
        <div style={{ marginTop: 14 }}>
          <strong style={{ fontSize: 13 }}>What's new</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {state.changes.map((c, i) => (
              <li key={i} className="stat-sub">{c}</li>
            ))}
          </ul>
        </div>
      )}

      <div style={{ display: 'flex', gap: 20, marginTop: 14, fontSize: 13, flexWrap: 'wrap' }}>
        <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={state.autoCheck} onChange={() => toggle('autoCheck')} />
          Check automatically (at start and every 4 hours)
        </label>
        {state.mode === 'source' && (
          <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={state.autoInstall} disabled={!state.autoCheck} onChange={() => toggle('autoInstall')} />
            Install updates automatically
          </label>
        )}
      </div>
    </div>
  );
};
